import { useState } from 'react';

import EstimatePanel from './EstimatePanel.jsx';
import Intro from './Intro.jsx';
import { numericValue, postJson } from './api.js';
import { categories } from './labels.js';

const numericFields = ['year', 'vcpu', 'ram_gb', 'hdd_gb', 'quantity', 'quarter'];
const examples = {
  vm: {
    year: '2027', title: 'ВМ для тестового стенда', vcpu: '4', ram_gb: '16', hdd_gb: '100',
    starts_on: '2027-02-01', ends_on: '2027-06-30',
    justification: 'Развернуть тестовое окружение для команды разработки.',
  },
  equipment: {
    year: '2027', title: 'Дополнительный монитор', quantity: '2', quarter: '2',
    recipients: '', justification: 'Оснастить два рабочих места для тестирования интерфейсов.',
  },
  software: {
    year: '2027', title: 'Лицензии редактора диаграмм', quantity: '3', quarter: '1',
    software_action: 'renew', recipients: '', justification: 'Продлить доступ для аналитиков проекта.',
  },
};
const initialFields = { ...examples.vm, quantity: '', quarter: '1', recipients: '', software_action: 'purchase' };

function VmFields({ bind }) {
  return (
    <fieldset className="section">
      <legend>Ресурсы и сроки</legend>
      <div className="fields three">
        <label>vCPU, шт.<input {...bind('vcpu')} type="number" min="0" max="1000000" step="1" required /></label>
        <label>RAM, ГБ<input {...bind('ram_gb')} type="number" min="0" max="1000000" step="1" required /></label>
        <label>HDD, ГБ<input {...bind('hdd_gb')} type="number" min="0" max="1000000" step="1" required /></label>
      </div>
      <div className="fields two">
        <label>Начало проекта<input {...bind('starts_on')} type="date" required /></label>
        <label>Окончание проекта<input {...bind('ends_on')} type="date" required /></label>
      </div>
    </fieldset>
  );
}

function PurchaseFields({ category, bind }) {
  return (
    <fieldset className="section">
      <legend>Параметры закупки</legend>
      <div className="fields two">
        <label>
          Количество, шт.
          <input {...bind('quantity')} type="number" min="1" max="100000" step="1" required />
        </label>
        <label>
          Квартал
          <select {...bind('quarter')} required>
            <option value="1">I квартал</option>
            <option value="2">II квартал</option>
            <option value="3">III квартал</option>
            <option value="4">IV квартал</option>
          </select>
        </label>
      </div>
      {category === 'software' && (
        <label>
          Вид запроса
          <select {...bind('software_action')}>
            <option value="purchase">Закупка</option>
            <option value="renew">Продление</option>
          </select>
        </label>
      )}
      <label>
        Получатели <small>При необходимости</small>
        <textarea {...bind('recipients')} rows={2} maxLength={1000} />
      </label>
    </fieldset>
  );
}

export default function RequestForm({ user, card, onSaved, onReload }) {
  const [category, setCategory] = useState(card?.category ?? 'vm');
  const [fields, setFields] = useState(() => {
    const last = card?.revisions[0];
    if (!last) return initialFields;
    const details = Object.fromEntries(Object.entries(last.category_data).map(([key, value]) => [key, String(value)]));
    return { ...initialFields, ...details, title: last.title, justification: last.justification, year: String(last.planning_year) };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  function bind(name) {
    return {
      name,
      value: fields[name],
      onChange: (event) => {
        const value = event.currentTarget.value;
        setFields((current) => ({ ...current, [name]: value }));
      },
    };
  }

  function changeCategory(value) {
    setCategory(value);
    setError(null);
  }

  function loadExample() {
    setFields((current) => ({ ...current, ...examples[category] }));
    setError(null);
  }

  async function saveRequest(event) {
    event.preventDefault();
    if (saving) return;

    const data = { category, ...Object.fromEntries(new FormData(event.currentTarget)) };
    for (const key of numericFields) {
      if (Object.hasOwn(data, key)) data[key] = numericValue(data[key]);
    }
    setSaving(true);
    setError(null);
    try {
      let result;
      if (card) {
        result = await postJson(`/api/requests/${card.id}/actions`, {
          action: card.status === 'revision' ? 'resubmit' : 'submit',
          expected_version: card.row_version,
          fields: data,
        });
      } else {
        const path = event.nativeEvent.submitter?.value === 'draft' ? '/api/drafts' : '/api/requests';
        result = await postJson(path, data);
      }
      onSaved(result);
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Intro title={card ? `Редактирование заявки №${card.id}` : 'Новая заявка'}
        description={card ? 'Проверьте параметры перед отправкой на согласование.' : 'Укажите потребность подразделения и отправьте заявку на согласование.'}>
        {card ? <a className="intro-link" href={`#requests/${card.id}`}>Вернуться в карточку</a> : (
          <button className="secondary" type="button" onClick={loadExample} disabled={saving}>Загрузить пример</button>
        )}
      </Intro>
      <div className="shell">
        {card ? <p className="form-category">{categories.find(([key]) => key === category)?.[1]}</p> : (
          <div className="category" role="group" aria-label="Категория заявки">
          {categories.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={category === value}
              onClick={() => changeCategory(value)}
              disabled={saving}
            >
              {label}
            </button>
          ))}
          </div>
        )}
        <div className="workspace">
          <form id="request-form" onSubmit={saveRequest}>
            <div className="section">
              <h2>Потребность</h2>
              <div className="fields two">
                <label>Подразделение<input value={card?.department ?? user.department} readOnly /></label>
                <label>
                  Год планирования
                  <input {...bind('year')} type="number" min="2000" max="2100" step="1" required />
                </label>
              </div>
              <label>Что нужно<input {...bind('title')} maxLength={120} required /></label>
            </div>
            {category === 'vm' ? <VmFields bind={bind} /> : <PurchaseFields category={category} bind={bind} />}
            <div className="section final-section">
              <label>
                Обоснование
                <textarea {...bind('justification')} rows={3} maxLength={1000} required />
              </label>
              <div className="form-footer">
                <button className="primary" type="submit" value="submit" disabled={saving}>
                  {card?.status === 'revision' ? 'Подать повторно' : 'Подать заявку'}
                </button>
                {!card && <button className="secondary" type="submit" value="draft" disabled={saving}>Сохранить черновик</button>}
              </div>
              {saving && <p className="form-message" role="status">Сохраняем…</p>}
              {error && <p className="form-message error" role="alert">{error.message}</p>}
              {error?.payload?.stale && <button type="button" onClick={onReload}>Обновить карточку</button>}
            </div>
          </form>
          <EstimatePanel category={category} fields={fields} />
        </div>
      </div>
    </>
  );
}
