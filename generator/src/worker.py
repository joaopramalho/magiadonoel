import contextlib
import logging
import re
import subprocess
import sys
import threading
import time
from urllib.parse import urlparse

import httpx
from pydantic import ValidationError

from .config import Order, Review
from .pipeline import generate
from .storage import digest, locked, purge

logger = logging.getLogger(__name__)


def client(cfg):
    url = urlparse(cfg.cloudflare_api_url)
    if (
        (
            url.scheme != "https"
            and not (
                url.scheme == "http"
                and url.hostname in ("localhost", "127.0.0.1", "::1")
            )
        )
        or url.username
        or url.password
        or not url.hostname
        or url.query
        or url.fragment
    ):
        raise Review("cloud_url")
    token = cfg.generator_token.get_secret_value()
    if len(token) < 32:
        raise Review("generator_token")
    return httpx.Client(
        base_url=cfg.cloudflare_api_url.rstrip("/") + "/api/internal/jobs/",
        timeout=90,
        headers={
            "Authorization": "Bearer " + token,
            "X-Generator-Id": cfg.generator_id,
        },
    )


@contextlib.contextmanager
def awake():
    process = (
        subprocess.Popen(
            ["/usr/bin/caffeinate", "-i", "-w", str(__import__("os").getpid())]
        )
        if sys.platform == "darwin"
        else None
    )
    try:
        yield
    finally:
        if process:
            process.terminate()
            process.wait()


class Job:
    def __init__(self, http, job):
        self.http = http
        self.id = job["id"]
        self.headers = {"X-Lease": job["lease"]}
        self.metrics = {}
        self.lost = threading.Event()
        self.stop = threading.Event()
        self.guard_time = time.monotonic()

    def guard(self):
        if self.lost.is_set() or time.monotonic() - self.guard_time > 100:
            raise RuntimeError("lease")

    def post(self, action, **payload):
        response = self.http.post(
            self.id + "/" + action, headers=self.headers, json=payload, timeout=15
        )
        if response.status_code == 409:
            self.lost.set()
        response.raise_for_status()

    def heartbeat(self):
        while not self.stop.wait(25):
            try:
                self.post("heartbeat")
                self.guard_time = time.monotonic()
            except httpx.HTTPError:
                if self.lost.is_set():
                    break

    def progress(self, stage, metrics, external_id=None):
        self.guard()
        self.metrics = metrics
        self.post("progress", stage=stage, metrics=metrics, external_id=external_id)

    def restore(self, key, path):
        self.guard()
        with self.http.stream(
            "GET", self.id + "/cache/" + key, headers=self.headers
        ) as response:
            if response.status_code == 404:
                return False
            response.raise_for_status()
            with path.open("wb") as file:
                for chunk in response.iter_bytes(65536):
                    if file.tell() + len(chunk) > 95000000:
                        raise Review("size")
                    file.write(chunk)
        return True

    def ensure(self, key, path):
        self.guard()
        response = self.http.head(self.id + "/cache/" + key, headers=self.headers)
        if response.status_code == 404:
            self.store(key, path)
        else:
            response.raise_for_status()

    def store(self, key, path):
        self.guard()
        route = "cache/" + key if key else "file"
        headers = {
            **self.headers,
            "Content-Length": str(path.stat().st_size),
            "X-SHA256": digest(path.read_bytes()),
        }
        with path.open("rb") as stream:
            self.http.put(
                self.id + "/" + route, headers=headers, content=stream
            ).raise_for_status()


def once(cfg, http):
    job = http.post("claim").raise_for_status().json()["job"]
    if not job:
        return False
    task = Job(http, job)
    thread = threading.Thread(target=task.heartbeat, daemon=True)
    thread.start()
    try:
        order = Order.model_validate(job["order"])
        if order.order_id != task.id:
            raise Review("invalid")
        with awake():
            path, stats = generate(cfg, order, task)
            task.store(None, path)
            task.post("complete", metrics=stats)
        logger.info("Vídeo entregue")
    except Exception as exc:  # noqa: BLE001 - Report only sanitized job failure codes.
        manual = isinstance(exc, (Review, ValidationError))
        reason = (
            "invalid"
            if isinstance(exc, ValidationError)
            else "network"
            if isinstance(exc, httpx.HTTPError)
            else "media"
        )
        if isinstance(exc, Review) and re.fullmatch("[a-z_]{1,40}", str(exc)):
            reason = str(exc)
        logger.warning("Geração interrompida (%s)", reason)
        if not task.lost.is_set():
            task.post("fail", manual=manual, reason=reason, metrics=task.metrics)
    finally:
        task.stop.set()
        thread.join(16)
    return True


def serve(cfg, single=False):
    cfg.check_paid()
    delay = cfg.poll_interval_seconds
    cleanup = 0
    with client(cfg) as http:
        while True:
            try:
                if time.time() >= cleanup:
                    with locked(cfg.state / "cache"):
                        purge(cfg)
                    cleanup = time.time() + 3600
                active = once(cfg, http)
                if single:
                    return
                delay = cfg.poll_interval_seconds if active else min(45, delay * 1.5)
            except httpx.HTTPError:
                if single:
                    raise
                logger.warning("Fila indisponível. Verifique rede e autenticação.")
                delay = min(45, delay * 2)
            time.sleep(delay)
