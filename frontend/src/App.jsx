import { useEffect, useState, useSyncExternalStore } from 'react';

import Intro from './Intro.jsx';
import RequestForm from './RequestForm.jsx';
import { RequestList, RequestRoute } from './Requests.jsx';
import { fetchJson, postJson } from './api.js';
import { roleLabels } from './labels.js';
import useApi from './useApi.js';

const roleDescriptions = {
  owner: 'Согласование и возврат на доработку',
  approver: 'Утверждение заявок и резервирование ВМ',
  executor: 'Исполнение заявок и фиксация выдачи',
};

function Login({ onLogin }) {
  const accounts = useApi('/api/demo-accounts');
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function signIn(event) {
    event.preventDefault();
    if (busy) return;
    const password = new FormData(event.currentTarget).get('password');
    setBusy(true);
    setError('');
    try {
      const { user } = await postJson('/api/session', { user_id: selected.id, password });
      onLogin(user);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Intro title="Вход в ИТ-заявки" description="Выберите тестового пользователя." />
      {selected ? (
        <div className="shell work-page">
          <form className="panel login-panel" onSubmit={signIn}>
            <h2>{roleLabels[selected.roles[0]]}</h2>
            <p>{selected.name} · {selected.department}</p>
            <label>Пароль<input name="password" type="password" autoComplete="current-password" autoFocus required maxLength={128} /></label>
            <p className="subtle">Пароль для демо — <code>demo2027</code></p>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="form-footer">
              <button className="primary" disabled={busy}>Войти</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setSelected(null); setError(''); }}>
                Выбрать другого пользователя
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="shell">
          {accounts.loading && <p className="work-page" role="status">Загружаем тестовых пользователей…</p>}
          {accounts.error && <div className="work-page"><p role="alert">{accounts.error.message}</p><button onClick={accounts.reload}>Повторить</button></div>}
          {accounts.data && <div className="role-grid" role="group" aria-label="Тестовые пользователи">
            {accounts.data.accounts.map((account) => (
              <button className="role-card" key={account.id} onClick={() => setSelected(account)}>
                <span className="role-name">{roleLabels[account.roles[0]]}</span>
                <span className="role-description">{roleDescriptions[account.roles[0]] ?? account.department}</span>
              </button>
            ))}
          </div>}
        </div>
      )}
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

function home(user) {
  return user.roles.includes('author') ? '#mine' : '#assigned';
}

export default function App() {
  const hash = useSyncExternalStore(subscribeToHash, getHash);
  const session = useApi('/api/session');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const user = session.data?.user;

  useEffect(() => {
    if (hash) document.getElementById('page-title')?.focus();
  }, [hash]);

  function onLogin(profile) {
    setError('');
    session.receive({ user: profile });
    window.location.hash = home(profile);
  }

  async function switchUser() {
    setBusy(true);
    setError('');
    try {
      await fetchJson('/api/session', { method: 'DELETE' });
      session.receive({ user: null });
      window.location.hash = '';
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  let screen;
  if (session.loading) {
    screen = <div className="shell work-page" role="status">Загружаем сессию…</div>;
  } else if (session.error && session.error.status !== 401) {
    screen = <div className="shell work-page"><p role="alert">{session.error.message}</p><button onClick={session.reload}>Повторить</button></div>;
  } else if (!user) {
    screen = <Login onLogin={onLogin} />;
  } else if (hash === '#new' && user.roles.includes('author')) {
    screen = <RequestForm user={user} onSaved={(card) => { window.location.hash = `#requests/${card.id}`; }} />;
  } else if (/^#requests\/\d+(?:\/edit)?$/.test(hash)) {
    const [, id, edit] = hash.split('/');
    screen = <RequestRoute key={id} id={id} user={user} editing={Boolean(edit)} />;
  } else {
    const view = ['#mine', '#assigned', '#history'].includes(hash) ? hash.slice(1) : home(user).slice(1);
    screen = <RequestList key={view} view={view} />;
  }

  return (
    <>
      <header className="masthead">
        <div className="shell masthead-inner">
          <a className="brand" href={user ? home(user) : '#'}><span className="brand-mark" aria-hidden="true" />ИТ-заявки</a>
          {user ? <div className="session-controls">
            <span>{user.name} · {user.roles.map((role) => roleLabels[role]).join(' · ')}</span>
            <button type="button" className="role-switch" onClick={switchUser} disabled={busy}>Сменить пользователя</button>
          </div> : <span className="demo-meta">Демонстрационный стенд</span>}
        </div>
        {user && <nav className="shell app-nav" aria-label="Заявки">
          {user.roles.includes('author') ? <>
            <a href="#mine" aria-current={hash === '#mine' ? 'page' : undefined}>Мои заявки</a>
            <a href="#new" aria-current={hash === '#new' ? 'page' : undefined}>Новая заявка</a>
          </> : <>
            <a href="#assigned" aria-current={hash === '#assigned' ? 'page' : undefined}>На мне</a>
            <a href="#history" aria-current={hash === '#history' ? 'page' : undefined}>Участвовал</a>
          </>}
        </nav>}
      </header>
      {error && <p className="shell error" role="alert">{error}</p>}
      <main>{screen}</main>
    </>
  );
}
