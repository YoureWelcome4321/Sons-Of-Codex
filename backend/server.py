import argparse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import parse_qs, urlsplit

from .auth import cookie_token, current_user, demo_accounts, login, logout, session_cookie
from .db import connection, initialize
from .demo import seed_requests
from .drafts import read_draft
from .errors import ApiError
from .resources import estimate, vm_quantities
from .validation import ValidationError, integer
from .workflow import list_requests, new_request, read_request, transition

ROOT = Path(__file__).resolve().parents[1]
FRONTEND_BUILD = ROOT / "frontend" / "dist"
ASSET_MIME = {
    "css": "text/css; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "webp": "image/webp",
    "woff2": "font/woff2",
}
REQUEST_PATH = re.compile(r'/api/requests/([0-9]{1,18})')
ACTION_PATH = re.compile(r'/api/requests/([0-9]{1,18})/actions')
DRAFT_PATH = re.compile(r'/api/drafts/([0-9]{1,18})')


class Handler(BaseHTTPRequestHandler):
    def send_data(self, status, content, content_type, cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        if cookie is not None:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, status, data, cookie=None):
        self.send_data(status, json.dumps(data, ensure_ascii=False).encode(), 'application/json; charset=utf-8', cookie)

    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == "/":
            try:
                index = (FRONTEND_BUILD / "index.html").read_bytes()
            except FileNotFoundError:
                self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {
                    "error": "Сначала соберите фронтенд командой npm --prefix frontend run build.",
                })
            else:
                self.send_data(HTTPStatus.OK, index, "text/html; charset=utf-8")
            return
        if asset := re.fullmatch(r"/assets/([A-Za-z0-9_-]+\.(js|css|webp|woff2))", path):
            try:
                content = (FRONTEND_BUILD / "assets" / asset[1]).read_bytes()
            except FileNotFoundError:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Файл сборки не найден."})
            else:
                self.send_data(HTTPStatus.OK, content, ASSET_MIME[asset[2]])
            return
        if path == '/tiktok-sans-ofl.txt':
            self.send_data(HTTPStatus.OK, (ROOT / 'frontend/public/tiktok-sans-ofl.txt').read_bytes(),
                           'text/plain; charset=utf-8')
            return
        if path == "/health":
            with connection(self.server.db_path) as db:
                db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
            self.send_json(HTTPStatus.OK, {"status": "ok"})
            return
        if path.startswith('/api/'):
            self.dispatch_api('GET', url)
            return
        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Запись не найдена."})

    def dispatch_api(self, method, url):
        try:
            with connection(self.server.db_path) as db:
                response = self.api_response(db, method, url)
        except ValidationError as error:
            payload = {'error': str(error)}
            if error.field:
                payload['field'] = error.field
            response = (HTTPStatus.UNPROCESSABLE_ENTITY, payload)
        except ApiError as error:
            response = (error.status, error.payload)
        except sqlite3.OperationalError as error:
            if not any(word in str(error).lower() for word in ('locked', 'busy')):
                raise
            response = (HTTPStatus.SERVICE_UNAVAILABLE, {'error': 'База занята. Повторите действие.'})
        self.send_json(*response)

    def api_response(self, db, method, url):
        path = url.path
        token = cookie_token(self.headers.get('Cookie'))
        if method == 'GET':
            db.execute('BEGIN')
            return HTTPStatus.OK, self.get_api(db, url, token)
        if method == 'DELETE' and path == '/api/session':
            logout(db, token)
            return HTTPStatus.OK, {'user': None}, session_cookie()
        if method == 'POST':
            return self.post_api(db, path, token)
        raise ApiError(404, 'Действие не найдено.')

    def get_api(self, db, url, token):
        path = url.path
        if path == '/api/demo-accounts':
            return {'accounts': demo_accounts(db)}
        user = current_user(db, token)
        if path == '/api/session':
            return {'user': user}
        if path == '/api/requests':
            view = parse_qs(url.query, keep_blank_values=True).get('view', ['mine'])[0]
            return list_requests(db, user, view)
        if match := REQUEST_PATH.fullmatch(path):
            return read_request(db, int(match[1]), user)
        if match := DRAFT_PATH.fullmatch(path):
            draft = read_draft(db, int(match[1]), user['id'])
            if draft:
                return draft
        raise ApiError(404, 'Запись не найдена.')

    def post_api(self, db, path, token):
        action = ACTION_PATH.fullmatch(path)
        if path not in ('/api/session', '/api/estimate', '/api/drafts', '/api/requests') and action is None:
            raise ApiError(404, 'Действие не найдено.')
        data = self.read_json()
        if path == '/api/estimate':
            db.execute('BEGIN')
            return HTTPStatus.OK, estimate(db, vm_quantities(data), integer(data, 'year', 'Год планирования', 2000, 2100))
        db.execute('BEGIN IMMEDIATE')
        if path == '/api/session':
            new_token, user = login(db, data.get('user_id'), data.get('password'), token)
            return HTTPStatus.OK, {'user': user}, session_cookie(new_token)
        user = current_user(db, token)
        if action:
            return HTTPStatus.OK, transition(db, int(action[1]), user, data)
        return HTTPStatus.CREATED, new_request(db, data, user, submit=(path == '/api/requests'))

    def read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ValidationError("Передайте данные в формате JSON.")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValidationError("Проверьте размер запроса.") from None
        if not 0 < size <= 16_384:
            raise ValidationError("Проверьте размер запроса.")
        try:
            data = json.loads(self.rfile.read(size))
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ValidationError("Проверьте формат запроса.") from None
        if not isinstance(data, dict):
            raise ValidationError("Передайте поля заявки.")
        return data

    def do_POST(self):
        self.dispatch_api('POST', urlsplit(self.path))

    def do_DELETE(self):
        self.dispatch_api('DELETE', urlsplit(self.path))


def main():
    parser = argparse.ArgumentParser(description="Локальный каркас ИТ-заявок БФТ")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "checkpoint.sqlite")
    parser.add_argument('--seed-demo', action='store_true', help='Добавить демонстрационные заявки в пустую базу')
    args = parser.parse_args()
    initialize(args.db)
    if args.seed_demo:
        with connection(args.db) as db:
            db.execute('BEGIN IMMEDIATE')
            seed_requests(db)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.db_path = args.db
        print(f"Форма заявки открывается по адресу http://127.0.0.1:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
