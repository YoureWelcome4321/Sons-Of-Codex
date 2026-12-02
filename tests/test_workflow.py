from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backend.auth import DEMO_PASSWORD, current_user, demo_accounts, login, logout
from backend.db import SCHEMA, connection, initialize
from backend.demo import seed_requests
from backend.drafts import read_draft
from backend.errors import ApiError
from backend.resources import availability, estimate
from backend.validation import ValidationError
from backend.workflow import MOSCOW, list_requests, new_request, read_request, transition


VM = {
    'category': 'vm', 'title': 'ВМ для тестового стенда', 'justification': 'Нужна для проверок.',
    'year': 2027, 'vcpu': 4, 'ram_gb': 16, 'hdd_gb': 100,
    'starts_on': '2027-02-01', 'ends_on': '2027-06-30',
}
FACT = {'vcpu': 4, 'ram_gb': 16, 'hdd_gb': 100, 'delivered_on': datetime.now(MOSCOW).date().isoformat(),
        'itsm_reference': 'IT-42'}


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.path = Path(scratch.name) / 'test.sqlite'
        initialize(self.path)
        with connection(self.path) as db:
            self.users = {user['id']: user for user in demo_accounts(db)}

    def create(self, data=None, actor='author', submitted=True):
        with connection(self.path) as db:
            db.execute('BEGIN IMMEDIATE')
            return new_request(db, VM if data is None else data, self.users['demo-' + actor], submit=submitted)

    def step(self, card, action, actor, **fields):
        with connection(self.path) as db:
            db.execute('BEGIN IMMEDIATE')
            return transition(db, card['id'], self.users['demo-' + actor], {
                'action': action, 'expected_version': card['row_version'], **fields,
            })

    def card(self, request_id, actor='author'):
        with connection(self.path) as db:
            return read_request(db, request_id, self.users['demo-' + actor])

    def queue(self, actor, view='assigned'):
        with connection(self.path) as db:
            return [row['id'] for row in list_requests(db, self.users['demo-' + actor], view)['requests']]

    def assert_api_status(self, status, callback, *args, **kwargs):
        with self.assertRaises(ApiError) as caught:
            callback(*args, **kwargs)
        self.assertEqual(caught.exception.status, status)
        return caught.exception.payload

    def test_from_draft_to_closed_with_actual_and_permissions(self):
        draft = self.create(submitted=False)
        self.assert_api_status(404, self.card, draft['id'], 'owner')
        self.assert_api_status(404, self.card, draft['id'], 'author-2')
        self.assert_api_status(403, self.create, actor='owner')
        with connection(self.path) as db:
            self.assertIsNone(read_draft(db, draft['id'], 'demo-author-2'))
        submitted = self.step(self.card(draft['id']), 'submit', 'author')
        self.assertEqual(submitted['estimate_kopecks'], 425796)
        self.assertEqual(submitted['revisions'][0]['revision'], 1)
        self.assertEqual(self.queue('owner'), [draft['id']])
        self.assert_api_status(404, self.card, draft['id'], 'approver')
        self.assert_api_status(403, self.step, submitted, 'agree', 'author')

        agreed = self.step(submitted, 'agree', 'owner')
        self.assertEqual(agreed['status'], 'approval')
        self.assertEqual(self.queue('owner'), [])
        self.assertEqual(self.queue('owner', 'history'), [draft['id']])
        approved = self.step(agreed, 'approve', 'approver')
        self.assertEqual(approved['status'], 'approved')
        stale = self.assert_api_status(409, self.step, agreed, 'approve', 'approver')
        self.assertTrue(stale['stale'])
        self.assertEqual(self.queue('executor'), [draft['id']])
        in_work = self.step(approved, 'start', 'executor')
        self.assert_api_status(409, self.step, in_work, 'close', 'author')
        with self.assertRaises(ValidationError):
            self.step(in_work, 'fulfill', 'executor', fulfillment={**FACT, 'vcpu': 2})
        done = self.step(in_work, 'fulfill', 'executor', fulfillment=FACT)
        self.assertEqual(done['fulfillment']['itsm_reference'], 'IT-42')
        self.assertEqual(done['actions'], ['close'])
        self.assertEqual(self.queue('executor'), [draft['id']])
        self.assert_api_status(403, self.step, done, 'close', 'owner')
        self.assert_api_status(404, self.step, done, 'close', 'author-2')
        self.assertEqual(self.card(draft['id'])['actions'], ['close'])
        closed = self.step(done, 'close', 'author')
        self.assertEqual((closed['status'], closed['responsible_name'], len(closed['events'])), ('closed', None, 7))
        self.assertEqual([event['actor_role'] for event in closed['events'][:3]], ['author', 'executor', 'executor'])
        self.assertEqual(self.queue('executor'), [])
        self.assertEqual(self.queue('executor', 'history'), [draft['id']])
        stale = self.assert_api_status(409, self.step, done, 'close', 'executor')
        self.assertTrue(stale['stale'])
        self.assertEqual(self.card(draft['id'], 'owner')['status'], 'closed')
        with connection(self.path) as db:
            self.assertEqual([line['available'] for line in availability(db, VM)], [20, 48, 400])
            self.assertEqual({row['status'] for row in db.execute('SELECT status FROM resource_allocations')}, {'allocated'})

    def test_shortage_is_submitted_then_corrected_with_history(self):
        big = self.create({**VM, 'vcpu': 150, 'hdd_gb': 4})
        self.assertEqual((big['status'], big['estimate_kopecks']), ('review', 429902))
        self.assertIn('126', big['events'][0]['comment'])
        blocked = self.assert_api_status(409, self.step, big, 'agree', 'owner')
        self.assertEqual(blocked['shortage'][0]['shortage'], 126)
        with self.assertRaises(ValidationError):
            self.step(big, 'return', 'owner', comment='  ')
        self.step(big, 'return', 'owner', comment='Нужно уменьшить vCPU.')
        returned = self.card(big['id'])
        self.assertEqual(returned['status'], 'revision')
        same_fields = {**VM, 'vcpu': 150, 'hdd_gb': 4, 'title': f" {VM['title']} "}
        with self.assertRaisesRegex(ValidationError, 'Измените хотя бы одно поле'):
            self.step(returned, 'resubmit', 'author', fields=same_fields)
        self.assertEqual(self.card(returned['id']), returned)
        resent = self.step(returned, 'resubmit', 'author', fields=VM)
        self.assertEqual(resent['status'], 'review')
        self.assertEqual([v['estimate_kopecks'] for v in resent['revisions']], [425796, 429902])
        self.assertEqual(resent['events'][1]['comment'], 'Нужно уменьшить vCPU.')
        rejected = self.step(resent, 'reject', 'owner', comment='Потребность закрыта другим способом.')
        self.assertEqual((rejected['status'], rejected['actions']), ('rejected', []))

    def test_parallel_approvals_and_cancel_restore_capacity(self):
        data = {**VM, 'vcpu': 16, 'ram_gb': 0, 'hdd_gb': 0}
        first = self.step(self.create(data), 'agree', 'owner')
        second = self.step(self.create(data, actor='author-2'), 'agree', 'owner')

        def reserve(card):
            try:
                return self.step(card, 'approve', 'approver')
            except ApiError as error:
                return error.payload

        with ThreadPoolExecutor(max_workers=2) as threads:
            results = list(threads.map(reserve, (first, second)))
        approved, = [result for result in results if result.get('status') == 'approved']
        blocked, = [result for result in results if 'shortage' in result]
        self.assertEqual(blocked['shortage'][0]['shortage'], 8)
        with connection(self.path) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM resource_allocations WHERE status = 'reserved'").fetchone()[0], 1)
        cancelled = self.step(approved, 'cancel', 'approver', comment='Отменено до выдачи.')
        self.assertEqual(cancelled['status'], 'cancelled')
        other = second if approved['id'] == first['id'] else first
        self.assertEqual(self.step(other, 'approve', 'approver')['status'], 'approved')

    def test_equipment_and_software_use_same_workflow(self):
        for category in ('equipment', 'software'):
            with self.subTest(category=category):
                card = self.create({**VM, 'category': category, 'quantity': 2, 'quarter': 1, 'software_action': 'renew'})
                self.assertIsNone(card['estimate_kopecks'])
                for action, actor, fields in (
                    ('agree', 'owner', {}), ('approve', 'approver', {}), ('start', 'executor', {}),
                    ('fulfill', 'executor', {'fulfillment': {**FACT, 'quantity': 2}}), ('close', 'executor', {}),
                ):
                    card = self.step(card, action, actor, **fields)
                self.assertEqual(card['status'], 'closed')
                self.assertEqual(card['events'][0]['actor_role'], 'executor')
                self.assertEqual(card['fulfillment']['category_data'], {'quantity': 2})
        with connection(self.path) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM resource_allocations').fetchone()[0], 0)

    def test_invalid_submission_is_atomic_and_exact_limit_has_price(self):
        invalid_fields = [
            ({'year': 2028}, 'year'),
            ({'ends_on': '2027-01-01'}, 'ends_on'),
            ({'vcpu': '4'}, 'vcpu'),
            ({'vcpu': 0, 'ram_gb': 0, 'hdd_gb': 0}, 'vcpu'),
            ({'title': '  '}, 'title'),
        ]
        for fields, field in invalid_fields:
            with self.subTest(fields=fields), self.assertRaises(ValidationError) as failure:
                self.create({**VM, **fields})
            self.assertEqual(failure.exception.field, field)
        self.assertEqual(self.queue('author', 'mine'), [])
        with connection(self.path) as db:
            quote = estimate(db, {'vcpu': 24, 'ram_gb': 64, 'hdd_gb': 500}, 2027)
            self.assertEqual(quote['total_kopecks'], 1944509)
            self.assertTrue(all(line['shortage'] == 0 for line in quote['lines']))

    def test_purchase_exceptions_have_an_independent_decision_and_queue(self):
        for category, title in [('equipment', 'MacBook Pro'), ('software', 'Figma Editor')]:
            with self.subTest(category=category):
                data = {'category': category, 'title': title, 'year': 2027, 'quantity': 1,
                        'quarter': 1, 'justification': 'Для проекта', 'software_action': 'purchase'}
                with self.assertRaises(ValidationError) as standard_error:
                    self.create(data)
                self.assertEqual(standard_error.exception.field, 'procurement_type')
                exception = {**data, 'procurement_type': 'exception'}
                with self.assertRaises(ValidationError) as reason_error:
                    self.create(exception)
                self.assertEqual(reason_error.exception.field, 'exception_reason')
                draft = self.card(self.create({**data, 'title': 'Стандартная позиция'}, submitted=False)['id'])
                case = self.step(draft, 'submit', 'author', fields={**exception, 'exception_reason': 'Особый проект'})
                self.assertTrue(case['is_exception'])
                self.assertEqual(case['status'], 'approval')
                self.assertNotIn(case['id'], self.queue('owner'))
                self.assertIn(case['id'], self.queue('approver'))
                self.assert_api_status(404, self.card, case['id'], 'owner')
                self.assert_api_status(409, self.step, case, 'approve', 'approver')
                returned = self.step(case, 'return', 'approver', comment='Обоснуйте исключение')
                with self.assertRaises(ValidationError):
                    self.step(returned, 'resubmit', 'author', fields={**data, 'title': 'Стандартная позиция'})
                case = self.step(returned, 'resubmit', 'author', fields={**exception, 'exception_reason': 'Нужна совместимость'})
                self.assertEqual(case['status'], 'approval')
                approved = self.step(case, 'approve_exception', 'approver')
                self.assertEqual(approved['events'][0]['action'], 'approve_exception')
                self.assertIn(case['id'], self.queue('executor'))

    def test_future_fulfillment_date_is_rejected_without_state_change(self):
        case = self.create()
        case = self.step(case, 'agree', 'owner')
        case = self.step(case, 'approve', 'approver')
        case = self.step(case, 'start', 'executor')
        tomorrow = (datetime.now(MOSCOW).date() + timedelta(days=1)).isoformat()
        with self.assertRaises(ValidationError) as failure:
            self.step(case, 'fulfill', 'executor', fulfillment={**FACT, 'delivered_on': tomorrow})
        self.assertEqual(failure.exception.field, 'delivered_on')
        current = self.card(case['id'], 'executor')
        self.assertEqual(current['status'], 'in_progress')
        self.assertEqual(current['row_version'], case['row_version'])
        self.assertIsNone(current['fulfillment'])
        self.assertEqual(self.step(case, 'fulfill', 'executor', fulfillment=FACT)['status'], 'fulfilled')

    def test_session_switch_revokes_previous_token(self):
        with connection(self.path) as db:
            with self.assertRaises(ApiError):
                login(db, 'demo-author', 'bad', None)
            first, user = login(db, 'demo-author', DEMO_PASSWORD, None)
            self.assertEqual(user['department'], 'Дирекция заказных разработок')
            second, user = login(db, 'demo-owner', DEMO_PASSWORD, first)
            self.assertEqual(user['roles'], ['owner'])
            with self.assertRaises(ApiError):
                current_user(db, first)
            logout(db, second)
            with self.assertRaises(ApiError):
                current_user(db, second)

    def test_migration_preserves_existing_draft_and_event(self):
        legacy = self.path.with_name('legacy.sqlite')
        with connection(legacy) as db:
            db.executescript(SCHEMA.read_text())
            db.execute("INSERT INTO requests VALUES (7, 'demo-author', 'development', 'equipment', 'draft', CURRENT_TIMESTAMP)")
            db.execute('''INSERT INTO request_revisions (request_id, revision, title, justification, planning_year,
                          category_data, author_id) VALUES (7, 1, 'Монитор', 'Тест', 2027,
                          '{"quantity":1,"quarter":1,"recipients":""}', 'demo-author')''')
            db.execute("INSERT INTO request_events (request_id, revision, actor_id, action, to_status) VALUES (7, 1, 'demo-author', 'created', 'draft')")
        initialize(legacy)
        initialize(legacy)
        with connection(legacy) as db:
            card = read_request(db, 7, self.users['demo-author'])
            self.assertEqual((card['title'], card['status'], card['row_version'], len(card['events'])), ('Монитор', 'draft', 1, 1))
            self.assertEqual(len(demo_accounts(db)), 5)
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 2)

    def test_seed_requests_is_repeatable_and_keeps_pool_free(self):
        with connection(self.path) as db:
            db.execute('BEGIN IMMEDIATE')
            self.assertTrue(seed_requests(db))
            self.assertFalse(seed_requests(db))
            self.assertEqual([line['available'] for line in availability(db, VM)], [24, 64, 500])
        self.assertEqual(len(self.queue('author', 'mine')), 4)
        for actor in ('owner', 'approver', 'executor'):
            with self.subTest(actor=actor):
                self.assertEqual(len(self.queue(actor)), 1)


if __name__ == '__main__':
    unittest.main()
