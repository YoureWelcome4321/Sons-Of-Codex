export function validateFields(form) {
  const errors = {};
  const controls = form.elements;
  for (const control of controls) {
    if (!control.name || !control.willValidate) continue;
    const { name, validity, value } = control;
    if (validity.badInput) {
      errors[name] = control.type === 'date' ? 'Укажите корректную дату.' : 'Укажите целое число.';
    } else if (control.required && !value.trim()) {
      errors[name] = 'Заполните это поле.';
    } else if (validity.stepMismatch) {
      errors[name] = 'Укажите целое число.';
    } else if (validity.rangeUnderflow || validity.rangeOverflow) {
      if (control.type === 'date') errors[name] = 'Дата вне допустимого периода.';
      else if (control.min && control.max) errors[name] = `Допустимое значение от ${control.min} до ${control.max}.`;
      else errors[name] = 'Значение вне допустимого диапазона.';
    } else if (!validity.valid) {
      errors[name] = 'Проверьте значение в этом поле.';
    }
  }
  return errors;
}

export function Field({ label, hint, error, as: Control = 'input', children, name, id = `request-${name}`, required, ...props }) {
  const description = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="request-field">
      <label htmlFor={id}>
        <span>{label}{required && <span className="required-mark" aria-hidden="true"> *</span>}</span>
      </label>
      <Control {...props} id={id} name={name} required={required} aria-invalid={error ? true : undefined}
        aria-describedby={description || undefined}>{children}</Control>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {error && <span className="field-error" id={`${id}-error`}>{error}</span>}
    </div>
  );
}
