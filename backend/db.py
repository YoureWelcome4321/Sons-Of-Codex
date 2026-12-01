from contextlib import contextmanager
from pathlib import Path
import sqlite3

from .auth import seed_demo_credentials

SCHEMA = Path(__file__).with_name("schema.sql")
WORKFLOW_SCHEMA = Path(__file__).with_name("workflow.sql")


@contextmanager
def connection(path):
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connection(path) as db:
        db.executescript(SCHEMA.read_text(encoding="utf-8"))
        db.execute("BEGIN IMMEDIATE")
        if db.execute("PRAGMA user_version").fetchone()[0] < 2:
            statement = ""
            for line in WORKFLOW_SCHEMA.read_text(encoding="utf-8").splitlines(keepends=True):
                statement += line
                if sqlite3.complete_statement(statement):
                    db.execute(statement)
                    statement = ""
            if statement.strip():
                raise ValueError("Незавершённое выражение в миграции.")
            seed_demo_credentials(db)
            db.execute("PRAGMA user_version = 2")
