import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Plus, RefreshCw, UserRound } from 'lucide-react';

import Intro from './Intro.jsx';
import { Field, validateFields } from './FormFields.jsx';
import RequestForm from './RequestForm.jsx';
import RevisionComment from './RevisionComment.jsx';
import { numericValue, postJson } from './api.js';
import { actionLabels, categoryIcons, categoryLabels, eventLabels, price, resources, roleLabels, statusLabels } from './labels.js';
import useApi from './useApi.js';
import { workspaces } from './workspaces.js';

const listLabels = { mine: 'Мои заявки', assigned: 'На мне', history: 'Участвовал' };
const listDescriptions = {
  mine: 'Отслеживайте согласование и исполнение своих заявок на ИТ-ресурсы.',
  assigned: 'Заявки, которые ждут вашего решения или исполнения.',
  history: 'Заявки, по которым вы уже выполнили свой этап.',
};
const emptyLabels = {
  mine: 'У вас пока нет заявок.',
  assigned: 'Сейчас нет заявок, которые ждут вашего действия.',
  history: 'Здесь появятся заявки, которые уже прошли ваш этап.',
};
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const commentActions = ['return', 'reject', 'cancel'];
const stages = ['Подача', 'Согласование', 'Утверждение', 'Исполнение', 'Закрытие'];
const stageByStatus = { draft: 0, review: 1, revision: 0, approval: 2, approved: 3, in_progress: 3, fulfilled: 4, closed: 5 };
const exceptionStages = ['Подача', 'Решение по исключению', 'Исполнение', 'Закрытие'];
const exceptionStageByStatus = { draft: 0, revision: 0, approval: 1, approved: 2, in_progress: 2, fulfilled: 3, closed: 4 };
const moscowDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });

function dateLabel(value) {
  return value.split('-').reverse().join('.');
}

function Status({ value, exception }) {
  const label = exception && value === 'approval' ? 'На рассмотрении исключения' : statusLabels[value];
  return <span className={`status-tag status-${value}`}>{label}</span>;
}

function LoadState({ state }) {
  if (state.loading) return <p role="status">Загрузка…</p>;
  return <div className="panel load-error">
    <p className="error" role="alert">{state.error.message}</p>
    <button className="secondary" onClick={state.reload}>Повторить</button>
  </div>;
}

export function RequestList({ view, user, role }) {
  const state = useApi(`/api/requests?view=${view}`);
  const requests = state.data?.requests;
  const workspace = workspaces[role];
  const queue = view === 'assigned';
  const latest = queue ? requests?.[0] : null;
  return (
    <div className="shell work-page">
      <Intro title={(queue && workspace.title) || listLabels[view]}
        description={(queue && workspace.description) || listDescriptions[view]}
        variant="queue" role={role} context={role === 'author' ? user.department : roleLabels[role]}>
        {view === 'mine' && (
          <a className="primary button-link" href="#new"><Plus size={19} aria-hidden="true" /> Создать заявку</a>
        )}
        {latest && workspace.openLabel && (
          <a className="primary button-link" href={`#requests/${latest.id}`}>
            {workspace.openLabel} №{latest.id} <ArrowRight size={17} aria-hidden="true" />
          </a>
        )}
      </Intro>
      <section className="queue-list" aria-labelledby="queue-title">
        <div className="list-heading">
          <h2 id="queue-title">Список заявок {requests && <span className="list-count">{requests.length}</span>}</h2>
          <button type="button" className="secondary refresh-button" onClick={state.reload} disabled={state.loading}>
            <RefreshCw size={16} aria-hidden="true" /> Обновить
          </button>
        </div>
        {!requests ? <LoadState state={state} /> : requests.length === 0 ? (
          <div className="panel empty-state">
            <img className="empty-art" src={workspace.art} alt="" width={92} height={92} />
            <p>{(queue && workspace.empty) || emptyLabels[view]}</p>
          </div>
        ) : (
          <div className="table-wrap panel">
            <table className="data-table">
              <thead><tr><th scope="col">Заявка</th><th scope="col">Статус</th><th scope="col">Ответственный</th><th scope="col">Оценка</th></tr></thead>
              <tbody>{requests.map((request, index) => {
                const Icon = categoryIcons[request.category];
                return (
                  <motion.tr key={request.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                    transition={{ duration: .3, delay: Math.min(index, 6) * .035 }}>
                    <th scope="row">
                      <a className="request-link" href={`#requests/${request.id}`}>
                        <span className="request-icon"><Icon size={20} aria-hidden="true" /></span>
                        <span>
                          <span className="table-note request-number">№{request.id} · {categoryLabels[request.category]}</span>
                          <span className="request-name">{request.title} <ArrowUpRight size={14} aria-hidden="true" /></span>
                          <span className="table-note">{request.department}</span>
                          {request.is_exception ? <span className="table-note exception-note">Закупка как исключение</span> : null}
                        </span>
                      </a>
                    </th>
                    <td data-label="Статус"><Status value={request.status} exception={request.is_exception} /></td>
                    <td data-label="Ответственный">{request.responsible_name ?? '—'}</td>
                    <td data-label="Оценка">{price(request.estimate_kopecks, request.tariff_period)}</td>
                  </motion.tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function RequestProgress({ status, exception }) {
  const labels = exception ? exceptionStages : stages;
  const activeStage = (exception ? exceptionStageByStatus : stageByStatus)[status];
  if (activeStage === undefined) return null;
  const lastStep = labels.length - 1;
  return (
    <div className="panel request-progress" style={{ '--stage-count': labels.length, '--stage-inset': 1 / (2 * labels.length) }}>
      <div className="progress-track" aria-hidden="true">
        <motion.span initial={false} animate={{ scaleX: Math.min(activeStage, lastStep) / lastStep }} />
      </div>
      <ol aria-label="Этапы заявки">
        {labels.map((label, index) => (
          <li key={label} aria-current={index === activeStage ? 'step' : undefined}
            className={index < activeStage ? 'stage-completed' : undefined}>
            <span className="stage-dot" aria-hidden="true">{index < activeStage ? <Check size={14} /> : <i />}</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
    </div>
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
    if (details.procurement_type === 'exception') items.push(['Обоснование исключения', details.exception_reason]);
  }
  return <Details items={[
    ['Год планирования', data.planning_year], ...items,
    ['Обоснование', data.justification], ['Оценка', price(data.estimate_kopecks, data.tariff_period)],
  ]} />;
}

function FulfillmentDetails({ category, fact }) {
  return <Details items={[
    ['Исполнитель', fact.actor_name], ['Дата выдачи', dateLabel(fact.delivered_on)],
    ...quantities(category).map(([key, label]) => [label, fact.category_data[key]]),
    ...(fact.itsm_reference ? [['Номер задачи ITSM', fact.itsm_reference]] : []),
  ]} />;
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
        {card.events.map((event) => <motion.li key={event.id} initial={{ opacity: 0, x: -5 }} animate={{ opacity: 1, x: 0 }}>
          <strong>{eventLabels[event.action]}</strong><Status value={event.to_status} exception={card.is_exception} />
          <p className="subtle">{dateTime.format(new Date(event.created_at.replace(' ', 'T') + 'Z'))} · {event.actor_name}
            {event.actor_role && ` · ${roleLabels[event.actor_role]}`} · версия {event.revision}</p>
          {event.comment && <p>{event.comment}</p>}
        </motion.li>)}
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

function ActionForm({ action, card, busy, error, onClearError, onCancel, onConfirm }) {
  const details = card.revisions[0].category_data;
  const formRef = useRef(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const fieldWithServerError = error?.payload?.field;
  const actualFields = quantities(card.category);
  const today = moscowDate.format(new Date());

  useEffect(() => {
    if (fieldWithServerError) formRef.current?.elements.namedItem(fieldWithServerError)?.focus();
  }, [fieldWithServerError]);

  function bind(name) {
    return {
      name, id: `action-${name}`,
      error: fieldErrors[name] ?? (fieldWithServerError === name ? error.message : undefined),
    };
  }

  function clearField(event) {
    const { name } = event.target;
    if (fieldErrors[name]) {
      setFieldErrors((current) => ({ ...current, [name]: undefined }));
    }
    if (fieldWithServerError === name) onClearError();
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const errors = validateFields(form);
    if (action === 'fulfill') {
      if (data.delivered_on > today) errors.delivered_on = 'Дата исполнения не может быть позже сегодняшней.';
      for (const [key] of actualFields) {
        data[key] = numericValue(data[key]);
        if (!errors[key] && data[key] !== details[key]) errors[key] = 'Укажите утверждённый объём.';
      }
    }
    setFieldErrors(errors);
    const [firstError] = Object.keys(errors);
    if (firstError) {
      form.elements.namedItem(firstError).focus();
      return;
    }
    onConfirm(action, action === 'fulfill' ? { fulfillment: data } : { comment: data.comment });
  }

  return (
    <motion.form ref={formRef} className="action-form" onSubmit={submit} onChange={clearField} noValidate
      initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}>
      <p className="required-guide"><span className="required-mark" aria-hidden="true">* </span>Поля со звёздочкой обязательны.</p>
      {action === 'fulfill' ? <>
        <p className="subtle">Укажите фактически выданный объём и дату.</p>
        {actualFields.map(([key, label]) => <Field key={key} label={label} {...bind(key)} type="number"
          defaultValue={details[key]} min={card.category === 'vm' ? 0 : 1}
          max={card.category === 'vm' ? 1000000 : 100000} step="1" required />)}
        <Field label="Дата исполнения" type="date" {...bind('delivered_on')} defaultValue={today} max={today} required />
        <Field label="Номер задачи ITSM" hint="Необязательно" {...bind('itsm_reference')} maxLength={100} />
      </> : <Field label="Причина" as="textarea" {...bind('comment')} rows={3} maxLength={1000} autoFocus required />}
      <div className="form-footer">
        <button className="primary" disabled={busy}>{actionLabels[action]}</button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Назад</button>
      </div>
    </motion.form>
  );
}

function Actions({ card, onSaved, onReload, heading, children }) {
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fieldError = selected && error?.payload?.field ? error : null;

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
      <h2>{heading ?? 'Действия по заявке'}</h2>
      {children}
      {selected ? <ActionForm key={selected} action={selected} card={card} busy={busy} onConfirm={send}
        error={fieldError} onClearError={() => setError(null)}
        onCancel={() => { setSelected(null); setError(null); }} /> : (
        <div className="action-buttons">
          {card.actions.map((action) => {
            if (action === 'submit' || action === 'resubmit') {
              return <a key={action} className="primary button-link" href={`#requests/${card.id}/edit`}>
                {action === 'resubmit' ? 'Редактировать заявку' : actionLabels[action]}
              </a>;
            }
            const requiresInput = commentActions.includes(action) || action === 'fulfill';
            return <button key={action} className={commentActions.includes(action) ? 'secondary' : 'primary'} disabled={busy}
              onClick={() => {
                if (requiresInput) { setSelected(action); setError(null); } else { send(action); }
              }}>{actionLabels[action]}</button>;
          })}
        </div>
      )}
      {error && !fieldError && <p className="error" role="alert">{error.message}</p>}
      {error?.status === 409 && <button className="secondary" onClick={onReload}>Обновить карточку</button>}
    </section>
  );
}

export function RequestRoute({ id, user, role, editing }) {
  const state = useApi(`/api/requests/${id}`);
  const card = state.data;
  const allowEdit = card?.actions.some((action) => action === 'submit' || action === 'resubmit');
  const canClose = card?.actions.includes('close');
  const revisionComment = card?.status === 'revision'
    ? card.events.find((event) => event.action === 'return' && event.revision === card.revisions[0].revision && event.comment)
    : null;
  const hasSidebar = Boolean(card?.actions.length || card?.availability.length || revisionComment);
  const backHref = user.roles.includes('author') ? '#mine' : '#assigned';
  const workspace = workspaces[role];

  function done(updated) {
    state.receive(updated);
    if (editing) window.location.hash = `#requests/${card.id}`;
  }

  if (editing && allowEdit) {
    return <RequestForm key={card.row_version} user={user} card={card} revisionComment={revisionComment}
      onSaved={done} onReload={state.reload} />;
  }
  return (
    <section className="shell work-page" aria-labelledby="page-title">
      <a className="text-button request-back" href={backHref}><ArrowLeft size={17} aria-hidden="true" /> К списку заявок</a>
      <div className="panel request-heading">
        <div className="request-heading-copy">
          {card && <p className="request-kicker">Заявка №{id} <span>·</span> {categoryLabels[card.category]}
            {card.is_exception ? <> <span>·</span> Закупка как исключение</> : null}
          </p>}
          <h1 id="page-title" tabIndex={-1}>{card?.title ?? `Заявка №${id}`}</h1>
          {card && <p className="subtle">{card.department}</p>}
        </div>
        {card && (
          <div className="request-heading-aside">
            <img className="request-heading-art" src={workspace.art} alt="" width={124} height={124} />
            <div className="request-heading-meta">
              <div role="status">
                <motion.div key={card.status} initial={{ opacity: .4, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                  <Status value={card.status} exception={card.is_exception} />
                </motion.div>
              </div>
              {card.responsible_name && <div className="responsible">
                <span className="session-avatar"><UserRound size={16} aria-hidden="true" /></span>
                <span><small>Ответственный</small><strong>{card.responsible_name}</strong></span>
              </div>}
            </div>
          </div>
        )}
      </div>
      {!card ? <LoadState state={state} /> : <>
        <RequestProgress status={card.status} exception={card.is_exception} />
        {editing && <p className="panel subtle" role="status">Редактирование недоступно в текущем статусе.</p>}
        <div className={`request-columns${hasSidebar ? ' action-first' : ''}`}>
          <div className="panel-stack">
            <section className="panel info-panel">
              <h2>Параметры заявки</h2>
              <Details items={[
                ['Автор', card.author_name], ['Версия', card.revisions[0].revision],
              ]} />
              <Revision category={card.category} data={card.revisions[0]} />
            </section>
            {card.fulfillment && !canClose && <section className="panel info-panel">
              <h2>Факт исполнения</h2>
              <FulfillmentDetails category={card.category} fact={card.fulfillment} />
            </section>}
            {hasSidebar && <History card={card} />}
          </div>
          <aside className="panel-stack" aria-label={hasSidebar ? 'Управление заявкой' : 'История'}>
            {hasSidebar ? <>
              <Actions key={card.row_version} card={card} onSaved={done} onReload={state.reload}
                heading={canClose ? 'Факт исполнения'
                  : role === 'approver' && card.is_exception && card.status === 'approval'
                    ? 'Решение по исключению' : workspace.actionTitle}>
                {canClose && card.fulfillment && <FulfillmentDetails category={card.category} fact={card.fulfillment} />}
              </Actions>
              {revisionComment && <RevisionComment event={revisionComment} />}
              {card.availability.length > 0 && <Availability lines={card.availability} />}
            </> : <History card={card} />}
          </aside>
        </div>
      </>}
    </section>
  );
}
