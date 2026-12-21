import fcntl
import hashlib
import json
import os
import shutil
import sqlite3
import time
from contextlib import contextmanager

from .config import Review


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(*fields):
    return digest(json.dumps(fields, ensure_ascii=False, sort_keys=True).encode())


@contextmanager
def locked(root):
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".lock").open("a") as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        yield


class Ledger:
    """One durable intent before each POST. Ambiguous results never replay silently."""

    def __init__(self, cfg, order_id):
        self.cfg = cfg
        self.order = order_id
        self.db = sqlite3.connect(cfg.state / "cache" / "usage.db")
        self.db.execute("""CREATE TABLE IF NOT EXISTS spend(
            id INTEGER PRIMARY KEY, ts REAL, oid TEXT, key TEXT, chars INTEGER, seconds REAL, usd REAL,
            status TEXT, external TEXT)""")
        self.hits = self.misses = 0
        self.extra = 0
        self.guard = lambda: None

    def stats(self):
        chars, sec, usd, n = self.db.execute(
            "SELECT coalesce(sum(chars),0),coalesce(sum(seconds),0),coalesce(sum(usd),0),count(*) FROM spend WHERE oid=?",
            (self.order,),
        ).fetchone()
        return {
            "chars": chars,
            "seconds": sec,
            "usd": round(usd, 6),
            "brl": round(usd * self.cfg.brl_per_usd, 4),
            "calls": n + self.extra,
            "hits": self.hits,
            "misses": self.misses,
        }

    def reserve(self, key, chars=0, seconds=0):
        self.guard()
        s = self.cfg
        s.check_paid()
        if s.mock or (seconds and not s.enable_lipsync):
            raise Review("paid_disabled")
        cost = chars * s.usd_per_1000_chars / 1000 + seconds * s.usd_per_sync_second
        # Reserve the maximum per intro, even when the estimate is lower.
        if seconds and s.lipsync_provider == "varg":
            cost = s.varg_max_credits / 100
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            prev = self.db.execute(
                "SELECT status,external,id FROM spend WHERE key=? ORDER BY id DESC LIMIT 1",
                (key,),
            ).fetchone()
            if prev and prev[0] == "started":
                if prev[1]:
                    return prev[2], prev[1]
                raise Review("uncertain")
            retries = self.db.execute(
                "SELECT count(*) FROM spend WHERE oid=? AND key=?", (self.order, key)
            ).fetchone()[0]
            daily = self.db.execute(
                "SELECT coalesce(sum(usd),0) FROM spend WHERE ts>?",
                (time.time() - 86400,),
            ).fetchone()[0]
            if retries > s.max_paid_retries:
                raise Review("retry_limit")
            if (
                self.stats()["usd"] + cost > s.max_cost_per_order_usd
                or daily + cost > s.max_daily_cost_usd
            ):
                raise Review("budget")
            row = self.db.execute(
                "INSERT INTO spend(ts,oid,key,chars,seconds,usd,status) VALUES(?,?,?,?,?,?,'started')",
                (time.time(), self.order, key, chars, seconds, cost),
            )
            return row.lastrowid, None

    def release_unsubmitted(self, row):
        with self.db:
            self.db.execute(
                "DELETE FROM spend WHERE id=? AND oid=? AND status='started' AND external IS NULL",
                (row, self.order),
            )

    def set(self, row, status, external=None):
        with self.db:
            self.db.execute(
                "UPDATE spend SET status=?,external=coalesce(?,external) WHERE id=?",
                (status, external, row),
            )


def purge(cfg):
    cutoff = time.time() - cfg.retention_days * 86400
    for base in ("cache", "temp", "output"):
        root = cfg.state / base
        root.mkdir(parents=True, exist_ok=True)
        for f in root.iterdir():
            if f.name in (".lock", "usage.db", "usage.db-journal"):
                continue
            if base == "temp" and f.is_dir() and f.name.startswith("job-"):
                shutil.rmtree(f)
            elif f.is_file() and f.stat().st_mtime < cutoff:
                f.unlink()
            elif f.is_dir() and base == "cache":
                for item in f.glob("*"):
                    if item.is_file() and item.stat().st_mtime < cutoff:
                        item.unlink()
    if (cfg.state / "cache/usage.db").exists():
        db = sqlite3.connect(cfg.state / "cache/usage.db")
        with db:
            db.execute("DELETE FROM spend WHERE ts<?", (cutoff,))
        db.close()


class Cache:
    def __init__(self, ledger, remote):
        self.ledger = ledger
        self.remote = remote
        self.root = ledger.cfg.state / "cache"

    def fetch(self, name, check, create):
        dest = self.root / name
        dest.parent.mkdir(exist_ok=True)
        part = dest.with_suffix(".partial" + dest.suffix)

        def valid(path):
            try:
                check(path)
                return True
            except (TypeError, ValueError, RuntimeError, Review, KeyError, OSError):
                return False

        if dest.exists() and valid(dest):
            if self.remote:
                self.remote.ensure(name, dest)
            self.ledger.hits += 1
            return dest
        if self.remote and self.remote.restore(name, part) and valid(part):
            os.replace(part, dest)
            self.ledger.hits += 1
            return dest
        self.ledger.misses += 1
        row = create(part)
        check(part)
        os.replace(part, dest)
        if row:
            self.ledger.set(row, "done")
        if self.remote:
            self.remote.store(name, dest)
        return dest
