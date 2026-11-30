PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    department_id TEXT NOT NULL REFERENCES departments(id),
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_roles (
    user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('author', 'owner', 'approver', 'executor')),
    PRIMARY KEY (user_id, role)
);
CREATE TABLE IF NOT EXISTS resource_pools (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pool_resources (
    pool_id TEXT NOT NULL REFERENCES resource_pools(id),
    resource TEXT NOT NULL CHECK (resource IN ('vcpu', 'ram_gb', 'hdd_gb')),
    capacity INTEGER NOT NULL CHECK (capacity >= 0),
    baseline_used INTEGER NOT NULL CHECK (baseline_used BETWEEN 0 AND capacity),
    PRIMARY KEY (pool_id, resource)
);
CREATE TABLE IF NOT EXISTS tariff_sets (
    id TEXT PRIMARY KEY,
    planning_year INTEGER NOT NULL,
    currency TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('month', 'year')),
    source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tariff_rates (
    tariff_set_id TEXT NOT NULL REFERENCES tariff_sets(id),
    resource TEXT NOT NULL CHECK (resource IN ('vcpu', 'ram_gb', 'hdd_gb')),
    millirubles INTEGER NOT NULL CHECK (millirubles >= 0),
    PRIMARY KEY (tariff_set_id, resource)
);
CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id),
    department_id TEXT NOT NULL REFERENCES departments(id),
    category TEXT NOT NULL CHECK (category IN ('vm', 'equipment', 'software')),
    status TEXT NOT NULL CHECK (status IN (
        'draft', 'review', 'revision', 'approval', 'approved', 'in_progress',
        'fulfilled', 'closed', 'rejected', 'cancelled'
    )),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS request_revisions (
    request_id INTEGER NOT NULL REFERENCES requests(id),
    revision INTEGER NOT NULL CHECK (revision > 0),
    title TEXT NOT NULL,
    justification TEXT NOT NULL,
    planning_year INTEGER NOT NULL,
    category_data TEXT NOT NULL CHECK (json_valid(category_data)),
    tariff_set_id TEXT REFERENCES tariff_sets(id),
    estimate_kopecks INTEGER CHECK (estimate_kopecks >= 0),
    author_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (request_id, revision)
);
CREATE TABLE IF NOT EXISTS request_events (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES requests(id),
    revision INTEGER NOT NULL,
    actor_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (request_id, revision) REFERENCES request_revisions(request_id, revision)
);
CREATE TABLE IF NOT EXISTS resource_allocations (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES requests(id),
    pool_id TEXT NOT NULL,
    resource TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    status TEXT NOT NULL CHECK (status IN ('reserved', 'allocated', 'released')),
    FOREIGN KEY (pool_id, resource) REFERENCES pool_resources(pool_id, resource)
);
CREATE UNIQUE INDEX IF NOT EXISTS active_allocation_per_request
    ON resource_allocations (request_id, resource) WHERE status IN ('reserved', 'allocated');

INSERT OR IGNORE INTO departments VALUES
    ('development', 'Дирекция разработки'), ('it', 'Дирекция ИТ');
INSERT OR IGNORE INTO users VALUES
    ('demo-author', 'development', 'Тестовый заявитель'),
    ('demo-owner', 'it', 'Тестовый владелец ресурсов'),
    ('demo-approver', 'it', 'Тестовый утверждающий'),
    ('demo-executor', 'it', 'Тестовый исполнитель');
INSERT OR IGNORE INTO user_roles VALUES
    ('demo-author', 'author'), ('demo-owner', 'owner'),
    ('demo-approver', 'approver'), ('demo-executor', 'executor');

INSERT OR IGNORE INTO resource_pools VALUES ('demo', 'Тестовый пул ВМ');
INSERT OR IGNORE INTO pool_resources VALUES
    ('demo', 'vcpu', 48, 24), ('demo', 'ram_gb', 128, 64), ('demo', 'hdd_gb', 1000, 500);
INSERT OR IGNORE INTO tariff_sets VALUES
    ('case-2027-demo', 2027, 'RUB', 'month', 'Опросный лист, 1.Сбор потребностей!G7. Месяц принят для демо.');
INSERT OR IGNORE INTO tariff_rates VALUES
    ('case-2027-demo', 'vcpu', 15342), ('case-2027-demo', 'ram_gb', 119131),
    ('case-2027-demo', 'hdd_gb', 22905);
