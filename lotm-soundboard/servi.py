"""Server statico locale per il soundboard LOTM.

Serve la build in ``dist/`` su http://127.0.0.1:8766 e apre il browser.
Nessuna dipendenza esterna: solo la libreria standard di Python 3.10+.

Uso:
    python servi.py              # apre il browser
    python servi.py --no-browser # solo server
    python servi.py --port 9000
"""

from __future__ import annotations

import argparse
import mimetypes
import socket
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"

# Il registro MIME di Windows a volte mappa .js e i formati audio in modo
# sbagliato (text/plain): li forziamo qui.
MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".wav": "audio/wav",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "SoundboardLOTM/1.0"

    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        pass  # niente rumore: una riga per ogni file audio sarebbe troppo

    def _send(self, code: int, body: bytes, ctype: str, cache: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _serve(self, rel: str) -> None:
        rel = rel.lstrip("/") or "index.html"
        target = (DIST / rel).resolve()
        try:
            target.relative_to(DIST)
        except ValueError:
            self._send(403, b"percorso non valido", "text/plain; charset=utf-8", "no-cache")
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self._send(404, b"file non trovato", "text/plain; charset=utf-8", "no-cache")
            return
        suffix = target.suffix.lower()
        ctype = MIME.get(suffix) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        cache = "no-cache" if suffix in (".html", ".js", ".css") else "max-age=86400"
        self._send(200, target.read_bytes(), ctype, cache)

    def do_GET(self) -> None:  # noqa: N802
        self._serve(unquote(urlparse(self.path).path))

    def do_HEAD(self) -> None:  # noqa: N802
        self.do_GET()


def pick_port(host: str, start: int, tries: int = 20) -> int:
    import socket

    for port in range(start, start + tries):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                sock.bind((host, port))
            return port
        except OSError:
            continue
    raise SystemExit(f"Nessuna porta libera tra {start} e {start + tries - 1}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Soundboard LOTM - server locale")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8766, help="porta iniziale (default 8766)")
    parser.add_argument("--no-browser", action="store_true", help="non aprire il browser")
    args = parser.parse_args()

    if not (DIST / "index.html").is_file():
        raise SystemExit(
            "Build mancante: la cartella dist/ non contiene index.html.\n"
            "Esegui  npm install  e poi  npm run build  in questa cartella."
        )

    port = pick_port(args.host, args.port)
    httpd = ThreadingHTTPServer((args.host, port), Handler)
    url = f"http://{args.host}:{port}/"

    print()
    print("  The Mysteries - soundboard LOTM")
    print(f"  In ascolto su {url}")
    print("  Lascia questa finestra aperta. Ctrl+C per chiudere.")
    print()

    if not args.no_browser:
        threading.Timer(0.8, webbrowser.open, args=(url,)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Chiuso.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
