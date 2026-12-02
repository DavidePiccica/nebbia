#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Nebbia — tavolo da battaglia locale per LOTM 5e.

Un piccolo server HTTP senza dipendenze esterne che:
  * serve l'interfaccia (web/) e le mappe (maps/);
  * tiene lo stato condiviso (mappa corrente, nebbia, griglia, ping, pausa);
  * sincronizza pannello DM e schermo giocatori via Server-Sent Events.

Avvio:  python server.py
        python server.py --host 0.0.0.0   (per controllare da tablet in LAN)
"""

from __future__ import annotations

import argparse
import json
import math
import mimetypes
import queue
import re
import shutil
import socket
import sys
import threading
import time
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from PIL import Image

from ai import AIError, JobManager

BASE = Path(__file__).resolve().parent
WEB = BASE / "web"
MAPS = BASE / "maps"
DUNGEONS = BASE / "dungeons"
RUNTIME = BASE / "runtime"
STATE_PATH = RUNTIME / "state.json"
# Soundboard della campagna: stessa origine di NEBBIA, montato su /suoni/.
SOUNDBOARD_DIST = BASE.parent / "lotm-soundboard" / "dist"

IMAGE_EXT = {".webp", ".png", ".jpg", ".jpeg", ".gif", ".avif"}
MAX_BODY = 4 * 1024 * 1024
DEFAULT_GRID = {"px": 70, "offsetX": 0, "offsetY": 0, "feet": 5}


# --------------------------------------------------------------------------- #
#  Stato condiviso
# --------------------------------------------------------------------------- #
class Store:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.clients: set[queue.Queue] = set()
        self.logs: list[dict] = []
        self.dirty = False
        self.state = {
            "map": None,
            "fog": {},       # mapId -> {"rev": int, "ops": [...]}
            "grids": {},     # mapId -> grid override
            "tokens": {},    # mapId -> [token]
            "views": {},     # mapId -> [{id,name,cx,cy,scale}]
            "templates": {}, # mapId -> {type,x,y,angle,meters}
            "tableMode": False,
            "tablePx": 70,
            "ping": None,
            "blackout": False,
            "gridVisible": True,
            "seq": 0,
        }
        self._load()
        self._saver = threading.Thread(target=self._save_loop, daemon=True)
        self._saver.start()

    # -- persistenza ------------------------------------------------------- #
    def _load(self) -> None:
        try:
            data = json.loads(STATE_PATH.read_text("utf-8"))
            if isinstance(data, dict):
                for key in ("map", "fog", "grids", "tokens", "views", "templates",
                            "tableMode", "tablePx", "ping", "blackout", "gridVisible", "seq"):
                    if key in data:
                        self.state[key] = data[key]
        except FileNotFoundError:
            pass
        except Exception as exc:  # stato corrotto: si riparte puliti
            print(f"[nebbia] stato illeggibile, riparto da zero: {exc}")

    def _save_loop(self) -> None:
        while True:
            time.sleep(0.8)
            if not self.dirty:
                continue
            self.dirty = False
            try:
                self.save()
            except Exception as exc:
                print(f"[nebbia] salvataggio fallito: {exc}")

    def save(self) -> None:
        RUNTIME.mkdir(parents=True, exist_ok=True)
        with self.lock:
            payload = json.dumps(self.state, ensure_ascii=False)
        tmp = STATE_PATH.with_suffix(".tmp")
        tmp.write_text(payload, "utf-8")
        tmp.replace(STATE_PATH)

    def mark_dirty(self) -> None:
        self.dirty = True

    # -- eventi ------------------------------------------------------------ #
    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue()
        with self.lock:
            self.clients.add(q)
        return q

    def unsubscribe(self, q: queue.Queue) -> None:
        with self.lock:
            self.clients.discard(q)

    def broadcast(self, event: dict) -> None:
        with self.lock:
            self.state["seq"] += 1
            event = dict(event, seq=self.state["seq"])
            dead = []
            for q in self.clients:
                try:
                    q.put_nowait(event)
                except Exception:
                    dead.append(q)
            for q in dead:
                self.clients.discard(q)

    # -- snapshot ---------------------------------------------------------- #
    def snapshot(self) -> dict:
        with self.lock:
            data = json.loads(json.dumps(self.state, ensure_ascii=False))
        maps = scan_maps()
        data["maps"] = maps
        data["dungeons"] = scan_dungeons(maps)
        data["version"] = VERSION
        data["clients"] = len(self.clients)
        return data


VERSION = "1.2"


# --------------------------------------------------------------------------- #
#  Scansione mappe
# --------------------------------------------------------------------------- #
def _read_meta(image: Path) -> dict:
    meta_path = image.with_suffix(".json")
    meta: dict = {}
    if meta_path.exists():
        try:
            loaded = json.loads(meta_path.read_text("utf-8"))
            if isinstance(loaded, dict):
                meta = loaded
        except Exception as exc:
            print(f"[nebbia] metadata non valida per {image.name}: {exc}")

    rel = image.relative_to(MAPS).as_posix()
    stem = image.stem
    grid = dict(DEFAULT_GRID)
    if isinstance(meta.get("grid"), dict):
        for key in DEFAULT_GRID:
            if key in meta["grid"]:
                try:
                    grid[key] = int(meta["grid"][key])
                except (TypeError, ValueError):
                    pass
    width = height = 0
    try:
        with Image.open(image) as im:
            width, height = im.size
    except Exception:
        pass
    thumb = MAPS / "thumbs" / f"{stem}.jpg"
    image_stamp = int(image.stat().st_mtime)
    item = {
        "id": stem,
        "image": f"/maps/{rel}?v={image_stamp}",
        "width": width,
        "height": height,
        "title": str(meta.get("title") or stem.replace("-", " ").replace("_", " ").title()),
        "subtitle": str(meta.get("subtitle") or ""),
        "theme": str(meta.get("theme") or ""),
        "grid": grid,
        "order": int(meta.get("order") or 100),
        "rooms": meta.get("rooms") or [],
        "walls": meta.get("walls") or [],
        "lights": meta.get("lights") or [],
        "notes": str(meta.get("notes") or ""),
        "thumb": (f"/maps/thumbs/{stem}.jpg?v={int(thumb.stat().st_mtime)}"
                  if thumb.exists() else f"/maps/{rel}?v={image_stamp}"),
    }
    return item


def map_image(map_id: str) -> Path | None:
    for candidate in MAPS.glob(f"{map_id}.*"):
        if candidate.is_file() and candidate.suffix.lower() in IMAGE_EXT:
            return candidate
    return None


def scan_maps() -> list[dict]:
    if not MAPS.exists():
        return []
    found = []
    for image in sorted(MAPS.iterdir()):
        if image.is_file() and image.suffix.lower() in IMAGE_EXT:
            found.append(_read_meta(image))
    found.sort(key=lambda m: (m["order"], m["title"].lower()))
    return found


def scan_dungeons(maps: list[dict] | None = None) -> list[dict]:
    """Legge i manifest dei dungeon in dungeons/*.json."""
    if not DUNGEONS.exists():
        return []
    by_id = {m["id"]: m for m in (maps if maps is not None else scan_maps())}
    out = []
    for path in sorted(DUNGEONS.glob("*.json")):
        try:
            raw = json.loads(path.read_text("utf-8"))
        except Exception:
            continue
        if not isinstance(raw, dict):
            continue
        sections = []
        for idx, section in enumerate(raw.get("sections") or []):
            if not isinstance(section, dict):
                continue
            map_id = str(section.get("map") or "")
            if map_id not in by_id:
                continue
            sections.append({
                "map": map_id,
                "label": str(section.get("label") or by_id[map_id]["title"]),
                "order": len(sections) + 1,
            })
        if not sections:
            continue
        links = []
        for idx, link in enumerate(raw.get("links") or []):
            if isinstance(link, dict) and link.get("from") in by_id and link.get("to") in by_id:
                links.append({
                    "id": str(link.get("id") or f"l{idx}"),
                    "from": link["from"], "to": link["to"],
                    "x": link.get("x"), "y": link.get("y"),
                    "tx": link.get("tx"), "ty": link.get("ty"),
                    "kind": str(link.get("kind") or "stairs"),
                    "label": str(link.get("label") or ""),
                })
        out.append({
            "id": path.stem,
            "title": str(raw.get("title") or path.stem.replace("-", " ").title()),
            "sections": sections,
            "links": links,
        })
    out.sort(key=lambda d: d["title"].lower())
    return out


# --------------------------------------------------------------------------- #
#  HTTP handler
# --------------------------------------------------------------------------- #
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "Nebbia/1.0"

    # -- utilità ----------------------------------------------------------- #
    def log_message(self, fmt: str, *args) -> None:  # troppo rumore
        pass

    def _send(self, code: int, body: bytes, ctype: str, cache: str = "no-cache") -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data, code: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self._send(code, body, "application/json; charset=utf-8")

    def _error(self, code: int, message: str) -> None:
        self._json({"ok": False, "error": message}, code)

    def _read_json(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            return None
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return None
        return payload if isinstance(payload, dict) else None

    def _serve_file(self, base: Path, rel: str, cache: str = "no-cache") -> None:
        rel = unquote(rel).lstrip("/")
        if not rel:
            rel = "index.html"
        target = (base / rel).resolve()
        try:
            target.relative_to(base.resolve())
        except ValueError:
            self._error(403, "percorso non valido")
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self._error(404, "file non trovato")
            return
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if target.suffix == ".webp":
            ctype = "image/webp"
        elif target.suffix == ".svg":
            ctype = "image/svg+xml"
        elif target.suffix in (".js", ".mjs"):
            ctype = "text/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        elif target.suffix == ".json":
            ctype = "application/json; charset=utf-8"
        elif target.suffix in (".mp3", ".ogg", ".oga", ".wav"):
            ctype = {
                ".mp3": "audio/mpeg",
                ".ogg": "audio/ogg",
                ".oga": "audio/ogg",
                ".wav": "audio/wav",
            }[target.suffix]
        elif target.suffix == ".woff2":
            ctype = "font/woff2"
        body = target.read_bytes()
        self._send(200, body, ctype, cache if target.suffix not in (".html", ".js", ".css") else "no-cache")

    # -- GET --------------------------------------------------------------- #
    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path in ("/app.html", "/js/app.js", "/api/state", "/css/app.css"):
            print(f"[http] {self.client_address[0]} {path}")
        if path == "/api/state":
            self._json(store.snapshot())
            return
        if path == "/api/events":
            self._stream_events()
            return
        if path == "/api/maps":
            self._json({"ok": True, "maps": scan_maps()})
            return
        if path == "/api/clientlog":
            self._json({"ok": True, "logs": store.logs[-30:]})
            return
        if path == "/api/generate":
            self._json({"ok": True, "config": jobs.config(), "jobs": jobs.list()})
            return
        if path.startswith("/api/generate/"):
            job = jobs.get(path.rsplit("/", 1)[-1])
            if not job:
                self._error(404, "job inesistente")
                return
            self._json({"ok": True, "job": job})
            return
        if path == "/" or path == "":
            self._serve_file(WEB, "index.html")
            return
        if path.startswith("/maps/"):
            self._serve_file(MAPS, path[len("/maps/"):], cache="no-cache")
            return
        if path == "/suoni":
            self.send_response(301)
            self.send_header("Location", "/suoni/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path.startswith("/suoni/"):
            self._serve_file(SOUNDBOARD_DIST, path[len("/suoni/"):], cache="max-age=3600")
            return
        self._serve_file(WEB, path)

    def do_HEAD(self) -> None:  # noqa: N802
        self.do_GET()

    # -- POST -------------------------------------------------------------- #
    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        data = self._read_json()
        if data is None:
            self._error(400, "body JSON mancante o troppo grande")
            return
        try:
            if path == "/api/map":
                self._set_map(data)
            elif path == "/api/fog":
                self._fog(data)
            elif path == "/api/fog/reset":
                self._fog_reset(data)
            elif path == "/api/ping":
                self._ping(data)
            elif path == "/api/grid":
                self._grid(data)
            elif path == "/api/blackout":
                self._blackout(data)
            elif path == "/api/options":
                self._options(data)
            elif path == "/api/tokens":
                self._tokens(data)
            elif path == "/api/maps/update":
                self._maps_update(data)
            elif path == "/api/maps/delete":
                self._maps_delete(data)
            elif path == "/api/dungeons":
                self._dungeons_create(data)
            elif path == "/api/dungeons/update":
                self._dungeons_update(data)
            elif path == "/api/dungeons/delete":
                self._dungeons_delete(data)
            elif path == "/api/dungeon/travel":
                self._dungeon_travel(data)
            elif path == "/api/views":
                self._views(data)
            elif path == "/api/focus":
                self._focus(data)
            elif path == "/api/template":
                self._template(data)
            elif path == "/api/generate":
                self._generate(data)
            elif path == "/api/generate/cancel":
                self._generate_cancel(data)
            elif path == "/api/clientlog":
                self._clientlog(data)
            else:
                self._error(404, "endpoint sconosciuto")
        except Exception as exc:  # pragma: no cover - difensivo
            print(f"[nebbia] errore su {path}: {exc}")
            self._error(500, str(exc))

    # -- endpoint ---------------------------------------------------------- #
    def _set_map(self, data: dict) -> None:
        map_id = str(data.get("id") or "")
        valid = {m["id"] for m in scan_maps()}
        if map_id not in valid:
            self._error(404, "mappa inesistente")
            return
        with store.lock:
            store.state["map"] = map_id
        store.mark_dirty()
        store.broadcast({"type": "map", "id": map_id, "source": data.get("source")})
        self._json({"ok": True})

    def _fog(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        ops = data.get("ops")
        if not map_id or not isinstance(ops, list) or not ops:
            self._error(400, "ops mancanti")
            return
        if len(ops) > 600:
            self._error(400, "troppe ops in un colpo")
            return
        clean = []
        for op in ops:
            if not isinstance(op, dict):
                continue
            kind = op.get("t")
            if kind not in ("r", "h", "rr", "hr", "ra", "ha"):
                continue
            item = {"t": kind}
            for key in ("x", "y", "r", "w", "h", "a"):
                if key in op:
                    try:
                        item[key] = float(op[key])
                    except (TypeError, ValueError):
                        pass
            clean.append(item)
        if not clean:
            self._error(400, "nessuna op valida")
            return
        with store.lock:
            slot = store.state["fog"].setdefault(map_id, {"rev": 0, "ops": []})
            slot["ops"].extend(clean)
            if len(slot["ops"]) > 40000:
                # limite di sicurezza: si tiene la nebbia più recente
                slot["ops"] = slot["ops"][-40000:]
            slot["rev"] += 1
            rev = slot["rev"]
        store.mark_dirty()
        store.broadcast({
            "type": "fog", "mapId": map_id, "ops": clean, "rev": rev,
            "source": data.get("source"),
        })
        self._json({"ok": True, "rev": rev})

    def _fog_reset(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        if not map_id:
            self._error(400, "mapId mancante")
            return
        with store.lock:
            slot = store.state["fog"].setdefault(map_id, {"rev": 0, "ops": []})
            slot["ops"] = []
            slot["rev"] += 1
            rev = slot["rev"]
        store.mark_dirty()
        store.broadcast({"type": "fogReset", "mapId": map_id, "rev": rev, "source": data.get("source")})
        self._json({"ok": True, "rev": rev})

    def _ping(self, data: dict) -> None:
        try:
            x = float(data.get("x"))
            y = float(data.get("y"))
        except (TypeError, ValueError):
            self._error(400, "coordinate mancanti")
            return
        store.broadcast({"type": "ping", "x": x, "y": y, "source": data.get("source")})
        self._json({"ok": True})

    def _grid(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        grid = data.get("grid")
        if not map_id or not isinstance(grid, dict):
            self._error(400, "grid mancante")
            return
        clean = {}
        for key in DEFAULT_GRID:
            try:
                value = int(grid.get(key, DEFAULT_GRID[key]))
            except (TypeError, ValueError):
                value = DEFAULT_GRID[key]
            if key == "px":
                value = max(16, min(400, value))
            elif key == "feet":
                value = max(1, min(60, value))
            else:
                value = max(-4000, min(4000, value))
            clean[key] = value
        with store.lock:
            store.state["grids"][map_id] = clean
        store.mark_dirty()
        store.broadcast({"type": "grid", "mapId": map_id, "grid": clean, "source": data.get("source")})
        self._json({"ok": True})

    def _clientlog(self, data: dict) -> None:
        item = {
            "level": str(data.get("level") or "error")[:16],
            "message": str(data.get("message") or "")[:2000],
            "source": str(data.get("source") or "")[:300],
            "line": data.get("line"),
            "col": data.get("col"),
            "stack": str(data.get("stack") or "")[:3000],
            "at": time.strftime("%H:%M:%S"),
        }
        store.logs.append(item)
        if len(store.logs) > 60:
            store.logs = store.logs[-60:]
        print(f"[client:{item['level']}] {item['message']} @ {item['source']}:{item['line']}:{item['col']}")
        if item["stack"]:
            print("    " + item["stack"].replace("\n", "\n    ")[:1200])
        self._json({"ok": True})

    def _generate(self, data: dict) -> None:
        try:
            job = jobs.submit(data)
        except AIError as exc:
            self._error(400, str(exc))
            return
        except Exception as exc:
            self._error(500, f"generazione non avviata: {exc}")
            return
        self._json({"ok": True, "job": job})

    def _generate_cancel(self, data: dict) -> None:
        job_id = str(data.get("id") or "")
        try:
            job = jobs.cancel(job_id)
        except AIError as exc:
            self._error(400, str(exc))
            return
        self._json({"ok": True, "job": job})

    def _dungeons_create(self, data: dict) -> None:
        title = str(data.get("title") or "").strip()[:80]
        ids = data.get("maps")
        if not isinstance(ids, list):
            self._error(400, "mappe mancanti")
            return
        valid = {m["id"]: m for m in scan_maps()}
        clean: list[str] = []
        for mid in ids:
            mid = str(mid)
            if mid in valid and mid not in clean:
                clean.append(mid)
        if len(clean) < 2:
            self._error(400, "servono almeno due mappe per un dungeon")
            return

        requested = str(data.get("id") or "").strip().lower()
        if requested:
            dungeon_id = re.sub(r"[^a-z0-9-]+", "-", requested).strip("-")[:60]
            if not dungeon_id:
                self._error(400, "id dungeon non valido")
                return
        else:
            base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:50] or "dungeon"
            dungeon_id = base
            n = 2
            while (DUNGEONS / f"{dungeon_id}.json").exists():
                dungeon_id = f"{base}-{n}"
                n += 1

        links = []
        for i in range(len(clean) - 1):
            a = valid[clean[i]]
            b = valid[clean[i + 1]]
            aw = float(a.get("width") or 1024)
            ah = float(a.get("height") or 1024)
            bw = float(b.get("width") or 1024)
            bh = float(b.get("height") or 1024)
            links.append({
                "id": f"stairs-{i}-up", "from": clean[i], "to": clean[i + 1],
                "x": aw * 0.82, "y": ah * 0.5,
                "tx": bw * 0.18, "ty": bh * 0.5,
                "kind": "stairs", "label": "Scale su",
            })
            links.append({
                "id": f"stairs-{i}-down", "from": clean[i + 1], "to": clean[i],
                "x": bw * 0.18, "y": bh * 0.5,
                "tx": aw * 0.82, "ty": ah * 0.5,
                "kind": "stairs", "label": "Scale giù",
            })
        payload = {
            "title": title or "Dungeon",
            "sections": [{"map": mid, "label": valid[mid]["title"]} for mid in clean],
            "links": links,
        }
        DUNGEONS.mkdir(parents=True, exist_ok=True)
        (DUNGEONS / f"{dungeon_id}.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
        dungeons = scan_dungeons()
        dungeon = next((d for d in dungeons if d["id"] == dungeon_id), None)
        store.broadcast({"type": "dungeons", "dungeons": dungeons})
        self._json({"ok": True, "dungeon": dungeon, "dungeons": dungeons})

    def _maps_update(self, data: dict) -> None:
        map_id = str(data.get("id") or "")
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,120}", map_id):
            self._error(400, "id mappa non valido")
            return
        image = map_image(map_id)
        if not image:
            self._error(404, "mappa inesistente")
            return
        title = str(data.get("title") or "").strip()[:80]
        if not title:
            self._error(400, "titolo vuoto")
            return
        meta_path = image.with_suffix(".json")
        meta: dict = {}
        if meta_path.exists():
            try:
                loaded = json.loads(meta_path.read_text("utf-8"))
                if isinstance(loaded, dict):
                    meta = loaded
            except Exception:
                meta = {}
        meta["title"] = title
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), "utf-8")
        maps = scan_maps()
        item = next((m for m in maps if m["id"] == map_id), None)
        store.broadcast({"type": "maps", "maps": maps})
        self._json({"ok": True, "map": item, "maps": maps})

    def _maps_delete(self, data: dict) -> None:
        map_id = str(data.get("id") or "")
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,120}", map_id):
            self._error(400, "id mappa non valido")
            return
        image = map_image(map_id)
        if not image:
            self._error(404, "mappa inesistente")
            return
        dungeons = scan_dungeons()
        used_by = next((d for d in dungeons
                        if any(s.get("map") == map_id for s in d.get("sections") or [])), None)
        if used_by:
            self._error(409, f"mappa usata dal dungeon “{used_by['title']}”: "
                             "toglila dalle sezioni prima di eliminarla")
            return
        maps_before = scan_maps()
        if len(maps_before) <= 1:
            self._error(400, "non puoi eliminare l'ultima mappa")
            return
        next_id = next((m["id"] for m in maps_before if m["id"] != map_id), None)
        was_current = store.state.get("map") == map_id
        with store.lock:
            for key in ("fog", "grids", "tokens", "views", "templates"):
                store.state.get(key, {}).pop(map_id, None)
            if was_current:
                store.state["map"] = next_id
            store.dirty = True
        trash = MAPS / ".trash" / map_id
        trash.mkdir(parents=True, exist_ok=True)
        shutil.move(str(image), str(trash / image.name))
        meta_path = image.with_suffix(".json")
        if meta_path.exists():
            shutil.move(str(meta_path), str(trash / meta_path.name))
        thumb = MAPS / "thumbs" / f"{map_id}.jpg"
        if thumb.exists():
            shutil.move(str(thumb), str(trash / thumb.name))
        maps = scan_maps()
        dungeons = scan_dungeons(maps)
        store.broadcast({"type": "maps", "maps": maps})
        store.broadcast({"type": "dungeons", "dungeons": dungeons})
        if was_current:
            store.broadcast({"type": "map", "id": next_id})
        self._json({"ok": True, "maps": maps,
                    "current": store.state.get("map")})

    def _dungeons_update(self, data: dict) -> None:
        dungeon_id = str(data.get("id") or "").strip().lower()
        if not re.fullmatch(r"[a-z0-9-]{1,60}", dungeon_id or ""):
            self._error(400, "id dungeon non valido")
            return
        path = DUNGEONS / f"{dungeon_id}.json"
        if not path.exists():
            self._error(404, "dungeon inesistente")
            return
        try:
            payload = json.loads(path.read_text("utf-8"))
        except Exception as exc:
            self._error(500, f"manifest illeggibile: {exc}")
            return
        maps = scan_maps()
        by_id = {m["id"]: m for m in maps}
        valid_maps = set(by_id)
        if data.get("title"):
            payload["title"] = str(data.get("title"))[:80]
        if isinstance(data.get("sections"), list):
            sections = []
            seen = set()
            for item in data["sections"][:60]:
                if not isinstance(item, dict):
                    continue
                map_id = str(item.get("map") or "")
                if map_id not in valid_maps or map_id in seen:
                    continue
                label = str(item.get("label") or by_id[map_id]["title"]).strip()[:80]
                seen.add(map_id)
                sections.append({"map": map_id, "label": label or by_id[map_id]["title"],
                                 "order": len(sections) + 1})
            if len(sections) < 2:
                self._error(400, "servono almeno due sezioni valide")
                return
            payload["sections"] = sections
        section_ids = {s.get("map") for s in payload.get("sections") or []}
        if isinstance(data.get("links"), list):
            links = []
            for idx, link in enumerate(data["links"][:120]):
                if not isinstance(link, dict):
                    continue
                src = str(link.get("from") or "")
                dst = str(link.get("to") or "")
                if src not in valid_maps or dst not in valid_maps or src == dst:
                    continue
                if section_ids and (src not in section_ids or dst not in section_ids):
                    continue
                try:
                    x = float(link.get("x"))
                    y = float(link.get("y"))
                    tx = float(link.get("tx"))
                    ty = float(link.get("ty"))
                except (TypeError, ValueError):
                    continue
                links.append({
                    "id": str(link.get("id") or f"l{idx}"),
                    "from": src, "to": dst, "x": x, "y": y, "tx": tx, "ty": ty,
                    "kind": "door" if link.get("kind") == "door" else "stairs",
                    "label": str(link.get("label") or "")[:40],
                })
            payload["links"] = links
        if isinstance(data.get("sections"), list):
            payload["links"] = [
                l for l in payload.get("links") or []
                if l.get("from") in section_ids and l.get("to") in section_ids
            ]
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
        dungeons = scan_dungeons()
        dungeon = next((d for d in dungeons if d["id"] == dungeon_id), None)
        store.broadcast({"type": "dungeons", "dungeons": dungeons})
        self._json({"ok": True, "dungeon": dungeon, "dungeons": dungeons})

    def _dungeons_delete(self, data: dict) -> None:
        dungeon_id = str(data.get("id") or "").strip().lower()
        if not re.fullmatch(r"[a-z0-9-]{1,60}", dungeon_id or ""):
            self._error(400, "id dungeon non valido")
            return
        path = DUNGEONS / f"{dungeon_id}.json"
        if not path.exists():
            self._error(404, "dungeon inesistente")
            return
        path.unlink()
        dungeons = scan_dungeons()
        store.broadcast({"type": "dungeons", "dungeons": dungeons})
        self._json({"ok": True, "dungeons": dungeons})

    def _dungeon_travel(self, data: dict) -> None:
        from_map = str(data.get("fromMap") or "")
        to_map = str(data.get("toMap") or "")
        carry = bool(data.get("carryAllies", True))
        valid = {m["id"]: m for m in scan_maps()}
        if from_map not in valid or to_map not in valid:
            self._error(404, "mappa di partenza o destinazione inesistente")
            return
        if from_map == to_map:
            self._json({"ok": True, "map": to_map, "tokens": {
                "from": store.state["tokens"].get(from_map, []),
                "to": store.state["tokens"].get(to_map, []),
            }})
            return
        target = valid[to_map]
        w = int(target.get("width") or 0)
        h = int(target.get("height") or 0)
        try:
            x = float(data.get("x")) if data.get("x") is not None else (w / 2 if w else 0)
            y = float(data.get("y")) if data.get("y") is not None else (h / 2 if h else 0)
        except (TypeError, ValueError):
            x, y = (w / 2 if w else 0), (h / 2 if h else 0)

        with store.lock:
            old = store.state["tokens"].setdefault(from_map, [])
            allies = [t for t in old if t.get("kind") == "ally"]
            if carry and allies:
                old[:] = [t for t in old if t.get("kind") != "ally"]
                new = store.state["tokens"].setdefault(to_map, [])
                existing = {t.get("id") for t in new}
                count = len(allies)
                for i, token in enumerate(allies):
                    if token.get("id") in existing:
                        continue
                    item = dict(token)
                    if count > 1:
                        angle = (i / count) * math.tau
                        radius = min(80.0, 30.0 + 8.0 * count)
                        nx, ny = x + math.cos(angle) * radius, y + math.sin(angle) * radius
                    else:
                        nx, ny = x, y
                    if w:
                        nx = max(24.0, min(w - 24.0, nx))
                    if h:
                        ny = max(24.0, min(h - 24.0, ny))
                    item["x"], item["y"] = nx, ny
                    new.append(item)
            store.state["map"] = to_map
            from_tokens = [dict(t) for t in store.state["tokens"].get(from_map, [])]
            to_tokens = [dict(t) for t in store.state["tokens"].get(to_map, [])]
        store.mark_dirty()
        store.broadcast({"type": "map", "id": to_map, "source": data.get("source")})
        store.broadcast({"type": "tokens", "mapId": from_map, "tokens": from_tokens,
                         "source": data.get("source")})
        store.broadcast({"type": "tokens", "mapId": to_map, "tokens": to_tokens,
                         "source": data.get("source")})
        self._json({"ok": True, "map": to_map, "tokens": {
            "from": from_tokens, "to": to_tokens,
        }})

    def _tokens(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        action = str(data.get("action") or "")
        if not map_id:
            self._error(400, "mapId mancante")
            return
        with store.lock:
            tokens = store.state["tokens"].setdefault(map_id, [])
            if action == "add":
                tok = data.get("token") if isinstance(data.get("token"), dict) else {}
                kind = tok.get("kind") if tok.get("kind") in ("ally", "enemy", "neutral") else "neutral"
                try:
                    x = float(tok.get("x", 0))
                    y = float(tok.get("y", 0))
                except (TypeError, ValueError):
                    self._error(400, "coordinate non valide")
                    return
                if len(tokens) >= 200:
                    self._error(400, "troppi segnalini")
                    return
                item = {
                    "id": str(tok.get("id") or uuid.uuid4().hex),
                    "kind": kind,
                    "name": str(tok.get("name") or "")[:40],
                    "x": max(-5000.0, min(20000.0, x)),
                    "y": max(-5000.0, min(20000.0, y)),
                }
                tokens.append(item)
            elif action == "move":
                tid = str(data.get("id") or "")
                try:
                    x = float(data.get("x"))
                    y = float(data.get("y"))
                except (TypeError, ValueError):
                    self._error(400, "coordinate non valide")
                    return
                found = next((t for t in tokens if t.get("id") == tid), None)
                if not found:
                    self._error(404, "segnalino inesistente")
                    return
                found["x"] = max(-5000.0, min(20000.0, x))
                found["y"] = max(-5000.0, min(20000.0, y))
            elif action == "delete":
                tid = str(data.get("id") or "")
                tokens[:] = [t for t in tokens if t.get("id") != tid]
            elif action == "rename":
                tid = str(data.get("id") or "")
                found = next((t for t in tokens if t.get("id") == tid), None)
                if found:
                    found["name"] = str(data.get("name") or "")[:40]
            elif action == "clear":
                tokens.clear()
            else:
                self._error(400, "azione segnalini sconosciuta")
                return
            payload = [dict(t) for t in tokens]
        store.mark_dirty()
        store.broadcast({"type": "tokens", "mapId": map_id, "tokens": payload,
                         "source": data.get("source")})
        self._json({"ok": True, "tokens": payload})

    def _options(self, data: dict) -> None:
        changed = {}
        with store.lock:
            if "grid" in data:
                store.state["gridVisible"] = bool(data.get("grid"))
                changed["grid"] = store.state["gridVisible"]
            if "tableMode" in data:
                store.state["tableMode"] = bool(data.get("tableMode"))
                changed["tableMode"] = store.state["tableMode"]
            if "tablePx" in data:
                try:
                    value = int(data.get("tablePx"))
                except (TypeError, ValueError):
                    value = store.state.get("tablePx", 70)
                store.state["tablePx"] = max(30, min(180, value))
                changed["tablePx"] = store.state["tablePx"]
        store.mark_dirty()
        if changed:
            store.broadcast({"type": "options", "source": data.get("source"), **changed})
        self._json({"ok": True, **changed})

    def _views(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        action = str(data.get("action") or "")
        if not map_id:
            self._error(400, "mapId mancante")
            return
        with store.lock:
            views = store.state["views"].setdefault(map_id, [])
            if action == "add":
                try:
                    cx = float(data.get("cx"))
                    cy = float(data.get("cy"))
                    scale = float(data.get("scale") or 1)
                except (TypeError, ValueError):
                    self._error(400, "coordinate vista non valide")
                    return
                name = str(data.get("name") or "").strip()[:40] or f"Vista {len(views) + 1}"
                if len(views) >= 40:
                    self._error(400, "troppe viste su questa mappa")
                    return
                item = {"id": uuid.uuid4().hex[:10], "name": name,
                        "cx": cx, "cy": cy, "scale": max(0.02, min(8.0, scale))}
                views.append(item)
            elif action == "delete":
                vid = str(data.get("id") or "")
                views[:] = [v for v in views if v.get("id") != vid]
            elif action == "clear":
                views.clear()
            else:
                self._error(400, "azione vista sconosciuta")
                return
            payload = [dict(v) for v in views]
        store.mark_dirty()
        store.broadcast({"type": "views", "mapId": map_id, "views": payload,
                         "source": data.get("source")})
        self._json({"ok": True, "views": payload})

    def _focus(self, data: dict) -> None:
        try:
            map_id = str(data.get("mapId") or "")
            cx = float(data.get("cx"))
            cy = float(data.get("cy"))
            scale = float(data.get("scale") or 1)
        except (TypeError, ValueError):
            self._error(400, "focus non valido")
            return
        store.broadcast({"type": "focus", "mapId": map_id, "cx": cx, "cy": cy,
                         "scale": max(0.02, min(8.0, scale)), "source": data.get("source")})
        self._json({"ok": True})

    def _template(self, data: dict) -> None:
        map_id = str(data.get("mapId") or "")
        if not map_id:
            self._error(400, "mapId mancante")
            return
        template = data.get("template")
        if template is None:
            with store.lock:
                store.state["templates"].pop(map_id, None)
            payload = None
        else:
            if not isinstance(template, dict):
                self._error(400, "template non valido")
                return
            kind = str(template.get("type") or "")
            if kind not in ("sphere", "cone", "line"):
                self._error(400, "tipo effetto non valido")
                return
            try:
                x = float(template.get("x"))
                y = float(template.get("y"))
                angle = float(template.get("angle") or 0)
                meters = float(template.get("meters") or 6)
            except (TypeError, ValueError):
                self._error(400, "parametri effetto non validi")
                return
            payload = {"type": kind, "x": x, "y": y,
                       "angle": angle, "meters": max(1.5, min(60.0, meters))}
            with store.lock:
                store.state["templates"][map_id] = payload
        store.mark_dirty()
        store.broadcast({"type": "template", "mapId": map_id, "template": payload,
                         "source": data.get("source")})
        self._json({"ok": True, "template": payload})

    def _blackout(self, data: dict) -> None:
        on = bool(data.get("on"))
        with store.lock:
            store.state["blackout"] = on
        store.mark_dirty()
        store.broadcast({"type": "blackout", "on": on, "source": data.get("source")})
        self._json({"ok": True})

    # -- SSE --------------------------------------------------------------- #
    def _stream_events(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        q = store.subscribe()
        try:
            # snapshot iniziale leggero: il client farà /api/state
            self.wfile.write(b"retry: 1500\n\n")
            self.wfile.write(b"data: {\"type\":\"hello\"}\n\n")
            self.wfile.flush()
            while True:
                try:
                    event = q.get(timeout=20)
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
                    continue
                payload = json.dumps(event, ensure_ascii=False)
                self.wfile.write(f"data: {payload}\n\n".encode("utf-8"))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError, ValueError):
            pass
        finally:
            store.unsubscribe(q)


# --------------------------------------------------------------------------- #
#  Avvio
# --------------------------------------------------------------------------- #
def pick_port(host: str, start: int, tries: int = 20) -> int:
    for port in range(start, start + tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            # Stesso comportamento del server: dopo un riavvio la porta può essere
            # in TIME_WAIT, ma resta riutilizzabile.
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    raise SystemExit(f"Nessuna porta libera tra {start} e {start + tries - 1}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Nebbia — battlemap table locale")
    parser.add_argument("--host", default="127.0.0.1", help="indirizzo di ascolto (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="porta iniziale (default 8765)")
    parser.add_argument("--no-browser", action="store_true", help="non aprire il browser")
    args = parser.parse_args()

    global store, jobs
    store = Store()
    jobs = JobManager(MAPS, store.broadcast)
    port = pick_port(args.host, args.port)
    httpd = ThreadingHTTPServer((args.host, port), Handler)
    httpd.daemon_threads = True
    httpd.allow_reuse_address = True

    shown_host = "127.0.0.1" if args.host in ("0.0.0.0", "::") else args.host
    url = f"http://{shown_host}:{port}/"

    print()
    print("  * NEBBIA - hub della campagna")
    print(f"  > Apri:  {url}")
    print(f"  > Suoni: {url}suoni/")
    print(f"  > Mappe: {MAPS}")
    print("  > Ctrl+C per chiudere (lo stato viene salvato)")
    if args.host in ("0.0.0.0", "::"):
        print("  > In LAN usa l'IP del PC, es. http://192.168.x.x:" + str(port))
    print()

    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever(poll_interval=0.3)
    except KeyboardInterrupt:
        print("\n[nebbia] chiusura...")
    finally:
        store.save()
        httpd.server_close()


store: Store
jobs: JobManager


if __name__ == "__main__":
    main()
