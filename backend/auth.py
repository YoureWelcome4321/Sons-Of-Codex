import hashlib
from hmac import compare_digest
from http.cookies import CookieError, SimpleCookie
import secrets
from time import time

from .errors import ApiError

DEMO_IDS = ('demo-author', 'demo-author-2', 'demo-owner', 'demo-approver', 'demo-executor')
DEMO_PASSWORD = 'demo2027'
SESSION_COOKIE = 'bft_session'
SESSION_TTL = 8 * 60 * 60
PROFILE_SQL = '''SELECT u.id, u.name, d.name AS department, GROUP_CONCAT(r.role) AS roles
                 FROM users u JOIN departments d ON d.id = u.department_id
                 JOIN user_roles r ON r.user_id = u.id'''


def password_digest(value, salt):
    return hashlib.pbkdf2_hmac('sha256', value.encode(), salt, 200_000)


def seed_demo_credentials(db):
    for user_id in DEMO_IDS:
        salt = secrets.token_bytes(16)
        db.execute('INSERT INTO user_credentials VALUES (?, ?, ?)',
                   (user_id, salt, password_digest(DEMO_PASSWORD, salt)))


def profile(row):
    return dict(row, roles=row['roles'].split(','))


def demo_accounts(db):
    users = db.execute(PROFILE_SQL + ' WHERE u.id IN (?, ?, ?, ?, ?) GROUP BY u.id', DEMO_IDS)
    by_id = {user['id']: profile(user) for user in users}
    return [by_id[user_id] for user_id in DEMO_IDS]


def cookie_token(header):
    jar = SimpleCookie()
    try:
        jar.load(header or '')
    except CookieError:
        return None
    cookie = jar.get(SESSION_COOKIE)
    if cookie and len(cookie.value) == 43 and cookie.value.isascii():
        return cookie.value
    return None


def token_digest(token):
    return hashlib.sha256(token.encode()).digest()


def session_cookie(token=None):
    return (f'{SESSION_COOKIE}={token or ""}; Path=/; HttpOnly; SameSite=Lax; '
            f'Max-Age={SESSION_TTL if token else 0}')


def current_user(db, token):
    if token:
        user = db.execute(PROFILE_SQL + ''' WHERE u.id = (
            SELECT user_id FROM sessions WHERE digest = ? AND expires_at > ?
        ) GROUP BY u.id''', (token_digest(token), int(time()))).fetchone()
        if user:
            return profile(user)
    raise ApiError(401, 'Выберите тестового пользователя и войдите в систему.')


def logout(db, token):
    if token:
        db.execute('DELETE FROM sessions WHERE digest = ?', (token_digest(token),))


def login(db, user_id, password, previous_token):
    if not isinstance(user_id, str) or not isinstance(password, str) or len(password) > 128:
        raise ApiError(401, 'Проверьте тестового пользователя и пароль.')
    credential = db.execute('SELECT salt, digest FROM user_credentials WHERE user_id = ?',
                            (user_id,)).fetchone()
    if not credential or not compare_digest(password_digest(password, credential['salt']), credential['digest']):
        raise ApiError(401, 'Проверьте тестового пользователя и пароль.')
    logout(db, previous_token)
    now = int(time())
    db.execute('DELETE FROM sessions WHERE expires_at <= ?', (now,))
    token = secrets.token_urlsafe(32)
    db.execute('INSERT INTO sessions VALUES (?, ?, ?)', (token_digest(token), user_id, now + SESSION_TTL))
    return token, current_user(db, token)
