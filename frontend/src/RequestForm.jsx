import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, WandSparkles } from 'lucide-react';

import EstimatePanel from './EstimatePanel.jsx';
import Intro from './Intro.jsx';
import RevisionComment from './RevisionComment.jsx';
import { Field, validateFields } from './FormFields.jsx';
import { numericValue, postJson } from './api.js';
import { categories, categoryIcons } from './labels.js';

const numericFields = ['year', 'vcpu', 'ram_gb', 'hdd_gb', 'quantity', 'quarter'];
const examples = {
  vm: {
    year: '2027', title: 'ВМ для тестового стенда', vcpu: '4', ram_gb: '16', hdd_gb: '100',
    starts_on: '2027-02-01', ends_on: '2027-06-30',
    justification: 'Развернуть тестовое окружение для команды разработки.',
  },
  equipment: {
    year: '2027', title: 'Дополнительный монитор', quantity: '2', quarter: '2',
    procurement_type: 'standard', exception_reason: '',
    recipients: '', justification: 'Оснастить два рабочих места для тестирования интерфейсов.',
  },
  software: {
    year: '2027', title: 'Лицензии редактора диаграмм', quantity: '3', quarter: '1',
    procurement_type: 'standard', exception_reason: '',
    software_action: 'renew', recipients: '', justification: 'Продлить доступ для аналитиков проекта.',
  },
};
const initialFields = {
  year: examples.vm.year, title: '', justification: '', vcpu: '', ram_gb: '', hdd_gb: '', starts_on: '', ends_on: '',
  quantity: '', quarter: '', recipients: '', software_action: '',
  procurement_type: 'standard', exception_reason: '',
};
const titleLabels = { vm: 'Что нужно', equipment: 'Наименование оборудования', software: 'Наименование ПО' };

function validateRequest(form, category) {
  const errors = validateFields(form);
  const controls = form.elements;
  if (category === 'vm') {
    const resources = ['vcpu', 'ram_gb', 'hdd_gb'];
    if (resources.every((name) => !errors[name] && Number(controls.namedItem(name).value) === 0)) {
      errors.vcpu = 'Укажите положительное количество хотя бы одного ресурса.';
    }
    if (!errors.starts_on && !errors.ends_on && controls.ends_on.value < controls.starts_on.value) {
      errors.ends_on = 'Окончание проекта должно быть не раньше начала.';
    }
  }
  return errors;
}

function VmFields({ bind }) {
  return (
    <fieldset className="section">
      <legend>Ресурсы и сроки</legend>
      <div className="fields three">
        <Field label="vCPU, шт." {...bind('vcpu')} type="number" min="0" max="1000000" step="1" required />
        <Field label="RAM, ГБ" {...bind('ram_gb')} type="number" min="0" max="1000000" step="1" required />
        <Field label="HDD, ГБ" {...bind('hdd_gb')} type="number" min="0" max="1000000" step="1" required />
      </div>
      <div className="fields two">
        <Field label="Начало проекта" {...bind('starts_on')} type="date" required />
        <Field label="Окончание проекта" {...bind('ends_on')} type="date" required />
      </div>
    </fieldset>
  );
}

function PurchaseFields({ category, bind, exception, procurementLocked }) {
  return (
    <fieldset className="section">
      <legend>Параметры закупки</legend>
      <div className="fields two">
        <Field label="Количество, шт." {...bind('quantity')} type="number" min="1" max="100000" step="1" required />
        <Field label="Квартал" as="select" {...bind('quarter')} required>
          <option value="">Выберите квартал</option>
          <option value="1">I квартал</option>
          <option value="2">II квартал</option>
          <option value="3">III квартал</option>
          <option value="4">IV квартал</option>
        </Field>
      </div>
      {category === 'software' && (
        <Field label="Вид запроса" as="select" {...bind('software_action')} required>
          <option value="">Выберите вид запроса</option>
          <option value="purchase">Закупка</option>
          <option value="renew">Продление</option>
        </Field>
      )}
      <Field label="ФИО получателей" hint="Необязательно. Укажите для именной выдачи." as="textarea"
        {...bind('recipients')} rows={2} maxLength={1000} />
      <Field label="Порядок закупки" as="select" {...bind('procurement_type')} disabled={procurementLocked}
        hint={procurementLocked ? 'Порядок закреплён при подаче.' : 'Исключение направляется сразу утверждающему.'} required>
        <option value="standard">Стандартная закупка</option>
        <option value="exception">Закупка как исключение</option>
      </Field>
      {exception && <Field label="Обоснование исключения" as="textarea" {...bind('exception_reason')}
        rows={2} maxLength={1000} required />}
    </fieldset>
  );
}

export default function RequestForm({ user, card, revisionComment, onSaved, onReload }) {
  const [category, setCategory] = useState(card?.category ?? 'vm');
  const [savedFields] = useState(() => {
    const last = card?.revisions[0];
    if (!last) return null;
    const details = Object.fromEntries(Object.entries(last.category_data).map(([key, value]) => [key, String(value)]));
    return { ...initialFields, ...details, title: last.title, justification: last.justification, year: String(last.planning_year) };
  });
  const [fieldsByCategory, setFieldsByCategory] = useState(() => savedFields ? { [category]: savedFields } : {});
  const fields = fieldsByCategory[category] ?? initialFields;
  const isRevision = card?.status === 'revision';
  const unchangedRevision = isRevision && Object.entries(savedFields).every(([name, value]) => (
    numericFields.includes(name) ? numericValue(fields[name]) === numericValue(value) : fields[name].trim() === value.trim()
  ));
  const procurementLocked = category !== 'vm' && isRevision;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  function updateFields(values) {
    setFieldsByCategory((current) => ({ ...current, [category]: { ...(current[category] ?? initialFields), ...values } }));
  }

  function bind(name) {
    return {
      name,
      value: fields[name],
      error: fieldErrors[name],
      onChange: (event) => {
        const { value, form } = event.currentTarget;
        updateFields({ [name]: value });
        const relatedFields = [name];
        if (name === 'starts_on') relatedFields.push('ends_on');
        if (name === 'ram_gb' || name === 'hdd_gb') relatedFields.push('vcpu');
        const markedFields = relatedFields.filter((key) => fieldErrors[key]);
        if (markedFields.length) {
          const errors = validateRequest(form, category);
          setFieldErrors((current) => {
            const updated = { ...current };
            for (const key of markedFields) {
              if (errors[key]) updated[key] = errors[key];
              else delete updated[key];
            }
            return updated;
          });
        }
      },
    };
  }

  function changeCategory(value) {
    setCategory(value);
    setError(null);
    setFieldErrors({});
  }

  function loadExample() {
    updateFields(examples[category]);
    setError(null);
    setFieldErrors({});
  }

  async function saveRequest(event) {
    event.preventDefault();
    if (saving || unchangedRevision) return;

    const form = event.currentTarget;
    const errors = validateRequest(form, category);
    const [firstError] = Object.keys(errors);
    setError(null);
    setFieldErrors(errors);
    if (firstError) {
      form.elements.namedItem(firstError).focus();
      return;
    }

    const submittedFields = Object.fromEntries(new FormData(form));
    const data = { category, ...submittedFields };
    if (procurementLocked) data.procurement_type = fields.procurement_type;
    for (const key of numericFields) {
      if (Object.hasOwn(data, key)) data[key] = numericValue(data[key]);
    }
    setSaving(true);
    try {
      let result;
      if (card) {
        result = await postJson(`/api/requests/${card.id}/actions`, {
          action: isRevision ? 'resubmit' : 'submit',
          expected_version: card.row_version,
          fields: data,
        });
      } else {
        const path = event.nativeEvent.submitter?.value === 'draft' ? '/api/drafts' : '/api/requests';
        result = await postJson(path, data);
      }
      onSaved(result);
    } catch (failure) {
      const field = failure.payload?.field;
      const control = field && form.elements.namedItem(field);
      if (control && control.value === submittedFields[field]) {
        setFieldErrors({ [field]: failure.message });
        control.focus();
      } else {
        setError(failure);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="shell work-page">
      <Intro title={card ? `Редактирование заявки №${card.id}` : 'Новая заявка'}
        description={card ? 'Проверьте параметры перед отправкой на согласование.' : 'Укажите потребность подразделения и отправьте заявку на согласование.'}>
        {card ? <a className="secondary button-link" href={`#requests/${card.id}`}>
          <ArrowLeft size={17} aria-hidden="true" /> Вернуться в карточку
        </a> : (
          <motion.button className="secondary" type="button" onClick={loadExample} disabled={saving} whileTap={{ scale: .98 }}>
            <WandSparkles size={16} aria-hidden="true" /> Загрузить пример
          </motion.button>
        )}
      </Intro>
      <div className="request-editor">
        {card ? <p className="form-category">{categories.find(([key]) => key === category)?.[1]}</p> : (
          <div className="category" role="group" aria-label="Категория заявки">
          {categories.map(([value, label]) => {
            const Icon = categoryIcons[value];
            return (
              <button key={value} type="button" aria-pressed={category === value}
                onClick={() => changeCategory(value)} disabled={saving}>
                {category === value && <motion.span className="category-selection" layoutId="category-selection" />}
                <Icon size={18} aria-hidden="true" /> {label}
              </button>
            );
          })}
          </div>
        )}
        <div className={`workspace${revisionComment ? ' workspace--revision' : ''}`}>
          {revisionComment && <RevisionComment event={revisionComment} />}
          <form id="request-form" onSubmit={saveRequest} noValidate>
            <div className="section">
              <h2>Потребность</h2>
              <div className="required-guide">
                <p><span className="required-mark" aria-hidden="true">* </span>Поля со звёздочкой обязательны.</p>
                <div aria-live="polite">
                  {Object.keys(fieldErrors).length > 0 && <p className="form-message error">Проверьте выделенные поля.</p>}
                </div>
              </div>
              <div className="fields request-context">
                <Field label="Подразделение" id="request-department" hint="Заполняется автоматически"
                  value={card?.department ?? user.department} readOnly />
                <Field label="Контактное лицо" id="request-contact" hint="Из профиля автора"
                  value={card?.author_name ?? user.name} readOnly />
                <Field label="Год планирования" {...bind('year')} type="number" min="2000" max="2100" step="1" required />
              </div>
              <Field label={titleLabels[category]} {...bind('title')} maxLength={120} required />
            </div>
            <motion.div key={category} className="category-fields"
              initial={{ opacity: .5, y: 5 }} animate={{ opacity: 1, y: 0 }}>
              {category === 'vm' ? <VmFields bind={bind} /> : (
                <PurchaseFields category={category} bind={bind} exception={fields.procurement_type === 'exception'}
                  procurementLocked={procurementLocked} />
              )}
            </motion.div>
            <div className="section final-section">
              <Field label="Обоснование" as="textarea" {...bind('justification')} rows={3} maxLength={1000} required />
              <div className="form-footer">
                <motion.button className="primary" type="submit" value="submit" disabled={saving || unchangedRevision}
                  aria-describedby={unchangedRevision ? 'resubmission-hint' : undefined} whileTap={{ scale: .98 }}>
                  {isRevision ? 'Подать повторно' : 'Подать заявку'} <ArrowRight size={17} aria-hidden="true" />
                </motion.button>
                {!card && <button className="secondary" type="submit" value="draft" disabled={saving}>Сохранить черновик</button>}
              </div>
              {isRevision && <div aria-live="polite">
                {unchangedRevision && <p id="resubmission-hint" className="form-message subtle">
                  Измените хотя бы одно поле заявки перед повторной подачей.
                </p>}
              </div>}
              {saving && <p className="form-message" role="status">Сохраняем…</p>}
              {error && <p className="form-message error" role="alert">{error.message}</p>}
              {error?.payload?.stale && <button type="button" onClick={onReload}>Обновить карточку</button>}
            </div>
          </form>
          <EstimatePanel category={category} fields={fields} />
        </div>
      </div>
    </div>
  );
}
