ALTER TABLE requests ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1 CHECK (row_version > 0);

CREATE TABLE route_config (
    route_key TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id),
    approver_id TEXT NOT NULL REFERENCES users(id),
    executor_id TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE request_assignments (
    request_id INTEGER NOT NULL REFERENCES requests(id),
    role TEXT NOT NULL CHECK (role IN ('owner', 'approver', 'executor')),
    user_id TEXT NOT NULL REFERENCES users(id),
    opened_at TEXT,
    PRIMARY KEY (request_id, role)
);
CREATE INDEX assignments_by_user ON request_assignments (user_id, opened_at, request_id);
CREATE INDEX requests_by_author ON requests (author_id, id);
CREATE INDEX events_by_request ON request_events (request_id, id);

CREATE TABLE user_credentials (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    salt BLOB NOT NULL,
    digest BLOB NOT NULL
);
CREATE TABLE sessions (
    digest BLOB PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
);
CREATE TABLE active_tariffs (
    planning_year INTEGER PRIMARY KEY,
    tariff_set_id TEXT NOT NULL REFERENCES tariff_sets(id)
);
CREATE TABLE fulfillments (
    request_id INTEGER PRIMARY KEY,
    revision INTEGER NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id),
    delivered_on TEXT NOT NULL,
    category_data TEXT NOT NULL CHECK (json_valid(category_data)),
    itsm_reference TEXT NOT NULL,
    FOREIGN KEY (request_id, revision) REFERENCES request_revisions(request_id, revision)
);

UPDATE departments SET name = 'Дирекция заказных разработок'
    WHERE id = 'development' AND name = 'Дирекция разработки';
INSERT INTO departments (id, name) VALUES ('marketing', 'Дирекция маркетинга');
INSERT INTO users (id, department_id, name) VALUES ('demo-author-2', 'marketing', 'Тестовый заявитель 2');
INSERT INTO user_roles (user_id, role) VALUES ('demo-author-2', 'author');
INSERT INTO route_config VALUES
    ('vm:demo', 'demo-owner', 'demo-approver', 'demo-executor'),
    ('equipment', 'demo-owner', 'demo-approver', 'demo-executor'),
    ('software', 'demo-owner', 'demo-approver', 'demo-executor');
INSERT INTO active_tariffs VALUES (2027, 'case-2027-demo');
