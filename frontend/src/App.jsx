import { useEffect, useState, useSyncExternalStore } from 'react';

import EstimatePanel from './EstimatePanel.jsx';
import { numericValue, postJson } from './api.js';
import briefCubes from './assets/brief-cubes.webp';

const roles = [
  {
    id: 'requester',
    title: 'Руководитель подразделения',
    description: 'Создаёт заявки от подразделения и принимает результат.',
  },
  {
    id: 'resource-owner',
    title: 'Владелец ресурса',
    description: 'Проверяет доступность ресурсов и согласует заявки.',
    queueTitle: 'Заявки на согласование',
  },
  {
    id: 'approver',
    title: 'Утверждающий',
    description: 'Принимает окончательное решение по согласованным заявкам.',
    queueTitle: 'Заявки на утверждение',
  },
  {
    id: 'executor',
    title: 'Исполнитель ИТ',
    description: 'Берёт утверждённые заявки в работу и фиксирует результат.',
    queueTitle: 'Заявки на исполнение',
  },
];

const categories = [
  ['vm', 'Виртуальные ресурсы'],
  ['equipment', 'Оборудование'],
  ['software', 'ПО'],
];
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

function Intro({ title, description, children }) {
  return (
    <section className="intro" aria-labelledby="page-title">
      <div className="shell intro-inner">
        <img className="intro-art" src={briefCubes} alt="" width={679} height={720} />
        <div className="intro-copy">
          <h1 id="page-title" tabIndex={-1}>{title}</h1>
          <p>{description}</p>
          {children}
        </div>
      </div>
    </section>
  );
}

function RolePicker() {
  return (
    <>
      <Intro title="Выберите роль" description="Личный кабинет для планирования ИТ-потребностей." />
      <nav className="shell role-grid" aria-label="Демонстрационные роли">
        {roles.map(({ id, title, description }) => (
          <a className="role-card" key={id} href={'#' + id}>
            <span className="role-name">{title}</span>
            <span className="role-description">{description}</span>
          </a>
        ))}
      </nav>
    </>
  );
}

function RolePreview({ role }) {
  return (
    <>
      <Intro title={role.title} description={role.description} />
      <div className="shell">
        <section className="role-preview" aria-labelledby="queue-title">
          <h2 id="queue-title">{role.queueTitle}</h2>
          <p>Очередь появится на втором чекпоинте.</p>
        </section>
      </div>
    </>
  );
}

function RequestForm() {
  const [category, setCategory] = useState('vm');
  const [fields, setFields] = useState(initialFields);
  const [save, setSave] = useState(null);
  const saving = save?.status === 'saving';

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
    setSave(null);
  }

  function loadExample() {
    setFields((current) => ({ ...current, ...examples[category] }));
    setSave(null);
  }

  async function saveDraft(event) {
    event.preventDefault();
    if (saving) return;

    const data = { category, ...Object.fromEntries(new FormData(event.currentTarget)) };
    for (const key of numericFields) {
      if (Object.hasOwn(data, key)) data[key] = numericValue(data[key]);
    }
    setSave({ status: 'saving', message: 'Сохраняем…' });
    try {
      const draft = await postJson('/api/drafts', data);
      setSave({ status: 'saved', message: 'Черновик №' + draft.id + ' сохранён.' });
    } catch (error) {
      setSave({ status: 'error', message: error.message });
    }
  }

  return (
    <>
      <Intro title="Новая заявка" description="Укажите потребность подразделения и сохраните черновик.">
        <button className="secondary" type="button" onClick={loadExample} disabled={saving}>
          Загрузить пример
        </button>
      </Intro>
      <div className="shell">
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
        <div className="workspace">
          <form id="request-form" onSubmit={saveDraft}>
            <div className="section">
              <h2>Потребность</h2>
              <div className="fields two">
                <label>Подразделение<input value="Дирекция разработки" readOnly /></label>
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
                <button className="primary" type="submit" disabled={saving}>Сохранить черновик</button>
                <p className={save?.status === 'error' ? 'form-message error' : 'form-message'} role="status">
                  {save?.message}
                </p>
              </div>
            </div>
          </form>
          <EstimatePanel category={category} fields={fields} />
        </div>
      </div>
    </>
  );
}

function subscribeToHash(onChange) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function getHash() {
  return window.location.hash;
}

export default function App() {
  const hash = useSyncExternalStore(subscribeToHash, getHash);
  const role = roles.find(({ id }) => '#' + id === hash);

  useEffect(() => {
    if (hash) document.getElementById('page-title')?.focus();
  }, [hash]);

  let screen = <RolePicker />;
  if (role) {
    screen = role.id === 'requester' ? <RequestForm /> : <RolePreview role={role} />;
  }

  return (
    <>
      <header className="masthead">
        <div className="shell masthead-inner">
          <span className="brand"><span className="brand-mark" aria-hidden="true" />ИТ-заявки</span>
          {role ? <a className="role-switch" href="#roles">Сменить роль</a> : <span className="demo-meta">Демо первого дня</span>}
        </div>
      </header>
      <main>{screen}</main>
    </>
  );
}
