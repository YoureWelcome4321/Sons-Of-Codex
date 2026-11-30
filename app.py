import argparse
from contextlib import contextmanager
from datetime import date
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
AUTHOR = "demo-author"
POOL = "demo"
TARIFF = "case-2027-demo"
RESOURCE_NAMES = {"vcpu": "vCPU", "ram_gb": "RAM", "hdd_gb": "HDD"}
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/main.css": ("main.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
}


class ValidationError(ValueError):
    pass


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
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))


def text(data, key, label, limit, optional=False):
    value = data.get(key, "")
    if not isinstance(value, str):
        raise ValidationError(f"Поле «{label}» должно быть текстом.")
    value = value.strip()
    if (not value and not optional) or len(value) > limit:
        raise ValidationError(f"Проверьте поле «{label}». Максимум {limit} символов.")
    return value


def integer(data, key, label, low, high):
    value = data.get(key)
    if type(value) is not int or not low <= value <= high:
        raise ValidationError(f"Поле «{label}» должно быть целым числом от {low} до {high}.")
    return value


def date_field(data, key, label):
    value = text(data, key, label, 10)
    try:
        result = date.fromisoformat(value)
        if value == result.isoformat():
            return result
    except ValueError:
        pass
    raise ValidationError(f"Укажите корректную дату в поле «{label}».")


def vm_quantities(data):
    quantities = {key: integer(data, key, label, 0, 1_000_000)
                  for key, label in RESOURCE_NAMES.items()}
    if not any(quantities.values()):
        raise ValidationError("Укажите положительное количество хотя бы одного ресурса.")
    return quantities


def estimate(db, quantities, year):
    tariff = db.execute(
        "SELECT * FROM tariff_sets WHERE id = ? AND planning_year = ?", (TARIFF, year)
    ).fetchone()
    rates = dict(db.execute(
        "SELECT resource, millirubles FROM tariff_rates WHERE tariff_set_id = ?", (TARIFF,)
    )) if tariff else {}
    if len(rates) != len(RESOURCE_NAMES):
        tariff, rates = None, {}
    available = dict(db.execute(
        """SELECT r.resource, r.capacity - r.baseline_used - COALESCE(SUM(a.quantity), 0)
           FROM pool_resources r
           LEFT JOIN resource_allocations a ON a.pool_id = r.pool_id AND a.resource = r.resource
               AND a.status IN ('reserved', 'allocated')
           WHERE r.pool_id = ?
           GROUP BY r.resource""",
        (POOL,),
    ))
    lines = []
    for key, label in RESOURCE_NAMES.items():
        quantity = quantities[key]
        rate = rates.get(key)
        lines.append({
            "label": label, "quantity": quantity, "available": available[key],
            "shortage": max(0, quantity - available[key]), "rate_millirubles": rate,
            "line_millirubles": quantity * rate if rate is not None else None,
        })
    total = (sum(line["line_millirubles"] for line in lines) + 5) // 10 if tariff else None
    return {"lines": lines, "total_kopecks": total, "tariff": dict(tariff) if tariff else None}


def draft_fields(data):
    category = data.get("category")
    if category not in ("vm", "equipment", "software"):
        raise ValidationError("Выберите категорию заявки.")
    title = text(data, "title", "Что нужно", 120)
    justification = text(data, "justification", "Обоснование", 1000)
    year = integer(data, "year", "Год планирования", 2000, 2100)
    if category == "vm":
        starts = date_field(data, "starts_on", "Начало проекта")
        ends = date_field(data, "ends_on", "Окончание проекта")
        if ends < starts:
            raise ValidationError("Окончание проекта должно быть не раньше начала.")
        details = {**vm_quantities(data), "pool_id": POOL,
                   "starts_on": starts.isoformat(), "ends_on": ends.isoformat()}
    else:
        details = {
            "quantity": integer(data, "quantity", "Количество", 1, 100_000),
            "quarter": integer(data, "quarter", "Квартал", 1, 4),
            "recipients": text(data, "recipients", "Получатели", 1000, optional=True),
        }
        if category == "software":
            action = data.get("software_action")
            if action not in ("purchase", "renew"):
                raise ValidationError("Выберите закупку или продление.")
            details["software_action"] = action
    return category, title, justification, year, details


def create_draft(db, data):
    category, title, justification, year, details = draft_fields(data)
    if category == "vm":
        quote = estimate(db, details, year)
        tariff_id = quote["tariff"]["id"] if quote["tariff"] else None
        total = quote["total_kopecks"]
    else:
        tariff_id, total = None, None
    request_id = db.execute(
        """INSERT INTO requests (author_id, department_id, category, status)
           SELECT id, department_id, ?, 'draft' FROM users WHERE id = ?""",
        (category, AUTHOR),
    ).lastrowid
    db.execute(
        """INSERT INTO request_revisions (
               request_id, revision, title, justification, planning_year,
               category_data, tariff_set_id, estimate_kopecks, author_id
           ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)""",
        (request_id, title, justification, year, json.dumps(details, ensure_ascii=False), tariff_id, total, AUTHOR),
    )
    db.execute(
        """INSERT INTO request_events (request_id, revision, actor_id, action, to_status)
           VALUES (?, 1, ?, 'created', 'draft')""", (request_id, AUTHOR),
    )
    return {"id": request_id, "status": "draft", "total_kopecks": total}


def read_draft(db, request_id):
    row = db.execute(
        """SELECT r.id, r.category, r.status, v.title, v.justification, v.planning_year,
                  v.category_data, v.tariff_set_id, v.estimate_kopecks
           FROM requests r
           JOIN request_revisions v ON v.request_id = r.id
           WHERE r.id = ? AND r.author_id = ?
           ORDER BY v.revision DESC LIMIT 1""",
        (request_id, AUTHOR),
    ).fetchone()
    if row is None:
        return None
    draft = dict(row)
    draft["category_data"] = json.loads(draft["category_data"])
    return draft


class Handler(BaseHTTPRequestHandler):
    def send_data(self, status, content, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, status, data):
        self.send_data(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ASSETS:
            asset, mime = ASSETS[path]
            self.send_data(HTTPStatus.OK, (ROOT / "web" / asset).read_bytes(), mime)
            return
        if path == "/health":
            with connection(self.server.db_path) as db:
                db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
            self.send_json(HTTPStatus.OK, {"status": "ok"})
            return
        if match := re.fullmatch(r"/api/drafts/([0-9]{1,18})", path):
            with connection(self.server.db_path) as db:
                draft = read_draft(db, int(match[1]))
            if draft:
                self.send_json(HTTPStatus.OK, draft)
                return
        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Запись не найдена."})

    def read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ValidationError("Передайте данные в формате JSON.")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValidationError("Проверьте размер запроса.") from None
        if not 0 < size <= 16_384:
            raise ValidationError("Проверьте размер запроса.")
        try:
            data = json.loads(self.rfile.read(size))
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ValidationError("Проверьте формат запроса.") from None
        if not isinstance(data, dict):
            raise ValidationError("Передайте поля заявки.")
        return data

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in ("/api/estimate", "/api/drafts"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Действие не найдено."})
            return
        try:
            data = self.read_json()
            with connection(self.server.db_path) as db:
                if path == "/api/estimate":
                    result = estimate(db, vm_quantities(data), integer(data, "year", "Год планирования", 2000, 2100))
                    status = HTTPStatus.OK
                else:
                    result = create_draft(db, data)
                    status = HTTPStatus.CREATED
        except ValidationError as error:
            self.send_json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": str(error)})
            return
        self.send_json(status, result)


def main():
    parser = argparse.ArgumentParser(description="Локальный каркас ИТ-заявок БФТ")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "checkpoint.sqlite")
    args = parser.parse_args()
    initialize(args.db)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.db_path = args.db
        print(f"Форма заявки открывается по адресу http://127.0.0.1:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
