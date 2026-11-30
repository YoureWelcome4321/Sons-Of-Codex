from datetime import date


class ValidationError(ValueError):
    pass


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
