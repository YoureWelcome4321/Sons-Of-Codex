import { useState } from 'react';

import RequestForm from './RequestForm.jsx';
import { numericValue, postJson } from './api.js';
import { actionLabels, categoryLabels, eventLabels, price, resources, roleLabels, statusLabels } from './labels.js';
import useApi from './useApi.js';

const listLabels = { mine: 'Мои заявки', assigned: 'На мне', history: 'Участвовал' };
const emptyLabels = {
  mine: 'У вас пока нет заявок.',
  assigned: 'Сейчас нет заявок, которые ждут вашего действия.',
  history: 'Здесь появятся заявки, которые уже прошли ваш этап.',
};
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const commentActions = ['return', 'reject', 'cancel'];

function dateLabel(value) {
  return value.split('-').reverse().join('.');
}

function Status({ value }) {
  return <span className={`status-tag status-${value}`}>{statusLabels[value]}</span>;
}

function LoadState({ state }) {
  if (state.loading) return <p role="status">Загрузка…</p>;
  return <div className="panel load-error">
    <p className="error" role="alert">{state.error.message}</p>
    <button className="secondary" onClick={state.reload}>Повторить</button>
  </div>;
}

export function RequestList({ view }) {
  const state = useApi(`/api/requests?view=${view}`);
  const requests = state.data?.requests;
  return (
    <section className="shell work-page" aria-labelledby="page-title">
      <div className="page-heading">
        <h1 id="page-title" tabIndex={-1}>{listLabels[view]}</h1>
        {view === 'mine' && <a className="primary button-link" href="#new">Создать заявку</a>}
      </div>
      {!state.data ? <LoadState state={state} /> : requests.length === 0 ? (
        <p className="panel subtle">{emptyLabels[view]}</p>
      ) : (
        <div className="table-wrap panel">
          <table className="data-table">
            <thead><tr><th scope="col">Заявка</th><th scope="col">Статус</th><th scope="col">Ответственный</th><th scope="col">Оценка</th></tr></thead>
            <tbody>{requests.map((request) => (
              <tr key={request.id}>
                <th scope="row">
                  <a href={`#requests/${request.id}`}>№{request.id} · {request.title}</a>
                  <span className="table-note">{categoryLabels[request.category]} · {request.department}</span>
                </th>
                <td data-label="Статус"><Status value={request.status} /></td>
                <td data-label="Ответственный">{request.responsible_name ?? '—'}</td>
                <td data-label="Оценка">{price(request.estimate_kopecks, request.tariff_period)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const quantities = (category) => category === 'vm' ? resources : [['quantity', 'Количество, шт.']];

function Details({ items }) {
  return <dl className="detail-list">{items.map(([label, value]) => (
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  ))}</dl>;
}

function Revision({ category, data }) {
  const details = data.category_data;
  const items = quantities(category).map(([key, label]) => [label, details[key]]);
  if (category === 'vm') {
    items.push(['Период проекта', `${dateLabel(details.starts_on)} – ${dateLabel(details.ends_on)}`]);
  } else {
    items.push(['Квартал', details.quarter]);
    if (category === 'software') items.push(['Вид запроса', details.software_action === 'renew' ? 'Продление' : 'Закупка']);
    if (details.recipients) items.push(['Получатели', details.recipients]);
  }
  return <Details items={[
    ['Год планирования', data.planning_year], ...items,
    ['Обоснование', data.justification], ['Оценка', price(data.estimate_kopecks, data.tariff_period)],
  ]} />;
}

function Fulfillment({ category, fact }) {
  return (
    <section className="panel info-panel">
      <h2>Факт исполнения</h2>
      <Details items={[
        ['Исполнитель', fact.actor_name], ['Дата', dateLabel(fact.delivered_on)],
        ...quantities(category).map(([key, label]) => [label, fact.category_data[key]]),
        ...(fact.itsm_reference ? [['Номер задачи ITSM', fact.itsm_reference]] : []),
      ]} />
    </section>
  );
}

function Availability({ lines }) {
  const shortage = lines.some((line) => line.shortage > 0);
  return (
    <section className={`panel info-panel${shortage ? ' capacity-shortage' : ''}`}>
      <h2>Текущий остаток пула</h2>
      <ul className="availability-list">
        {lines.map((line) => <li key={line.resource}>
          {line.label} · запрошено {line.quantity}, свободно {line.available}
          {line.shortage > 0 && <strong> · не хватает {line.shortage}</strong>}
        </li>)}
      </ul>
      {shortage && <p>Пока сохраняется дефицит, согласование и утверждение заблокированы.</p>}
    </section>
  );
}

function History({ card }) {
  return (
    <section className="panel info-panel">
      <h2>История заявки</h2>
      <ol className="timeline">
        {card.events.map((event) => <li key={event.id}>
          <strong>{eventLabels[event.action]}</strong><Status value={event.to_status} />
          <p className="subtle">{dateTime.format(new Date(event.created_at.replace(' ', 'T') + 'Z'))} · {event.actor_name}
            {event.actor_role && ` · ${roleLabels[event.actor_role]}`} · версия {event.revision}</p>
          {event.comment && <p>{event.comment}</p>}
        </li>)}
      </ol>
      {card.revisions.length > 1 && <div className="revision-history">
        <h3>Предыдущие версии</h3>
        {card.revisions.slice(1).map((revision) => <details key={revision.revision}>
          <summary>Версия {revision.revision} · {revision.title}</summary>
          <Revision category={card.category} data={revision} />
        </details>)}
      </div>}
    </section>
  );
}

function ActionForm({ action, card, busy, onCancel, onConfirm }) {
  const details = card.revisions[0].category_data;
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (action === 'fulfill') {
      for (const [key] of quantities(card.category)) data[key] = numericValue(data[key]);
      onConfirm(action, { fulfillment: data });
    } else {
      onConfirm(action, { comment: data.comment });
    }
  }

  return (
    <form className="action-form" onSubmit={submit}>
      {action === 'fulfill' ? <>
        <p className="subtle">Укажите фактически выданный объём и дату.</p>
        {quantities(card.category).map(([key, label]) => <label key={key}>
          {label}<input type="number" name={key} defaultValue={details[key]} min="0" step="1" required />
        </label>)}
        <label>Дата исполнения<input name="delivered_on" type="date" defaultValue={new Intl.DateTimeFormat('sv-SE').format(new Date())} required /></label>
        <label>Номер задачи ITSM <small>При наличии</small><input name="itsm_reference" maxLength={100} /></label>
      </> : <label>Причина<textarea name="comment" rows={3} maxLength={1000} autoFocus required /></label>}
      <div className="form-footer">
        <button className="primary" disabled={busy}>{actionLabels[action]}</button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Назад</button>
      </div>
    </form>
  );
}

function Actions({ card, onSaved, onReload }) {
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function send(action, extra = {}) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await postJson(`/api/requests/${card.id}/actions`, {
        action, expected_version: card.row_version, ...extra,
      });
      onSaved(updated);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  if (!card.actions.length) return null;
  return (
    <section className="panel info-panel actions-panel">
      <h2>Действия по заявке</h2>
      {selected ? <ActionForm key={selected} action={selected} card={card} busy={busy} onConfirm={send}
        onCancel={() => { setSelected(null); setError(null); }} /> : (
        <div className="action-buttons">
          {card.actions.map((action) => {
            if (action === 'submit' || action === 'resubmit') {
              return <a key={action} className="primary button-link" href={`#requests/${card.id}/edit`}>{actionLabels[action]}</a>;
            }
            const requiresInput = commentActions.includes(action) || action === 'fulfill';
            return <button key={action} className={commentActions.includes(action) ? 'secondary' : 'primary'} disabled={busy}
              onClick={() => {
                if (requiresInput) { setSelected(action); setError(null); } else { send(action); }
              }}>{actionLabels[action]}</button>;
          })}
        </div>
      )}
      {error && <p className="error" role="alert">{error.message}</p>}
      {error?.status === 409 && <button className="secondary" onClick={onReload}>Обновить карточку</button>}
    </section>
  );
}

export function RequestRoute({ id, user, editing }) {
  const state = useApi(`/api/requests/${id}`);
  const card = state.data;
  const allowEdit = card?.actions.some((action) => action === 'submit' || action === 'resubmit');
  const hasActionsOrAvailability = Boolean(card?.actions.length || card?.availability.length);

  function done(updated) {
    state.receive(updated);
    if (editing) window.location.hash = `#requests/${card.id}`;
  }

  if (editing && allowEdit) {
    return <RequestForm key={card.row_version} user={user} card={card} onSaved={done} onReload={state.reload} />;
  }
  return (
    <section className="shell work-page" aria-labelledby="page-title">
      <div className="page-heading">
        <h1 id="page-title" tabIndex={-1}>Заявка №{id}</h1>
        {card && <Status value={card.status} />}
      </div>
      {!card ? <LoadState state={state} /> : <>
        {editing && <p className="panel subtle" role="status">Редактирование недоступно в текущем статусе.</p>}
        <div className={`request-columns${hasActionsOrAvailability ? ' action-first' : ''}`}>
          <div className="panel-stack">
            <section className="panel info-panel">
              <h2>{card.title}</h2>
              <p className="subtle">{categoryLabels[card.category]} · {card.department}</p>
              <Details items={[
                ['Автор', card.author_name], ['Ответственный', card.responsible_name ?? '—'], ['Версия', card.revisions[0].revision],
              ]} />
              <Revision category={card.category} data={card.revisions[0]} />
            </section>
            {card.fulfillment && <Fulfillment category={card.category} fact={card.fulfillment} />}
            {hasActionsOrAvailability && <History card={card} />}
          </div>
          <aside className="panel-stack" aria-label={hasActionsOrAvailability ? 'Управление заявкой' : 'История'}>
            {hasActionsOrAvailability ? <>
              <Actions key={card.row_version} card={card} onSaved={done} onReload={state.reload} />
              {card.availability.length > 0 && <Availability lines={card.availability} />}
            </> : <History card={card} />}
          </aside>
        </div>
      </>}
    </section>
  );
}
