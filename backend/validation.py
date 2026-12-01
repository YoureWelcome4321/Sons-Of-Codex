from datetime import date


class ValidationError(ValueError):
    def __init__(self, message, field=None):
        super().__init__(message)
        self.field = field


def text(data, key, label, limit, optional=False):
    value = data.get(key, "")
    if not isinstance(value, str):
        raise ValidationError(f"Поле «{label}» должно быть текстом.", field=key)
    value = value.strip()
    if not value and not optional:
        raise ValidationError(f"Заполните поле «{label}».", field=key)
    if len(value) > limit:
        raise ValidationError(f"В поле «{label}» допускается не более {limit} символов.", field=key)
    return value


def integer(data, key, label, low, high):
    value = data.get(key)
    if type(value) is not int or not low <= value <= high:
        raise ValidationError(f"Поле «{label}» должно быть целым числом от {low} до {high}.", field=key)
    return value


def date_field(data, key, label):
    value = text(data, key, label, 10)
    try:
        result = date.fromisoformat(value)
        if value == result.isoformat():
            return result
    except ValueError:
        pass
    raise ValidationError(f"Укажите корректную дату в поле «{label}».", field=key)
