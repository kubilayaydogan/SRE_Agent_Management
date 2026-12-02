"""Retrieval'ın Search aşamasında veritabanına gönderilen SQL komutlarını yakalar (Agent Memory › Memory Retrieval).

Komutlar elle yazılmış bir özet değildir: SQLAlchemy'nin sürücüye gönderdiği metindir. Yalnız komut şablonu
kaydedilir; parametre DEĞERLERİ kaydedilmez (kullanıcı kimliği, arama terimi vb. `%(ad)s` yer tutucusu olarak kalır).

Dinleyici engine başına bir kez kurulur ve yalnız `capture()` bloğu içindeyken kayıt yapar; blok dışında maliyeti
bir contextvar okumasıdır. Yakalama hatası sorguyu etkilemez.
"""
from __future__ import annotations

import contextvars
import re
import time
from contextlib import contextmanager
from typing import Any, Iterator

from sqlalchemy import event

from airlab_agent.redact import redact_text

MAX_STATEMENTS = 40
MAX_SQL_CHARS = 6000
_CAP: contextvars.ContextVar[list[dict[str, Any]] | None] = contextvars.ContextVar("memory_sql_capture", default=None)
_INSTALLED: set[int] = set()
_WS = re.compile(r"\s+")


# Komut gönderilmeden önce başlangıç zamanını bağlama yazar.
def _before(conn, cursor, statement, parameters, context, executemany) -> None:
    if _CAP.get() is not None and context is not None:
        context._sre_sql_t0 = time.perf_counter()


# Komut tamamlanınca şablonu, süresini ve satır sayısını yakalama listesine ekler.
def _after(conn, cursor, statement, parameters, context, executemany) -> None:
    cap = _CAP.get()
    if cap is None:
        return
    try:
        if len(cap) >= MAX_STATEMENTS:
            cap[-1]["dropped"] = cap[-1].get("dropped", 0) + 1
            return
        sql = redact_text(_WS.sub(" ", str(statement)).strip())
        row: dict[str, Any] = {"sql": sql if len(sql) <= MAX_SQL_CHARS else sql[:MAX_SQL_CHARS] + " …"}
        t0 = getattr(context, "_sre_sql_t0", None)
        if t0 is not None:
            row["duration_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        n = getattr(cursor, "rowcount", -1)
        if isinstance(n, int) and n >= 0:
            row["rows"] = n
        cap.append(row)
    except Exception:  # noqa: BLE001 — gözlem; sorguyu bozmaz
        pass


# Oturum fabrikasının engine'ine dinleyicileri bir kez kurar.
def install(sm) -> bool:
    """`sm`: async_sessionmaker. Engine bulunamazsa False döner (yakalama boş kalır)."""
    try:
        bind = sm.kw.get("bind")
        eng = getattr(bind, "sync_engine", bind)
        if eng is None:
            return False
        if id(eng) not in _INSTALLED:
            event.listen(eng, "before_cursor_execute", _before)
            event.listen(eng, "after_cursor_execute", _after)
            _INSTALLED.add(id(eng))
        return True
    except Exception:  # noqa: BLE001
        return False


# Blok süresince gönderilen SQL komutlarını toplar.
@contextmanager
def capture() -> Iterator[list[dict[str, Any]]]:
    rows: list[dict[str, Any]] = []
    token = _CAP.set(rows)
    try:
        yield rows
    finally:
        _CAP.reset(token)
