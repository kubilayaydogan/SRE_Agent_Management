"""Kimlik eşleştirme: bir sorunun ürettiği kimlikleri (Danışma, sohbet turu, analiz çalıştırması, inceleme) birbirine
bağlar. Kaynak `agent_trace_runs` tablosudur (parent_run_id, conversation_id, investigation_id); yeni kayıt tutulmaz.

`family`  : run_id filtresi olan listelerde kullanılır. Kullanıcı hangi kimliği yazarsa yazsın (chat-…, rep-…,
            DNS-…, MNL-…, conv-…) aynı işe ait tüm çalıştırmaların kayıtları gelir.
`lookup`  : tek arama kutusu. Kimliğin ne olduğunu ve bağlı kimlikleri döner.
"""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import String, cast, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import AgentTraceRun as T
from ..db.models import Conversation, Investigation, Trigger
from ..repositories.base import danisma_prefix, inceleme_prefix

MAX_RUNS = 200
_PREFIX = {"manual": "MNL", "scheduled": "PRD", "watch": "SGK"}
KIND_LABEL = {"conversation": "Danışma", "chat_turn": "Sohbet turu", "analysis": "Analiz çalıştırması",
              "custom_agent": "Agent çalıştırması", "investigation": "İnceleme", "unknown": "Bilinmeyen kimlik"}


Viewer = tuple[Any, bool]                       # (user_id, admin mi)


# Arayanın görebildiği çalıştırmalar: sohbet turunu yalnız sahibi (ve admin) görür; analiz ekip genelidir.
def _vis(viewer: Viewer | None):
    """Agent Trace'teki görünürlük kuralının aynısı. `viewer` yoksa en dar kural uygulanır (sohbet turu yok).
    Eşleştirme yalnız arayanın görebildiği çalıştırmalar üzerinden yürür; böylece başkasının sohbet turunun
    kimliğiyle arayan biri, o tura bağlı analizi bulamaz."""
    uid, admin = viewer if viewer else (None, False)
    if admin:
        return true()
    mine = (cast(T.user_id, String) == str(uid)) if uid is not None else ~true()
    return or_(T.kind != "chat_turn", mine) & or_(T.agent_mode.is_(None), T.agent_mode != "chat", mine)


def _short(uid: Any) -> str:
    return str(uid).replace("-", "")[:8].upper()


# İncelemenin kullanıcıya gösterilen ID'sini üretir (ön yüzdeki incelemeId ile aynı kural).
def investigation_display_id(inv: Investigation) -> str:
    trig = getattr(inv.trigger, "value", str(inv.trigger)).lower()
    if trig in _PREFIX:
        return f"{_PREFIX[trig]}-{_short(inv.id)}"
    return f"DNS-{_short(inv.conversation_id)}" if inv.conversation_id else str(inv.id)


# `inv:<uuid>` ya da çıplak UUID ise UUID'yi döner; değilse None.
def _uuid_of(key: str) -> uuid.UUID | None:
    v = key[4:] if key.lower().startswith("inv:") else key
    try:
        return uuid.UUID(v.strip())
    except (ValueError, AttributeError):
        return None


# Yazılan kimliğin doğrudan işaret ettiği kayıtları bulur: (tür, danışma, incelemeler, çalıştırmalar).
async def _seeds(s: AsyncSession, key: str, viewer: Viewer | None
                 ) -> tuple[str, Conversation | None, list[Investigation], list[T]]:
    conv: Conversation | None = None
    invs: list[Investigation] = []
    vis = _vis(viewer)
    uid, admin = viewer if viewer else (None, False)
    runs = list((await s.execute(select(T).where(or_(T.run_id == key, T.platform_run_id == key), vis)
                                 .limit(MAX_RUNS))).scalars())
    if runs:
        exact = next((r for r in runs if r.run_id == key), runs[0])
        return exact.kind, None, [], runs
    inv = (await s.execute(select(Investigation).where(Investigation.run_id == key))).scalar_one_or_none()
    full = _uuid_of(key)                                 # inv:<uuid> (Agent Memory, RCA) ya da çıplak UUID
    if inv is None and full is not None:
        inv = (await s.execute(select(Investigation).where(Investigation.id == full))).scalar_one_or_none()
        if inv is None and not key.lower().startswith("inv:"):
            conv = (await s.execute(select(Conversation).where(Conversation.id == full))).scalar_one_or_none()
    own = None if inv or conv else inceleme_prefix(key)
    if own:
        inv = (await s.execute(select(Investigation).where(
            Investigation.trigger == Trigger(own[0]), cast(Investigation.id, String).like(own[1] + "%"))
            .order_by(Investigation.created_at.desc()).limit(1))).scalar_one_or_none()
    if inv:
        runs = list((await s.execute(select(T).where(T.investigation_id == inv.id, vis).limit(MAX_RUNS))).scalars())
        return "investigation", None, [inv], runs
    if conv is None:
        conv = (await s.execute(select(Conversation).where(Conversation.thread_id == key))).scalar_one_or_none()
    pre = None if conv else danisma_prefix(key)
    if pre:
        conv = (await s.execute(select(Conversation).where(cast(Conversation.id, String).like(pre + "%"))
                                .order_by(Conversation.created_at.desc()).limit(1))).scalar_one_or_none()
    if conv and not (admin or (uid is not None and str(conv.user_id) == str(uid))):
        conv = None                                      # başkasının danışması: yok sayılır
    if conv:
        runs = list((await s.execute(select(T).where(T.conversation_id == conv.id, vis)
                                     .order_by(T.started_at.desc()).limit(MAX_RUNS))).scalars())
        return "conversation", conv, invs, runs
    return "unknown", None, [], []


# Verilen çalıştırmaların üst ve alt çalıştırmalarını ekler (aynı sorunun tamamı).
async def _expand(s: AsyncSession, runs: list[T], viewer: Viewer | None) -> list[T]:
    vis = _vis(viewer)
    seen: dict[str, T] = {r.run_id: r for r in runs}
    frontier = list(runs)
    for _ in range(6):                                   # yukarı: kök çalıştırmaya kadar
        want = {r.parent_run_id for r in frontier if r.parent_run_id and r.parent_run_id not in seen}
        if not want:
            break
        frontier = list((await s.execute(select(T).where(T.run_id.in_(want), vis))).scalars())
        seen.update({r.run_id: r for r in frontier})
    frontier = list(seen.values())
    for _ in range(6):                                   # aşağı: alt çalıştırmalar
        if not frontier or len(seen) >= MAX_RUNS:
            break
        kids = list((await s.execute(select(T).where(T.parent_run_id.in_([r.run_id for r in frontier]), vis)
                                     .limit(MAX_RUNS))).scalars())
        frontier = [k for k in kids if k.run_id not in seen]
        seen.update({r.run_id: r for r in frontier})
    return sorted(seen.values(), key=lambda r: (r.started_at, r.run_id))


# Kimlikle aynı işe ait tüm run_id'leri döner; her zaman yazılan değeri de içerir.
async def family(s: AsyncSession, key: str | None, viewer: Viewer | None = None) -> list[str]:
    """Liste filtreleri için `run_id IN (…)` değerlerini üretir. `viewer` = (user_id, admin mi); verilmezse en dar
    görünürlük uygulanır. Arayanın göremediği bir çalıştırma üzerinden bağlantı kurulmaz."""
    k = (key or "").strip()
    if not k:
        return []
    _, _, invs, runs = await _seeds(s, k, viewer)
    runs = await _expand(s, runs, viewer)
    ids = {k} | {r.run_id for r in runs} | {r.platform_run_id for r in runs if r.platform_run_id}
    ids |= {i.run_id for i in invs}
    inv_ids = {r.investigation_id for r in runs if r.investigation_id}
    if inv_ids:
        ids |= set((await s.execute(select(Investigation.run_id).where(Investigation.id.in_(inv_ids)))).scalars())
    return sorted(ids)


# Tek arama kutusu: kimliğin türü ve bağlı kimlikler. `visible`: çağıranın trace görünürlük koşulu.
async def lookup(s: AsyncSession, key: str, viewer: Viewer) -> dict[str, Any]:
    k = (key or "").strip()
    user_id, admin = viewer
    kind, conv, invs, runs = await _seeds(s, k, viewer)
    runs = await _expand(s, runs, viewer)
    if kind != "unknown" and not runs and not invs and conv is None:
        kind = "unknown"
    conv_ids = {r.conversation_id for r in runs if r.conversation_id} | ({conv.id} if conv else set())
    convs = list((await s.execute(select(Conversation).where(Conversation.id.in_(conv_ids)))).scalars()) if conv_ids else []
    convs = [c for c in convs if admin or str(c.user_id) == str(user_id)]
    inv_ids = {r.investigation_id for r in runs if r.investigation_id} | {i.id for i in invs}
    invs = list((await s.execute(select(Investigation).where(Investigation.id.in_(inv_ids))
                                 .order_by(Investigation.created_at))).scalars()) if inv_ids else []
    return {
        "query": k, "kind": kind, "label": KIND_LABEL.get(kind, kind),
        "conversations": [{"id": str(c.id), "display_id": f"DNS-{_short(c.id)}", "title": c.title,
                           "thread_id": c.thread_id} for c in convs],
        "investigations": [{"id": str(i.id), "display_id": investigation_display_id(i), "title": i.title,
                            "run_id": i.run_id, "status": getattr(i.status, "value", str(i.status)).lower()}
                           for i in invs],
        "runs": [{"run_id": r.run_id, "kind": r.kind, "label": KIND_LABEL.get(r.kind, r.kind), "status": r.status,
                  "started_at": r.started_at.isoformat() if r.started_at else None,
                  "parent_run_id": r.parent_run_id, "matched": r.run_id == k or r.platform_run_id == k} for r in runs],
        "run_ids": sorted({r.run_id for r in runs}),
    }
