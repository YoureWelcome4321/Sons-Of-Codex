import argparse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from .db import connection, initialize
from .drafts import create_draft, read_draft
from .resources import estimate, vm_quantities
from .validation import ValidationError, integer

ROOT = Path(__file__).resolve().parents[1]
FRONTEND_BUILD = ROOT / "frontend" / "dist"
ASSET_MIME = {
    "css": "text/css; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "webp": "image/webp",
    "woff2": "font/woff2",
}


class Handler(BaseHTTPRequestHandler):
    def send_data(self, status, content, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, status, data):
        self.send_data(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        path = urlsplit(self.path).path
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
        if path == "/health":
            with connection(self.server.db_path) as db:
                db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
            self.send_json(HTTPStatus.OK, {"status": "ok"})
            return
        if match := re.fullmatch(r"/api/drafts/([0-9]{1,18})", path):
            with connection(self.server.db_path) as db:
                draft = read_draft(db, int(match[1]))
            if draft:
                self.send_json(HTTPStatus.OK, draft)
                return
        self.send_json(HTTPStatus.NOT_FOUND, {"error": "Запись не найдена."})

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
        path = urlsplit(self.path).path
        if path not in ("/api/estimate", "/api/drafts"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Действие не найдено."})
            return
        try:
            data = self.read_json()
            with connection(self.server.db_path) as db:
                if path == "/api/estimate":
                    result = estimate(db, vm_quantities(data), integer(data, "year", "Год планирования", 2000, 2100))
                    status = HTTPStatus.OK
                else:
                    result = create_draft(db, data)
                    status = HTTPStatus.CREATED
        except ValidationError as error:
            self.send_json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": str(error)})
            return
        self.send_json(status, result)


def main():
    parser = argparse.ArgumentParser(description="Локальный каркас ИТ-заявок БФТ")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "checkpoint.sqlite")
    args = parser.parse_args()
    initialize(args.db)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.db_path = args.db
        print(f"Форма заявки открывается по адресу http://127.0.0.1:{args.port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
