import json
from datetime import datetime, timedelta, timezone

from .drafts import add_revision, create_draft, draft_fields
from .errors import ApiError
from .resources import availability, estimate, vm_quantities
from .validation import ValidationError, date_field, integer, text

RESPONSIBLE_ROLES = {
    'review': 'owner', 'approval': 'approver', 'approved': 'executor', 'in_progress': 'executor', 'fulfilled': 'executor',
}
AUTHOR_STATES = ('draft', 'revision')
TRANSITIONS = {
    'draft': {'submit': ('review', 'author'), 'cancel': ('cancelled', 'author')},
    'revision': {'resubmit': ('review', 'author'), 'cancel': ('cancelled', 'author')},
    'review': {'agree': ('approval', 'owner'), 'return': ('revision', 'owner'),
               'reject': ('rejected', 'owner'), 'cancel': ('cancelled', 'author')},
    'approval': {'approve': ('approved', 'approver'), 'return': ('revision', 'approver'),
                 'reject': ('rejected', 'approver'), 'cancel': ('cancelled', 'author')},
    'approved': {'start': ('in_progress', 'executor'), 'cancel': ('cancelled', 'approver')},
    'in_progress': {'fulfill': ('fulfilled', 'executor')},
    'fulfilled': {'close': ('closed', 'author', 'executor')},
}
EXCEPTION_APPROVAL = {
    'approve_exception': ('approved', 'approver'),
    **{action: command for action, command in TRANSITIONS['approval'].items() if action != 'approve'},
}
ACTIONS = {action for actions in TRANSITIONS.values() for action in actions} | {'approve_exception'}
MOSCOW = timezone(timedelta(hours=3))
ROLE_CASE = ' '.join(f"WHEN '{status}' THEN '{role}'" for status, role in RESPONSIBLE_ROLES.items())
AUTHOR_STATES_SQL = ', '.join(f"'{status}'" for status in AUTHOR_STATES)
REQUEST_SQL = f'''SELECT r.*, v.revision, v.title, v.justification, v.planning_year, v.category_data,
                        v.tariff_set_id, v.estimate_kopecks, t.period AS tariff_period,
                        d.name AS department, a.name AS author_name,
                        responsible.id AS responsible_id, responsible.name AS responsible_name,
                        COALESCE(json_extract(v.category_data, '$.procurement_type') = 'exception', 0) AS is_exception
                  FROM requests r JOIN request_revisions v ON v.request_id = r.id
                  JOIN departments d ON d.id = r.department_id JOIN users a ON a.id = r.author_id
                  LEFT JOIN tariff_sets t ON t.id = v.tariff_set_id
                  LEFT JOIN request_assignments next ON next.request_id = r.id
                       AND next.role = CASE r.status {ROLE_CASE} END
                  LEFT JOIN users responsible ON responsible.id = CASE
                       WHEN r.status IN ({AUTHOR_STATES_SQL}) THEN r.author_id ELSE next.user_id END
                  WHERE v.revision = (SELECT MAX(revision) FROM request_revisions WHERE request_id = r.id)'''
PARTICIPATED = '''EXISTS (SELECT 1 FROM request_assignments ra WHERE ra.request_id = r.id
                           AND ra.user_id = ? AND ra.opened_at IS NOT NULL)'''
SUMMARY_FIELDS = ('id', 'category', 'status', 'row_version', 'title', 'department', 'author_name',
                  'responsible_name', 'estimate_kopecks', 'tariff_period', 'created_at', 'is_exception')


def new_request(db, data, user, submit=False):
    if 'author' not in user['roles']:
        raise ApiError(403, 'Создавать заявки может руководитель подразделения.')
    draft = create_draft(db, data, user['id'])
    if submit:
        return transition(db, draft['id'], user, {'action': 'submit', 'expected_version': 1})
    return draft


def list_requests(db, user, view):
    clauses = {
        'mine': ('r.author_id = ?', (user['id'],)),
        'assigned': ('responsible.id = ?', (user['id'],)),
        'history': (PARTICIPATED + ' AND responsible.id IS NOT ?', (user['id'], user['id'])),
    }
    if view not in clauses:
        raise ValidationError('Выберите список заявок.')
    clause, params = clauses[view]
    rows = db.execute(REQUEST_SQL + ' AND ' + clause + ' ORDER BY r.id DESC', params)
    return {'requests': [{key: row[key] for key in SUMMARY_FIELDS} for row in rows]}


def visible_request(db, request_id, user):
    row = db.execute(REQUEST_SQL + f' AND r.id = ? AND (r.author_id = ? OR {PARTICIPATED})',
                     (request_id, user['id'], user['id'])).fetchone()
    if row is None:
        raise ApiError(404, 'Заявка не найдена или недоступна этому пользователю.')
    assignments = dict(db.execute('''SELECT role, user_id FROM request_assignments
                                     WHERE request_id = ? AND opened_at IS NOT NULL''', (request_id,)))
    return row, assignments


def can_act(row, user, assignments, *roles):
    for role in roles:
        actor = row['author_id'] if role == 'author' else assignments.get(role)
        if role in user['roles'] and actor == user['id']:
            return True
    return False


def available_commands(row):
    if row['is_exception'] and row['status'] == 'approval':
        return EXCEPTION_APPROVAL
    return TRANSITIONS.get(row['status'], {})


def read_request(db, request_id, user):
    row, assignments = visible_request(db, request_id, user)
    card = {key: row[key] for key in SUMMARY_FIELDS}
    card['actions'] = [action for action, (_, *roles) in available_commands(row).items()
                       if can_act(row, user, assignments, *roles)]
    card['revisions'] = [dict(revision, category_data=json.loads(revision['category_data']))
                         for revision in db.execute(
        '''SELECT v.*, u.name AS author_name, t.period AS tariff_period FROM request_revisions v
           JOIN users u ON u.id = v.author_id LEFT JOIN tariff_sets t ON t.id = v.tariff_set_id
           WHERE v.request_id = ? ORDER BY v.revision DESC''', (request_id,))]
    events = db.execute(
        '''SELECT e.id, e.revision, e.action, e.from_status, e.to_status, e.comment, e.created_at,
                  e.actor_id = ? AS by_author, u.name AS actor_name FROM request_events e JOIN users u ON u.id = e.actor_id
           WHERE e.request_id = ? ORDER BY e.id DESC''', (row['author_id'], request_id))
    card['events'] = []
    for record in events:
        event = dict(record)
        event['actor_role'] = event_role(event, event.pop('by_author'))
        card['events'].append(event)
    fact = db.execute('''SELECT f.*, u.name AS actor_name FROM fulfillments f
                         JOIN users u ON u.id = f.actor_id WHERE f.request_id = ?''', (request_id,)).fetchone()
    card['fulfillment'] = dict(fact, category_data=json.loads(fact['category_data'])) if fact else None
    card['availability'] = []
    if row['category'] == 'vm' and row['status'] in ('draft', 'revision', 'review', 'approval'):
        details = card['revisions'][0]['category_data']
        card['availability'] = availability(db, details, details['pool_id'])
    return card


def event_role(event, by_author):
    if event['action'] == 'created':
        return 'author'
    if event['action'] == 'approve_exception':
        return 'approver'
    if event['action'] == 'close':
        return 'author' if by_author else 'executor'
    return TRANSITIONS.get(event['from_status'], {}).get(event['action'], (None, None))[1]


def shortages(lines):
    return [line for line in lines if line['shortage'] > 0]


def shortage_message(lines):
    return ', '.join(f"{line['label']}: не хватает {line['shortage']}" for line in lines)


def register_route(db, row, details):
    key = f"vm:{details['pool_id']}" if row['category'] == 'vm' else row['category']
    route = db.execute('SELECT * FROM route_config WHERE route_key = ?', (key,)).fetchone()
    if route is None:
        raise ApiError(409, 'Для этой категории или пула не настроен маршрут.')
    roles = ('approver', 'executor') if details.get('procurement_type') == 'exception' else ('owner', 'approver', 'executor')
    for role in roles:
        actor = route[f'{role}_id']
        if not db.execute('SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?', (actor, role)).fetchone():
            raise ApiError(409, 'Для маршрута не назначены пользователи с нужными ролями.')
        db.execute('INSERT INTO request_assignments (request_id, role, user_id) VALUES (?, ?, ?)',
                   (row['id'], role, actor))


def submit_revision(db, row, data, action, saved_details):
    previous = (row['category'], row['title'], row['justification'], row['planning_year'], saved_details)
    if 'fields' in data:
        if not isinstance(data['fields'], dict) or data['fields'].get('category') != row['category']:
            raise ValidationError('Передайте поля уже выбранной категории заявки.')
        fields = draft_fields(data['fields'])
    elif action == 'submit':
        fields = draft_fields({**saved_details, 'category': row['category'], 'title': row['title'],
                               'justification': row['justification'], 'year': row['planning_year']})
    else:
        raise ValidationError('Передайте исправленные поля заявки.')

    if action == 'resubmit' and fields == previous:
        raise ValidationError('Измените хотя бы одно поле заявки перед повторной подачей.')

    _, _, _, year, details = fields
    is_exception = details.get('procurement_type') == 'exception'
    if action == 'resubmit' and is_exception != row['is_exception']:
        raise ValidationError('Порядок закупки закреплён при подаче. Для другого порядка создайте новую заявку.',
                              field='procurement_type')
    tariff_id, total, comment = None, None, None
    if row['category'] == 'vm':
        quote = estimate(db, details, year)
        if not quote['tariff']:
            raise ValidationError('Для выбранного года нет ставок. Выберите год с действующим тарифом.', field='year')
        tariff_id, total = quote['tariff']['id'], quote['total_kopecks']
        missing = shortages(quote['lines'])
        if missing:
            comment = 'При подаче: ' + shortage_message(missing) + '.'
    revision = row['revision']
    if action == 'resubmit' or fields != previous or tariff_id != row['tariff_set_id'] or total != row['estimate_kopecks']:
        revision += 1
        add_revision(db, row['id'], revision, fields, tariff_id, total, row['author_id'])
    if action == 'submit':
        register_route(db, row, details)
    return revision, comment, 'approval' if is_exception else 'review'


def check_resources(db, row, details, reserve):
    missing = shortages(availability(db, details, details['pool_id']))
    if missing:
        raise ApiError(409, 'Заявку пока нельзя согласовать или утвердить. ' + shortage_message(missing) + '.',
                       shortage=missing)
    if reserve:
        db.executemany('''INSERT INTO resource_allocations (request_id, pool_id, resource, quantity, status)
                          VALUES (?, ?, ?, ?, 'reserved')''',
                       [(row['id'], details['pool_id'], key, amount) for key, amount in vm_quantities(details).items()
                        if amount])


def fulfill(db, row, user, data, details):
    fact = data.get('fulfillment')
    if not isinstance(fact, dict):
        raise ValidationError('Заполните данные исполнения.')
    delivered = date_field(fact, 'delivered_on', 'Дата исполнения')
    if delivered > datetime.now(MOSCOW).date():
        raise ValidationError('Дата исполнения не может быть позже сегодняшней.', field='delivered_on')
    reference = text(fact, 'itsm_reference', 'Номер задачи ITSM', 100, optional=True)
    actual = vm_quantities(fact) if row['category'] == 'vm' else {
        'quantity': integer(fact, 'quantity', 'Фактическое количество', 1, 100_000),
    }
    mismatch = next((key for key, amount in actual.items() if details[key] != amount), None)
    if mismatch:
        raise ValidationError('Укажите утверждённый объём. Частичная выдача не предусмотрена.', field=mismatch)
    db.execute('INSERT INTO fulfillments VALUES (?, ?, ?, ?, ?, ?)',
               (row['id'], row['revision'], user['id'], delivered.isoformat(),
                json.dumps(actual, ensure_ascii=False), reference))
    db.execute("UPDATE resource_allocations SET status = 'allocated' WHERE request_id = ? AND status = 'reserved'",
               (row['id'],))


def transition(db, request_id, user, data):
    """Apply a command inside the caller's immediate transaction."""
    row, assignments = visible_request(db, request_id, user)
    action = data.get('action')
    if not isinstance(action, str) or action not in ACTIONS:
        raise ValidationError('Выберите действие с заявкой.')
    expected = integer(data, 'expected_version', 'Версия заявки', 1, 2**63 - 1)
    if expected != row['row_version']:
        raise ApiError(409, 'Заявка изменилась. Обновите карточку и повторите действие.', stale=True)
    command = available_commands(row).get(action)
    if command is None:
        raise ApiError(409, 'Действие недоступно в текущем статусе.')
    target, *roles = command
    if not can_act(row, user, assignments, *roles):
        raise ApiError(403, 'У этого пользователя нет прав на действие.')

    details = json.loads(row['category_data'])
    revision, comment = row['revision'], None
    if action in ('return', 'reject', 'cancel'):
        comment = text(data, 'comment', 'Причина', 1000)
    if action in ('submit', 'resubmit'):
        revision, comment, target = submit_revision(db, row, data, action, details)
    if action in ('agree', 'approve') and row['category'] == 'vm':
        check_resources(db, row, details, reserve=action == 'approve')
    if action == 'fulfill':
        fulfill(db, row, user, data, details)
    if action == 'cancel' and row['status'] == 'approved':
        db.execute("UPDATE resource_allocations SET status = 'released' WHERE request_id = ? AND status = 'reserved'",
                   (request_id,))

    db.execute('UPDATE requests SET status = ?, row_version = row_version + 1 WHERE id = ?', (target, request_id))
    if target in RESPONSIBLE_ROLES:
        db.execute('''UPDATE request_assignments SET opened_at = CURRENT_TIMESTAMP
                      WHERE request_id = ? AND role = ? AND opened_at IS NULL''',
                   (request_id, RESPONSIBLE_ROLES[target]))
    db.execute('''INSERT INTO request_events (request_id, revision, actor_id, action, from_status, to_status, comment)
                  VALUES (?, ?, ?, ?, ?, ?, ?)''', (request_id, revision, user['id'], action, row['status'], target, comment))
    return read_request(db, request_id, user)
