# -*- coding: utf-8 -*-
"""
Nebbia — generazione mappe con ComfyUI/Qwen Image e fallback OpenAI.

Un solo job alla volta verso ComfyUI (la GPU locale è una sola); il job viene
seguito via HTTP, l'immagine salvata in maps/ con sidecar JSON.
"""

from __future__ import annotations

import base64
import io
import json
import os
import queue
import re
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from PIL import Image, ImageEnhance

COMFY_URL = os.environ.get("NEBBIA_COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
OPENAI_KEY = os.environ.get("OPENAI_API_KEY", "").strip()
OPENAI_URL = "https://api.openai.com/v1/images/generations"
DEFAULT_UNET = "qwen-image-2.1-Q4_K_M.gguf"
DEFAULT_CLIP = "qwen3vl_8b_int8_convrot.safetensors"
DEFAULT_VAE = "qwen_image_2.1_vae_bf16.safetensors"
MAX_JOBS = 24


class AIError(Exception):
    pass


# --------------------------------------------------------------------------- #
#  Client ComfyUI                                                            #
# --------------------------------------------------------------------------- #
class Comfy:
    def __init__(self, base: str = COMFY_URL, timeout: float = 20.0):
        self.base = base.rstrip("/")
        self.timeout = timeout

    def _request(self, path: str, payload: dict | None = None, timeout: float | None = None):
        data = None
        headers = {}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = Request(self.base + path, data=data, headers=headers)
        with urlopen(req, timeout=timeout or self.timeout) as res:
            raw = res.read()
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {"raw": raw}

    def stats(self) -> dict:
        return self._request("/system_stats", timeout=3.0)

    def models(self, folder: str) -> list[str]:
        try:
            data = self._request(f"/models/{folder}", timeout=6.0)
            return [str(x) for x in data] if isinstance(data, list) else []
        except Exception:
            return []

    def installed(self) -> dict:
        unets = self.models("unet_gguf")
        clips = self.models("text_encoders")
        vaes = self.models("vae")
        unet = DEFAULT_UNET if DEFAULT_UNET in unets else (next((x for x in unets if x.lower().endswith(".gguf")), ""))
        clip = DEFAULT_CLIP if DEFAULT_CLIP in clips else (next((x for x in clips if "qwen" in x.lower()), ""))
        vae = DEFAULT_VAE if DEFAULT_VAE in vaes else (next((x for x in vaes if "qwen" in x.lower()), ""))
        return {
            "unet": unet, "clip": clip, "vae": vae,
            "unets": unets, "clips": clips, "vaes": vaes,
            "ready": bool(unet and clip and vae),
        }

    def submit(self, workflow: dict) -> str:
        data = self._request("/prompt", {"prompt": workflow, "client_id": "nebbia-" + uuid.uuid4().hex}, timeout=90.0)
        if not isinstance(data, dict):
            raise AIError("risposta ComfyUI non valida")
        if data.get("node_errors"):
            raise AIError("workflow rifiutato: " + json.dumps(data["node_errors"], ensure_ascii=True)[:500])
        pid = data.get("prompt_id")
        if not pid:
            raise AIError("ComfyUI non ha restituito un prompt_id")
        return str(pid)

    def history(self, pid: str) -> dict | None:
        data = self._request(f"/history/{pid}", timeout=10.0)
        return data if isinstance(data, dict) else None

    def queue(self) -> dict:
        data = self._request("/queue", timeout=6.0)
        return data if isinstance(data, dict) else {}

    def logs_text(self) -> str:
        try:
            raw = self._request_raw("/internal/logs", timeout=5.0)
            try:
                data = json.loads(raw)
                return data if isinstance(data, str) else raw
            except Exception:
                return raw
        except Exception:
            return ""

    def _request_raw(self, path: str, timeout: float = 10.0) -> str:
        req = Request(self.base + path)
        with urlopen(req, timeout=timeout) as res:
            return res.read().decode("utf-8", "replace")

    def view(self, image: dict) -> bytes:
        query = urlencode({
            "filename": image.get("filename", ""),
            "subfolder": image.get("subfolder", ""),
            "type": image.get("type", "output"),
        })
        with urlopen(f"{self.base}/view?{query}", timeout=60) as res:
            return res.read()

    def interrupt(self) -> None:
        try:
            self._request("/interrupt", {}, timeout=5.0)
        except Exception:
            pass

    def delete(self, pid: str) -> None:
        try:
            self._request("/queue", {"delete": [pid]}, timeout=5.0)
        except Exception:
            pass


def qwen_workflow(prompt: str, negative: str, width: int, height: int,
                  steps: int, seed: int, installed: dict) -> dict:
    return {
        "1": {"class_type": "UnetLoaderGGUF",
              "inputs": {"unet_name": installed["unet"]}},
        "2": {"class_type": "CLIPLoader",
              "inputs": {"clip_name": installed["clip"], "type": "qwen_image",
                         "device": "default"}},
        "3": {"class_type": "VAELoader",
              "inputs": {"vae_name": installed["vae"]}},
        "4": {"class_type": "TextEncodeQwenImage21",
              "inputs": {"clip": ["2", 0], "prompt": prompt,
                         "negative_prompt": negative, "resolution": 1024,
                         "images": []}},
        "5": {"class_type": "EmptyLatentImage",
              "inputs": {"width": width, "height": height, "batch_size": 1}},
        "6": {"class_type": "KSampler",
              "inputs": {"model": ["1", 0], "positive": ["4", 0], "negative": ["4", 1],
                         "latent_image": ["5", 0], "seed": seed, "steps": steps,
                         "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple",
                         "denoise": 1.0}},
        "7": {"class_type": "VAEDecode",
              "inputs": {"samples": ["6", 0], "vae": ["3", 0]}},
        "8": {"class_type": "SaveImage",
              "inputs": {"images": ["7", 0], "filename_prefix": "nebbia_ai"}},
    }


# --------------------------------------------------------------------------- #
#  Job manager                                                               #
# --------------------------------------------------------------------------- #
@dataclass
class Job:
    id: str
    provider: str
    prompt: str
    negative: str
    width: int
    height: int
    steps: int
    seed: int
    title: str
    status: str = "queued"      # queued | running | done | error | canceled
    created: float = field(default_factory=time.time)
    started: float = 0.0
    finished: float = 0.0
    error: str = ""
    map_id: str = ""
    comfy_id: str = ""
    progress: float = 0.0
    canceled: bool = False

    def public(self, queue_pos: int = 0) -> dict:
        end = self.finished or time.time()
        return {
            "id": self.id, "provider": self.provider, "prompt": self.prompt,
            "negative": self.negative, "width": self.width, "height": self.height,
            "steps": self.steps, "seed": self.seed, "title": self.title,
            "status": self.status, "created": self.created,
            "elapsed": round(end - (self.started or self.created), 1),
            "progress": round(self.progress, 3),
            "error": self.error, "mapId": self.map_id,
            "queuePosition": queue_pos,
        }


class JobManager:
    def __init__(self, maps_dir: Path, broadcast):
        self.maps_dir = maps_dir
        self.broadcast = broadcast
        self.lock = threading.RLock()
        self.jobs: list[Job] = []
        self.q: queue.Queue = queue.Queue()
        self.worker = threading.Thread(target=self._worker, daemon=True)
        self.worker.start()

    # -- API --------------------------------------------------------------- #
    def config(self) -> dict:
        comfy = Comfy()
        ok = False
        error = ""
        installed = {"ready": False}
        try:
            comfy.stats()
            ok = True
            installed = comfy.installed()
        except Exception as exc:
            error = str(exc)
        return {
            "comfy": {
                "url": COMFY_URL, "online": ok, "error": error,
                "models": installed,
            },
            "openai": {"configured": bool(OPENAI_KEY)},
            "defaults": {"width": 1536, "height": 1024, "steps": 20},
        }

    def list(self) -> list[dict]:
        with self.lock:
            queued = [j for j in self.jobs if j.status == "queued"]
            out = []
            for job in sorted(self.jobs, key=lambda j: j.created, reverse=True)[:MAX_JOBS]:
                pos = 0
                if job.status == "queued" and job in queued:
                    pos = queued.index(job) + 1
                out.append(job.public(pos))
            return out

    def get(self, job_id: str) -> dict | None:
        with self.lock:
            job = next((j for j in self.jobs if j.id == job_id), None)
            if not job:
                return None
            pos = 0
            if job.status == "queued":
                queued = [j for j in self.jobs if j.status == "queued"]
                pos = queued.index(job) + 1 if job in queued else 0
            return job.public(pos)

    def submit(self, data: dict) -> dict:
        provider = str(data.get("provider") or "comfy").lower()
        if provider not in ("comfy", "openai"):
            raise AIError("provider non valido")
        if provider == "openai" and not OPENAI_KEY:
            raise AIError("OPENAI_API_KEY non impostata")
        prompt = str(data.get("prompt") or "").strip()
        if len(prompt) < 12:
            raise AIError("prompt troppo corto")
        if len(prompt) > 5000:
            raise AIError("prompt troppo lungo (max 5000 caratteri)")
        negative = str(data.get("negative") or "").strip()[:2000]
        try:
            width = int(data.get("width") or 1536)
            height = int(data.get("height") or 1024)
            steps = int(data.get("steps") or 20)
            seed = int(data.get("seed") or 0)
        except (TypeError, ValueError):
            raise AIError("parametri numerici non validi")
        width = max(512, min(2048, width // 32 * 32))
        height = max(512, min(2048, height // 32 * 32))
        steps = max(1, min(60, steps))
        if seed <= 0:
            seed = int.from_bytes(os.urandom(4), "little")
        title = str(data.get("title") or "").strip()[:80] or "Mappa AI"

        job = Job(
            id=uuid.uuid4().hex[:12], provider=provider, prompt=prompt,
            negative=negative, width=width, height=height, steps=steps,
            seed=seed, title=title,
        )
        with self.lock:
            self.jobs.append(job)
            if len(self.jobs) > MAX_JOBS * 2:
                done = [j for j in self.jobs if j.status in ("done", "error", "canceled")]
                for old in done[:len(self.jobs) - MAX_JOBS]:
                    self.jobs.remove(old)
        self.q.put(job.id)
        self.broadcast({"type": "gen", "job": job.public()})
        return job.public()

    def cancel(self, job_id: str) -> dict:
        with self.lock:
            job = next((j for j in self.jobs if j.id == job_id), None)
            if not job:
                raise AIError("job inesistente")
            job.canceled = True
            if job.status == "queued":
                job.status = "canceled"
                job.finished = time.time()
            comfy_id = job.comfy_id
        if comfy_id:
            comfy = Comfy()
            comfy.interrupt()
            comfy.delete(comfy_id)
        self.broadcast({"type": "gen", "job": self.get(job_id) or {}})
        return self.get(job_id) or {}

    # -- worker ------------------------------------------------------------ #
    def _worker(self) -> None:
        while True:
            job_id = self.q.get()
            with self.lock:
                job = next((j for j in self.jobs if j.id == job_id), None)
            if not job or job.canceled or job.status != "queued":
                continue
            job.status = "running"
            job.started = time.time()
            self.broadcast({"type": "gen", "job": job.public()})
            try:
                if job.provider == "comfy":
                    self._run_comfy(job)
                else:
                    self._run_openai(job)
                if job.canceled:
                    job.status = "canceled"
                elif job.map_id:
                    job.status = "done"
                else:
                    job.status = "error"
                    job.error = job.error or "nessuna immagine prodotta"
            except Exception as exc:
                job.status = "canceled" if job.canceled else "error"
                job.error = str(exc)[:800]
                print(f"[nebbia-ai] job {job.id}: {exc}")
            finally:
                job.finished = time.time()
                self.broadcast({"type": "gen", "job": job.public()})

    def _run_comfy(self, job: Job) -> None:
        comfy = Comfy()
        installed = comfy.installed()
        if not installed.get("ready"):
            raise AIError("modelli Qwen non trovati in ComfyUI")
        workflow = qwen_workflow(job.prompt, job.negative, job.width, job.height,
                                 job.steps, job.seed, installed)
        pid = comfy.submit(workflow)
        job.comfy_id = pid
        print(f"[nebbia-ai] comfy prompt {pid} ({job.width}x{job.height}, {job.steps} step)")
        try:
            baseline = len(comfy.logs_text())
        except Exception:
            baseline = 0
        last_log_poll = 0.0
        deadline = time.time() + 45 * 60
        while time.time() < deadline:
            if job.canceled:
                comfy.interrupt()
                comfy.delete(pid)
                return
            if time.time() - last_log_poll > 2.5:
                last_log_poll = time.time()
                try:
                    text = comfy.logs_text()
                    chunk = text[baseline:] if baseline and len(text) >= baseline else text[-6000:]
                    found = re.findall(r"(\d+)\s*/\s*(\d+)", chunk)
                    if found:
                        done, total = (int(v) for v in found[-1])
                        if total == job.steps and 0 < done <= total:
                            job.progress = min(0.99, done / total)
                except Exception:
                    pass
            hist = comfy.history(pid)
            if hist and pid in hist:
                entry = hist[pid]
                status = (entry.get("status") or {}).get("status_str")
                if status == "error":
                    raise AIError("ComfyUI ha riportato un errore di esecuzione")
                outputs = entry.get("outputs") or {}
                images = []
                for node in outputs.values():
                    images.extend(node.get("images") or [])
                if not images:
                    raise AIError("ComfyUI non ha prodotto immagini")
                raw = comfy.view(images[0])
                job.progress = 1.0
                self._save_image(job, raw)
                return
            time.sleep(1.5)
        raise AIError("timeout: la generazione locale ha superato 45 minuti")

    def _run_openai(self, job: Job) -> None:
        payload = {
            "model": "gpt-image-1",
            "prompt": job.prompt,
            "size": f"{job.width}x{job.height}",
            "quality": "medium",
            "n": 1,
        }
        req = Request(OPENAI_URL, data=json.dumps(payload).encode("utf-8"), headers={
            "Authorization": f"Bearer {OPENAI_KEY}",
            "Content-Type": "application/json",
        })
        with urlopen(req, timeout=300) as res:
            data = json.loads(res.read().decode("utf-8"))
        item = (data.get("data") or [{}])[0]
        if item.get("b64_json"):
            raw = base64.b64decode(item["b64_json"])
        elif item.get("url"):
            with urlopen(item["url"], timeout=120) as res:
                raw = res.read()
        else:
            raise AIError("OpenAI non ha restituito un'immagine")
        if job.canceled:
            return
        self._save_image(job, raw)

    def _save_image(self, job: Job, raw: bytes) -> None:
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        # Qwen tende a produrre interni molto cupi: alzo leggermente l'esposizione
        img = ImageEnhance.Brightness(img).enhance(1.10)
        img = ImageEnhance.Contrast(img).enhance(1.03)
        slug = re.sub(r"[^a-z0-9]+", "-", job.title.lower()).strip("-")[:40] or "mappa-ai"
        name = f"ai-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{slug}"
        target = self.maps_dir / f"{name}.webp"
        n = 2
        while target.exists():
            target = self.maps_dir / f"{name}-{n}.webp"
            n += 1
        name = target.stem
        thumbs = self.maps_dir / "thumbs"
        thumbs.mkdir(parents=True, exist_ok=True)
        img.save(target, "WEBP", quality=92, method=6)
        thumb = img.copy()
        thumb.thumbnail((420, 420), Image.LANCZOS)
        thumb.save(thumbs / f"{name}.jpg", "JPEG", quality=86, optimize=True)
        meta = {
            "title": job.title,
            "subtitle": "Generata con " + ("Qwen Image 2.1" if job.provider == "comfy" else "OpenAI"),
            "theme": "ai",
            "order": 60,
            "notes": job.prompt[:1000],
            "grid": {"px": 70, "offsetX": 0, "offsetY": 0, "feet": 5},
            "rooms": [], "doors": [], "lights": [],
            "image": target.name,
            "thumb": f"thumbs/{name}.jpg",
            "ai": {
                "provider": job.provider,
                "model": "qwen-image-2.1-Q4_K_M" if job.provider == "comfy" else "gpt-image-1",
                "prompt": job.prompt,
                "negative": job.negative,
                "width": job.width, "height": job.height,
                "steps": job.steps, "seed": job.seed,
                "created": datetime.now().isoformat(timespec="seconds"),
            },
        }
        (self.maps_dir / f"{name}.json").write_text(
            json.dumps(meta, ensure_ascii=False, indent=2), "utf-8")
        job.map_id = name
        print(f"[nebbia-ai] salvata {target.name}")
