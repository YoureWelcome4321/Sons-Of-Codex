import json

from .resources import POOL, estimate, vm_quantities
from .validation import ValidationError, date_field, integer, text

DEMO_EXCEPTIONS = {"equipment": ("macbook", "макбук"), "software": ("figma", "фигма")}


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
            raise ValidationError("Окончание проекта должно быть не раньше начала.", field="ends_on")
        details = {**vm_quantities(data), "pool_id": POOL,
                   "starts_on": starts.isoformat(), "ends_on": ends.isoformat()}
    else:
        details = {
            "quantity": integer(data, "quantity", "Количество", 1, 100_000),
            "quarter": integer(data, "quarter", "Квартал", 1, 4),
            "recipients": text(data, "recipients", "Получатели", 1000, optional=True),
        }
        mode = data.get("procurement_type", "standard")
        if mode not in ("standard", "exception"):
            raise ValidationError("Выберите порядок закупки.", field="procurement_type")
        if mode == "standard" and any(name in title.casefold() for name in DEMO_EXCEPTIONS[category]):
            raise ValidationError("Для этой позиции выберите закупку как исключение.", field="procurement_type")
        if mode == "exception":
            details["procurement_type"] = mode
            details["exception_reason"] = text(data, "exception_reason", "Обоснование исключения", 1000)
        if category == "software":
            action = data.get("software_action")
            if action not in ("purchase", "renew"):
                raise ValidationError("Выберите закупку или продление.", field="software_action")
            details["software_action"] = action
    return category, title, justification, year, details


def add_revision(db, request_id, revision, fields, tariff_id, total, author):
    _, title, justification, year, details = fields
    db.execute(
        """INSERT INTO request_revisions (
               request_id, revision, title, justification, planning_year,
               category_data, tariff_set_id, estimate_kopecks, author_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (request_id, revision, title, justification, year, json.dumps(details, ensure_ascii=False),
         tariff_id, total, author),
    )


def create_draft(db, data, author):
    fields = draft_fields(data)
    category, _, _, year, details = fields
    tariff_id, total = None, None
    if category == "vm":
        quote = estimate(db, details, year)
        tariff_id = quote["tariff"]["id"] if quote["tariff"] else None
        total = quote["total_kopecks"]
    request_id = db.execute(
        """INSERT INTO requests (author_id, department_id, category, status)
           SELECT id, department_id, ?, 'draft' FROM users WHERE id = ?""",
        (category, author),
    ).lastrowid
    add_revision(db, request_id, 1, fields, tariff_id, total, author)
    db.execute(
        """INSERT INTO request_events (request_id, revision, actor_id, action, to_status)
           VALUES (?, 1, ?, 'created', 'draft')""", (request_id, author),
    )
    return {"id": request_id, "status": "draft", "total_kopecks": total}


def read_draft(db, request_id, author):
    row = db.execute(
        """SELECT r.id, r.category, r.status, v.title, v.justification, v.planning_year,
                  v.category_data, v.tariff_set_id, v.estimate_kopecks
           FROM requests r
           JOIN request_revisions v ON v.request_id = r.id
           WHERE r.id = ? AND r.author_id = ?
           ORDER BY v.revision DESC LIMIT 1""",
        (request_id, author),
    ).fetchone()
    if row is None:
        return None
    draft = dict(row)
    draft["category_data"] = json.loads(draft["category_data"])
    return draft
