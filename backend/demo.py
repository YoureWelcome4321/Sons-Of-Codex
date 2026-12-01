from .auth import demo_accounts
from .workflow import new_request, transition

VM_EXAMPLE = {
    'category': 'vm', 'year': 2027, 'vcpu': 4, 'ram_gb': 16, 'hdd_gb': 100,
    'starts_on': '2027-02-01', 'ends_on': '2027-06-30',
    'title': 'ВМ для тестового стенда', 'justification': 'Развернуть тестовое окружение для команды.',
}


def seed_requests(db):
    """Populate an empty demo database without reserving any virtual resources."""
    if db.execute('SELECT 1 FROM requests LIMIT 1').fetchone():
        return False
    users = {user['id']: user for user in demo_accounts(db)}
    author, owner, approver = (users[f'demo-{role}'] for role in ('author', 'owner', 'approver'))
    new_request(db, VM_EXAMPLE, author)
    new_request(db, {**VM_EXAMPLE, 'title': 'ВМ с дефицитом vCPU', 'vcpu': 150, 'hdd_gb': 4}, author, submit=True)
    equipment = new_request(db, {
        'category': 'equipment', 'year': 2027, 'title': 'Мониторы для тестирования интерфейсов',
        'justification': 'Оснастить два рабочих места.', 'quantity': 2, 'quarter': 1,
    }, author, submit=True)
    for action, actor in (('agree', owner), ('approve', approver)):
        equipment = transition(db, equipment['id'], actor, {'action': action, 'expected_version': equipment['row_version']})
    software = new_request(db, {
        'category': 'software', 'year': 2027, 'title': 'Продление лицензий редактора диаграмм',
        'justification': 'Сохранить доступ для аналитиков проекта.', 'quantity': 3, 'quarter': 1, 'software_action': 'renew',
    }, author, submit=True)
    transition(db, software['id'], owner, {'action': 'agree', 'expected_version': software['row_version']})
    return True
