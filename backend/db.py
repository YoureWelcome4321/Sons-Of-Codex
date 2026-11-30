from contextlib import contextmanager
from pathlib import Path
import sqlite3

SCHEMA = Path(__file__).with_name("schema.sql")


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
