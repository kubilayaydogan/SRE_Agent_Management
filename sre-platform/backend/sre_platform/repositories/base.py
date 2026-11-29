"""Ortak repository yardımcıları: sayfalama, beyaz listeli sıralama, tam metin araması, hata tipleri."""
from __future__ import annotations

import re as _re

from airlab_agent.errors import UserError

from dataclasses import dataclass
from typing import Any, Generic, TypeVar

from sqlalchemy import ColumnElement, Select, func, literal_column, select
from sqlalchemy.ext.asyncio import AsyncSession

T = TypeVar("T")
MAX_PAGE_SIZE = 200


class NotFound(LookupError):
    pass


class Conflict(RuntimeError):
    pass


class InvalidTransition(ValueError):
    pass


@dataclass
class Page(Generic[T]):
    items: list[T]
    total: int
    page: int
    size: int

    # Toplam sayfa sayısını hesaplar.
    @property
    def pages(self) -> int:
        return (self.total + self.size - 1) // self.size if self.size else 0


# Sorguya yalnız izinli alanlarla sıralama uygular.
def order_by(stmt: Select, sort: str | None, allowed: dict[str, Any], default: str) -> Select:
    """`sort` = "alan" veya "-alan" (azalan). Yalnız `allowed` içindeki alanlar; aksi halde ValueError."""
    key = (sort or default).strip()
    desc = key.startswith("-")
    name = key.lstrip("-+")
    if name not in allowed:
        raise UserError(f"geçersiz sıralama alanı: {name} (izinli: {', '.join(sorted(allowed))})")
    col = allowed[name]
    return stmt.order_by(col.desc().nulls_last() if desc else col.asc().nulls_last())


# Sorguyu sayfalar ve toplam kayıt sayısıyla birlikte döner.
async def paginate(s: AsyncSession, stmt: Select, page: int, size: int, *, scalars: bool = True) -> Page:
    page, size = max(1, page), max(1, min(size, MAX_PAGE_SIZE))
    total = (await s.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    res = await s.execute(stmt.limit(size).offset((page - 1) * size))
    return Page(list(res.scalars().all() if scalars else res.all()), total, page, size)


# Kullanıcı metnini Türkçe ve simple birleşik güvenli tsquery ifadesine çevirir.
def ts_query(q: str) -> ColumnElement:
    """Kullanıcı metnini güvenli tsquery'ye çevirir (websearch sözdizimi; SQL enjeksiyonu yok — bağlı parametre)."""
    return func.websearch_to_tsquery(literal_column("'turkish'::regconfig"), q).op("||")(
        func.websearch_to_tsquery(literal_column("'simple'::regconfig"), q))


# Full-text arama eşleşme koşulunu üretir.
def ts_match(tsv_col, q: str) -> ColumnElement:
    return tsv_col.op("@@")(ts_query(q))


# Full-text arama sıralama skorunu üretir.
def ts_rank(tsv_col, q: str) -> ColumnElement:
    return func.ts_rank_cd(tsv_col, ts_query(q))

_DANISMA_ID = _re.compile(r"^\s*(?:DNS-)([0-9A-Fa-f]{4,8})\s*$|^\s*([0-9A-Fa-f]{8})\s*$")


# Arama metni bir Danışma ID ise (DNS-3C3C34C8 ya da 8 hex karakter) kimlik önekini döner.
def danisma_prefix(q: str | None) -> str | None:
    """Danışma ID, danışma kimliğinin (UUID) ilk 8 hex karakteridir (ön yüz: `DNS-` + büyük harf). Eşleşme önek
    üzerinden yapılır; `DNS-` ile yazıldığında en az 4 karakter yeter."""
    m = _DANISMA_ID.match(q or "")
    return (m.group(1) or m.group(2)).lower() if m else None

_INCELEME_ID = _re.compile(r"^\s*(MNL|PRD|SGK)-([0-9A-Fa-f]{4,8})\s*$", _re.I)
_INCELEME_TRIGGER = {"MNL": "manual", "PRD": "scheduled", "SGK": "watch"}


# Arama metni danışma dışı bir inceleme ID'si ise (MNL-/PRD-/SGK- + hex) (trigger, kimlik öneki) döner.
def inceleme_prefix(q: str | None) -> tuple[str, str] | None:
    """Danışma dışı incelemelerin ID'si: kaynağa göre önek (MNL manuel inceleme, PRD periyodik inceleme, SGK sağlık
    kontrolü) + inceleme kimliğinin (UUID) ilk 8 hex karakteri. En az 4 karakter yeter."""
    m = _INCELEME_ID.match(q or "")
    return (_INCELEME_TRIGGER[m.group(1).upper()], m.group(2).lower()) if m else None
