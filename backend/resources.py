from .validation import ValidationError, integer

POOL = "demo"
TARIFF = "case-2027-demo"
RESOURCE_NAMES = {"vcpu": "vCPU", "ram_gb": "RAM", "hdd_gb": "HDD"}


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
