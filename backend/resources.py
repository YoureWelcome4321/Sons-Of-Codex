from .validation import ValidationError, integer

POOL = "demo"
RESOURCE_NAMES = {"vcpu": "vCPU", "ram_gb": "RAM", "hdd_gb": "HDD"}


def vm_quantities(data):
    quantities = {key: integer(data, key, label, 0, 1_000_000)
                  for key, label in RESOURCE_NAMES.items()}
    if not any(quantities.values()):
        raise ValidationError("Укажите положительное количество хотя бы одного ресурса.", field="vcpu")
    return quantities


def availability(db, quantities, pool=POOL):
    available = dict(db.execute(
        """SELECT r.resource, r.capacity - r.baseline_used - COALESCE(SUM(a.quantity), 0)
           FROM pool_resources r
           LEFT JOIN resource_allocations a ON a.pool_id = r.pool_id AND a.resource = r.resource
               AND a.status IN ('reserved', 'allocated')
           WHERE r.pool_id = ?
           GROUP BY r.resource""",
        (pool,),
    ))
    return [{"resource": key, "label": label, "quantity": quantities[key], "available": available[key],
             "shortage": max(0, quantities[key] - available[key])}
            for key, label in RESOURCE_NAMES.items()]


def estimate(db, quantities, year):
    tariff = db.execute(
        """SELECT t.* FROM active_tariffs a JOIN tariff_sets t ON t.id = a.tariff_set_id
           WHERE a.planning_year = ? AND t.planning_year = ?""", (year, year)
    ).fetchone()
    rates = dict(db.execute(
        "SELECT resource, millirubles FROM tariff_rates WHERE tariff_set_id = ?", (tariff['id'],)
    )) if tariff else {}
    if set(rates) != set(RESOURCE_NAMES):
        tariff, rates = None, {}
    lines = availability(db, quantities)
    for line in lines:
        rate = rates.get(line['resource'])
        line['rate_millirubles'] = rate
        line['line_millirubles'] = line['quantity'] * rate if rate is not None else None
    total = (sum(line["line_millirubles"] for line in lines) + 5) // 10 if tariff else None
    return {"lines": lines, "total_kopecks": total, "tariff": dict(tariff) if tariff else None}
