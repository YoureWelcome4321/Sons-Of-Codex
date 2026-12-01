import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Building2, FilePlus2, Files, History, LogOut } from 'lucide-react';

import Intro from './Intro.jsx';
import RequestForm from './RequestForm.jsx';
import { RequestList, RequestRoute } from './Requests.jsx';
import { fetchJson, postJson } from './api.js';
import { roleLabels } from './labels.js';
import useApi from './useApi.js';
import { workspaces } from './workspaces.js';

const roleDescriptions = {
  author: 'Подача и отслеживание заявок подразделения',
  owner: 'Согласование и возврат на доработку',
  approver: 'Утверждение заявок и резервирование ВМ',
  executor: 'Исполнение заявок и фиксация выдачи',
};
const authorNav = [['#mine', 'Мои заявки', Files], ['#new', 'Новая заявка', FilePlus2]];

function ProfileOption({ role, title, description, art, index, onClick }) {
  return (
    <motion.button type="button" className="role-card" data-role={role} onClick={onClick}
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} whileTap={{ scale: .985 }}
      transition={{ duration: .3, delay: index * .035 }}>
      {art ? (
        <span className="role-thumbnail" aria-hidden="true"><img src={art} alt="" width={49} height={49} /></span>
      ) : <span className="role-icon"><Building2 size={21} aria-hidden="true" /></span>}
      <span className="role-text">
        <span className="role-name">{title}</span>
        <span className="role-description">{description}</span>
      </span>
      <ArrowRight className="role-arrow" size={18} aria-hidden="true" />
    </motion.button>
  );
}

function Login({ onLogin }) {
  const accounts = useApi('/api/demo-accounts');
  const [choosingRole, setChoosingRole] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choiceHeading = useRef(null);
  const selectedRole = selected?.roles[0] ?? choosingRole ?? 'author';
  const SelectedIcon = workspaces[selectedRole].icon;
  const groups = new Map();
  for (const account of accounts.data?.accounts ?? []) {
    const role = account.roles[0];
    if (!groups.has(role)) groups.set(role, []);
    groups.get(role).push(account);
  }
  const chooseDepartment = choosingRole === 'author';
  const choiceTitle = chooseDepartment ? 'Выберите подразделение' : choosingRole ? 'Выберите профиль' : 'Выберите роль';
  const backLabel = chooseDepartment ? 'К выбору подразделения' : choosingRole ? 'К выбору профиля' : 'К выбору роли';

  useEffect(() => {
    if (!selected) choiceHeading.current?.focus({ preventScroll: true });
  }, [choosingRole, selected]);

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
    <div className="shell login-layout">
      <Intro variant="login" title={<>Вход в<br />ИТ-заявки</>}
        description="Подача, согласование и исполнение заявок на ИТ-ресурсы." />
      {selected ? (
        <div className="panel login-select" data-role={selectedRole}>
          <motion.form key={selected.id} className="login-panel" onSubmit={signIn}
            initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }}>
            <button type="button" className="text-button login-back" disabled={busy}
              onClick={() => { setSelected(null); setError(''); }}>
              <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
            </button>
            <span className="role-icon"><SelectedIcon size={23} aria-hidden="true" /></span>
            <h2>{roleLabels[selected.roles[0]]}</h2>
            <p>{selected.name} · {selected.department}</p>
            <label>Пароль<input name="password" type="password" autoComplete="current-password" autoFocus required maxLength={128} /></label>
            <p className="password-hint">Пароль для демо <code>demo2027</code></p>
            {error && <p className="error" role="alert">{error}</p>}
            <motion.button className="primary" disabled={busy} whileTap={{ scale: .98 }}>
              Войти <ArrowRight size={17} aria-hidden="true" />
            </motion.button>
          </motion.form>
        </div>
      ) : (
        <div className="panel login-select" data-role={selectedRole}>
          {choosingRole && (
            <button type="button" className="text-button login-back" onClick={() => setChoosingRole(null)}>
              <ArrowLeft size={16} aria-hidden="true" /> К выбору роли
            </button>
          )}
          <h2 id="role-title" ref={choiceHeading} tabIndex={-1}>{choiceTitle}</h2>
          {accounts.loading && <p className="subtle" role="status">Загружаем тестовых пользователей…</p>}
          {accounts.error && <div className="load-error"><p role="alert">{accounts.error.message}</p><button onClick={accounts.reload}>Повторить</button></div>}
          {accounts.data && <div className="role-grid" role="group" aria-labelledby="role-title">
            {choosingRole ? groups.get(choosingRole).map((account, index) => (
              <ProfileOption key={account.id} role={choosingRole} index={index} onClick={() => setSelected(account)}
                title={chooseDepartment ? account.department : account.name}
                description={chooseDepartment ? account.name : account.department} />
            )) : [...groups].map(([role, profiles], index) => (
              <ProfileOption key={role} role={role} index={index} art={workspaces[role].art} title={roleLabels[role]}
                description={roleDescriptions[role] ?? profiles[0].department}
                onClick={() => {
                  if (role === 'author' || profiles.length > 1) setChoosingRole(role);
                  else setSelected(profiles[0]);
                }} />
            ))}
          </div>}
        </div>
      )}
    </div>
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
  const role = user?.roles.includes('author') ? 'author' : user?.roles[0] ?? 'author';
  const workspace = workspaces[role];
  const RoleIcon = workspace.icon;
  const nav = role === 'author' ? authorNav : [['#assigned', workspace.tab, RoleIcon], ['#history', 'Участвовал', History]];

  useEffect(() => {
    if (hash) document.getElementById('page-title')?.focus();
  }, [hash, user?.id]);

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
    screen = <RequestRoute key={id} id={id} user={user} role={role} editing={Boolean(edit)} />;
  } else {
    const view = ['#mine', '#assigned', '#history'].includes(hash) ? hash.slice(1) : home(user).slice(1);
    screen = <RequestList key={view} view={view} user={user} role={role} />;
  }

  return (
    <div className="app-frame" data-role={role}>
      <header className="masthead">
        <div className="shell masthead-inner">
          <a className="brand" href={user ? home(user) : '#'}><span className="brand-mark" aria-hidden="true" />ИТ-заявки</a>
          {user && (
            <nav className="app-nav" aria-label="Заявки">
              {nav.map(([href, label, Icon]) => {
                const active = hash === href || (!hash && href === home(user));
                return (
                  <a key={href} href={href} aria-current={active ? 'page' : undefined}>
                    {active && <motion.span className="nav-selection" layoutId="navigation-selection" />}
                    <Icon size={16} aria-hidden="true" /> {label}
                  </a>
                );
              })}
            </nav>
          )}
          {user ? (
            <div className="session-controls">
              <span className="session-avatar"><RoleIcon size={17} aria-hidden="true" /></span>
              <span className="session-profile">
                <strong>{user.name}</strong>
                <small>{user.roles.map((role) => roleLabels[role]).join(' · ')}</small>
              </span>
              <button type="button" className="role-switch" onClick={switchUser} disabled={busy}>
                <LogOut size={15} aria-hidden="true" /> Сменить пользователя
              </button>
            </div>
          ) : <span className="demo-meta">Демонстрационный стенд</span>}
        </div>
      </header>
      {error && <p className="shell error" role="alert">{error}</p>}
      <motion.main key={user ? `${user.id}:${hash}` : 'guest'}
        initial={{ opacity: .35, y: 9 }} animate={{ opacity: 1, y: 0 }}>
        {screen}
      </motion.main>
    </div>
  );
}
