"""Agent Trace: graph çalıştırmalarının node / state / stream / LLM / Pydantic olayları.

Tek akış: bir sohbet turunun başlattığı analiz (alt çalıştırma) listede ayrı satır olarak görünmez; detayda üst
çalıştırmanın `children[].events` alanında döner ve arayüz onu `investigate` node'unun içine yerleştirir. Üst
çalıştırmayı göremeyen kullanıcı (sohbet turu sahibine özeldir) analizi tek başına görmeye devam eder.

Yetki: `observability:read`. Sohbet turu (chat_turn) trace'leri konuşma gibi yalnız sahibine ve admin'e açıktır;
analiz (investigation) trace'leri investigation'lar gibi ekip geneli görünür. Yetkisiz kayıt 404 döner (varlığı
sızdırılmaz). Tüm payload'lar kayıt anında maskelenmiştir; API ham veri üretmez (diff de maskeli kopyalardan).
"""
from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from sqlalchemy import String, case, cast, false, func, literal, null, or_, select, true, union_all
from sqlalchemy.orm import aliased
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette.sse import EventSourceResponse

from airlab_agent.agent_trace import state_diff

from ...db.models import (SYSTEM_AGENT_ID, Agent, AgentRun, AgentTraceEvent, AgentTraceRun, GuardrailEvaluation,
                          Investigation, MemoryEvent, MemoryRetrieval, Message, MiddlewareExecution, Role, User)
from ...context_window import queries as cw_queries
from ...db.session import transaction
from ...security import sessions as sec_sessions
from ...security.permissions import P
from ...services import agent_trace as svc
from ...services import run_links
from ..deps import db
from ..deps import require_perm as perm

router = APIRouter(tags=["agent-trace"])

CATEGORY = {"node": ("node_start", "node_end", "state_out", "transition", "routing"),
            "llm": ("llm_request", "llm_provider_request", "llm_response"),
            "pydantic": ("parser_input", "parser_output", "validation_error"),
            "stream": ("stream",), "run": ("run_start", "run_end", "fallback"), "fn": ("fn_call",)}


# Kullanıcının görebileceği trace'leri sınırlayan filtreyi üretir (sohbet turunu yalnız sahibi görür).
def _visible(u: User, T=AgentTraceRun):
    """chat_turn: yalnız sahibi (admin hepsini görür). `T`: alias (üst / alt çalıştırma sorguları için)."""
    if u.role == Role.ADMIN:
        return true()
    return or_(T.kind != "chat_turn", T.user_id == u.id) & \
        or_(T.agent_mode.is_(None), T.agent_mode != "chat", T.user_id == u.id)


# Çalıştırmanın okunabilir başlığını (sohbet sorusu ya da investigation başlığı) üreten SQL ifadesini döner.
def _title_col(T=AgentTraceRun):
    """Kayıtlar yazılırken maskelenmiştir (DLP); burada ham veri üretilmez."""
    msg = select(func.left(Message.content, 200)).where(cast(Message.id, String) == T.platform_run_id) \
        .correlate(T).limit(1).scalar_subquery()
    inv = select(func.left(Investigation.title, 200)).where(Investigation.id == T.investigation_id) \
        .correlate(T).limit(1).scalar_subquery()
    # özel agent: çalıştırma kaydındaki girdi (agent_runs.inputs yazılırken maskelenir)
    ag = select(func.left(AgentRun.inputs["input"].astext, 200)).where(AgentRun.run_id == T.run_id) \
        .correlate(T).limit(1).scalar_subquery()
    return case((T.kind == "chat_turn", msg), (T.kind == "custom_agent", ag), else_=inv)


# Çalıştırmanın agent adını üreten SQL ifadesini döner (gömülü agent'ta NULL).
def _agent_name_col(T=AgentTraceRun):
    return select(Agent.name).where(Agent.id == T.agent_id).correlate(T).limit(1).scalar_subquery()


# Oturum anahtarı: aynı sohbete (conversation) ait turlar tek oturumdur; sohbeti olmayan çalıştırma (manuel /
# zamanlanmış analiz) kendi investigation'ı ile tek başına bir oturumdur.
def _session_key(T=AgentTraceRun):
    return func.coalesce(cast(T.conversation_id, String), cast(T.investigation_id, String))


# Çalıştırmanın oturumundaki (aynı sohbet) üst düzey çalıştırmaları başlangıç sırasıyla döner.
async def _session(s: AsyncSession, u: User, run: AgentTraceRun) -> list[dict]:
    key = run.conversation_id or run.investigation_id
    if key is None or run.parent_run_id:
        return []
    rows = (await s.execute(
        select(AgentTraceRun, _title_col().label("title"))
        .where(_session_key() == str(key), AgentTraceRun.parent_run_id.is_(None), _visible(u))
        .order_by(AgentTraceRun.started_at, AgentTraceRun.run_id))).all()
    return [{"trace_id": str(r.id), "run_id": r.run_id, "kind": r.kind, "trigger": r.trigger,
             "status": svc.effective_status(r), "started_at": r.started_at, "duration_ms": r.duration_ms,
             "title": title} for r, title in rows]


# Run'ın başlığını tek sorguyla okur.
async def _title(s: AsyncSession, r: AgentTraceRun) -> str | None:
    return (await s.execute(select(_title_col()).where(AgentTraceRun.id == r.id))).scalar_one_or_none()


# Trace run'ını kimliğine ya da run_id'sine göre, görünürlük filtresiyle getirir.
async def _run(s: AsyncSession, u: User, key: str) -> AgentTraceRun:
    q = select(AgentTraceRun).where(_visible(u))
    try:
        q = q.where(AgentTraceRun.id == uuid.UUID(key))
    except ValueError:
        q = q.where(AgentTraceRun.run_id == key)
    row = (await s.execute(q)).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "trace bulunamadı")
    return row


# Trace run kaydını API yanıt sözlüğüne çevirir.
def _run_out(r: AgentTraceRun) -> dict:
    st = svc.effective_status(r)
    return {"trace_id": str(r.id), "run_id": r.run_id, "kind": r.kind, "graph": r.graph, "trigger": r.trigger,
            "status": st, "recorded": True, "investigation_id": str(r.investigation_id) if r.investigation_id else None,
            "conversation_id": str(r.conversation_id) if r.conversation_id else None, "thread_id": r.thread_id,
            "parent_run_id": r.parent_run_id, "platform_run_id": r.platform_run_id, "attempt": r.attempt,
            "started_at": r.started_at, "finished_at": r.finished_at, "duration_ms": r.duration_ms,
            "event_count": r.event_count, "truncated_count": r.truncated_count, "capture_errors": r.capture_errors,
            "lost_events": r.lost_events, "error": r.error,
            "agent_id": str(r.agent_id) if r.agent_id else None, "agent_version": r.agent_version or "builtin",
            "agent_mode": r.agent_mode,
            "capture": ("failed" if r.lost_events and r.lost_events >= max(1, r.event_count) else
                        "partial" if (r.lost_events or r.capture_errors or st == "interrupted") else
                        "truncated" if r.truncated_count else "complete")}


# ---------------------------------------------------------------- liste
# Trace run'larını ve trace'i olmayan eski investigation'ları filtreleyerek listeler.
# Tek arama kutusu: yazılan kimliğin türünü ve bağlı kimlikleri döner.
@router.get("/id-lookup")
async def id_lookup(q: str = Query(..., min_length=3, max_length=160), u: User = Depends(perm(P.OBSERVABILITY_READ)),
                    s: AsyncSession = Depends(db)) -> dict:
    """Danışma ID (DNS-…, conv-…), sohbet turu (chat-…), analiz çalıştırması (rep-…) ya da inceleme ID'sinden
    (MNL-/PRD-/SGK-) hangisi yazılırsa yazılsın aynı işe ait kimlikleri döner. Sohbet turlarını yalnız sahibi görür."""
    return await run_links.lookup(s, q, (u.id, u.role == Role.ADMIN))


@router.get("/agent-traces")
async def list_traces(kind: str | None = Query(None, pattern="^(analysis|chat_turn|custom_agent)$"),
                      status: str | None = Query(None, max_length=16), trigger: str | None = Query(None, max_length=16),
                      q: str | None = Query(None, max_length=160), recorded: bool | None = None,
                      agent_id: uuid.UUID | None = None, agent_version: str | None = Query(None, max_length=32),
                      agent_mode: str | None = Query(None, pattern="^(chat|scheduled|test|manual|watch|import)$"),
                      include_children: bool = False, group: bool = True, page: int = 1, size: int = 50,
                      u: User = Depends(perm(P.OBSERVABILITY_READ)), s: AsyncSession = Depends(db)) -> dict:
    """Kayıtlı trace run'ları + trace'i olmayan (eski) investigation'lar (`recorded: false`). Üst çalıştırması
    kullanıcıya görünen alt çalıştırmalar (sohbet turunun analizi) ayrı satır olmaz: üst satırda `child_count`,
    `child_run_ids` olarak döner (`include_children=true` eski davranış). `q` run_id, başlık ve alt run_id'de arar.

    Oturum: aynı sohbete (conversation) ait turlar tek satırda toplanır; satır oturumun İLK
    çalıştırmasıdır, `session_count` çalıştırma sayısı, `session_last_at` son çalıştırmanın başlangıcıdır (sıralama
    buna göredir). Tür / durum / tetikleyici / metin filtresi verildiğinde ya da `group=false` ile her çalıştırma
    ayrı satırdır (filtre tek tek çalıştırmalara uygulanır); `session_count` yine döner."""
    par, kid, sib = aliased(AgentTraceRun), aliased(AgentTraceRun), aliased(AgentTraceRun)
    same = (_session_key(sib) == _session_key()) & sib.parent_run_id.is_(None) & _visible(u, sib)
    earlier = select(sib.id).where(same, or_(sib.started_at < AgentTraceRun.started_at,
                                             (sib.started_at == AgentTraceRun.started_at)
                                             & (sib.run_id < AgentTraceRun.run_id))).exists()
    grouped = group and not (kind or status or trigger or q)
    has_parent = select(par.id).where(par.run_id == AgentTraceRun.parent_run_id, _visible(u, par)).exists()
    kids = select(kid.run_id).where(kid.parent_run_id == AgentTraceRun.run_id).correlate(AgentTraceRun)
    t = select(cast(AgentTraceRun.id, String).label("trace_id"), AgentTraceRun.run_id, AgentTraceRun.kind,
               AgentTraceRun.trigger, AgentTraceRun.status, AgentTraceRun.started_at, AgentTraceRun.duration_ms,
               AgentTraceRun.event_count, cast(AgentTraceRun.investigation_id, String).label("investigation_id"),
               AgentTraceRun.thread_id, AgentTraceRun.parent_run_id, true().label("recorded"),
               (AgentTraceRun.lost_events + AgentTraceRun.capture_errors).label("problems"),
               AgentTraceRun.truncated_count,
               # Agent Builder: NULL = gömülü SRE Agent (sürüm builtin; mod tetikleyiciden)
               func.coalesce(cast(AgentTraceRun.agent_id, String), str(SYSTEM_AGENT_ID)).label("agent_id"),
               func.coalesce(AgentTraceRun.agent_version, "builtin").label("agent_version"),
               func.coalesce(AgentTraceRun.agent_mode, case((AgentTraceRun.kind == "chat_turn", "chat"),
                                                            else_=func.lower(AgentTraceRun.trigger))).label("agent_mode"),
               _title_col().label("title"),
               select(func.count()).select_from(kids.subquery()).scalar_subquery().label("child_count"),
               select(func.string_agg(kids.subquery().c.run_id, ",")).scalar_subquery().label("child_run_ids"),
               _agent_name_col().label("agent_name"),
               func.greatest(select(func.count()).select_from(sib).where(same).correlate(AgentTraceRun)
                             .scalar_subquery(), 1).label("session_count"),
               func.coalesce(select(func.max(sib.started_at)).where(same).correlate(AgentTraceRun)
                             .scalar_subquery(), AgentTraceRun.started_at).label("session_last_at"),
               cast(AgentTraceRun.conversation_id, String).label("conversation_id"),
               ).where(_visible(u))
    if grouped:
        t = t.where(or_(_session_key().is_(None), AgentTraceRun.parent_run_id.isnot(None), ~earlier))
    if not include_children:
        t = t.where(or_(AgentTraceRun.parent_run_id.is_(None), ~has_parent))
    legacy = select(null().cast(String).label("trace_id"), Investigation.run_id, literal("analysis").label("kind"),
                    cast(Investigation.trigger, String).label("trigger"),
                    func.lower(cast(Investigation.status, String)).label("status"),
                    Investigation.created_at.label("started_at"), Investigation.duration_ms,
                    literal(0).label("event_count"), cast(Investigation.id, String).label("investigation_id"),
                    Investigation.run_id.label("thread_id"), null().cast(String).label("parent_run_id"),
                    false().label("recorded"), literal(0).label("problems"), literal(0).label("truncated_count"),
                    literal(str(SYSTEM_AGENT_ID)).label("agent_id"), literal("builtin").label("agent_version"),
                    func.lower(cast(Investigation.trigger, String)).label("agent_mode"),
                    func.left(Investigation.title, 200).label("title"), literal(0).label("child_count"),
                    null().cast(String).label("child_run_ids"), null().cast(String).label("agent_name"),
                    literal(1).label("session_count"), Investigation.created_at.label("session_last_at"),
                    null().cast(String).label("conversation_id")
                    ).where(~select(AgentTraceRun.id).where(AgentTraceRun.investigation_id == Investigation.id)
                            .exists())
    u_all = union_all(t, legacy).subquery()
    stmt = select(u_all)
    if kind:
        stmt = stmt.where(u_all.c.kind == kind)
    if status:
        stmt = stmt.where(u_all.c.status == status.lower())
    if trigger:
        stmt = stmt.where(func.lower(u_all.c.trigger) == trigger.lower())
    if q:
        like = f"%{q}%"
        fam = await run_links.family(s, q, (u.id, u.role == Role.ADMIN))   # DNS-…, MNL-…, conv-… ya da alt run: aynı işin satırları
        stmt = stmt.where(or_(u_all.c.run_id.ilike(like), u_all.c.title.ilike(like),
                              u_all.c.child_run_ids.ilike(like), u_all.c.agent_name.ilike(like),
                              u_all.c.run_id.in_(fam)))
    if recorded is not None:
        stmt = stmt.where(u_all.c.recorded == recorded)
    if agent_id:
        stmt = stmt.where(u_all.c.agent_id == str(agent_id))
    if agent_version:
        stmt = stmt.where(u_all.c.agent_version == agent_version)
    if agent_mode:
        stmt = stmt.where(u_all.c.agent_mode == agent_mode)
    page, size = max(1, page), max(1, min(size, 200))
    total = (await s.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    order = u_all.c.session_last_at if grouped else u_all.c.started_at
    rows = (await s.execute(stmt.order_by(order.desc(), u_all.c.run_id.desc())
                            .limit(size).offset((page - 1) * size))).mappings().all()
    now = datetime.now(timezone.utc)
    items = []
    for r in rows:
        d = dict(r)
        if d["recorded"] and d["status"] == "running" and \
                (now - d["started_at"]).total_seconds() > svc.STALE_AFTER_S:
            d["status"] = "interrupted"
        d["child_run_ids"] = [x for x in (d.get("child_run_ids") or "").split(",") if x]
        items.append(d)
    return {"items": items, "total": total, "page": page, "size": size, "pages": (total + size - 1) // size,
            "grouped": grouped}


# ---------------------------------------------------------------- run detayı
# Olay payload'ından liste için kısa özet üreten SQL ifadesini döner.
def _summary_col():
    p = AgentTraceEvent.payload
    errs = case((func.jsonb_typeof(p["errors"]) == "array", func.jsonb_array_length(p["errors"])), else_=null())
    return func.jsonb_strip_nulls(func.jsonb_build_object(
        "task", p["task"], "model", p["model"], "from", p["from"], "to", p["to"], "function", p["function"],
        "result", p["result"], "routing", p["routing"], "error_type", p["error_type"], "errors", errs,
        "mode", p["mode"], "type", p["type"], "parser", p["parser"], "finish_reason", p["finish_reason"],
        "source", p["source"], "combined", p["combined"], "node_error", p["error"]["error_type"],
        "nodes", p["nodes"], "capture_failed", p["_capture_failed"], "streamed", p["streamed"],
        "provider_response_status", p["provider_response_status"],
        "input_tokens", p["usage"]["input_tokens"], "output_tokens", p["usage"]["output_tokens"],
        "skip_reason", p["node_update"]["extra_decision"]["reason"],
        "node_function", p["node_function"], "function_ref", p["function_ref"],
        # fn_call: node içi fonksiyon çağrısı (ad, tür, tanım yeri, iç içe derinlik, başlangıç anı)
        "name", p["name"], "kind", p["kind"], "fn", p["fn"], "depth", p["depth"], "started_at", p["started_at"],
        "fn_dropped", p["fn_dropped"], "arg_key", p["args"]["key"],
        # otomatik yakalanan çağrı yolu: ağaç sırası, çağrı sayısı, en uzun çağrı, hatalı çağrı sayısı
        "sort", p["sort"], "auto", p["auto"], "count", p["count"], "max_ms", p["max_ms"], "failed", p["failed"]))


# Olay listesinde dönülecek (payload'sız) kolonları döner.
def _meta_cols():
    e = AgentTraceEvent
    return (e.id, e.sequence, e.ts, e.event_type, e.node, e.node_exec_id, e.step, e.attempt, e.call_id,
            e.related_call_id, e.status, e.duration_ms, e.truncated, e.size_bytes, _summary_col().label("summary"))


# Olay satırını API yanıt sözlüğüne çevirir.
def _meta(r) -> dict:
    d = dict(r._mapping)
    d["event_id"] = str(d.pop("id"))
    return d


# Trace run'ını ve olay listesini (payload'sız) döner.
@router.get("/agent-traces/{key}")
async def trace_detail(key: str, request: Request, u: User = Depends(perm(P.OBSERVABILITY_READ)),
                       s: AsyncSession = Depends(db)) -> dict:
    """Run + olay listesi (sıra numarasına göre, payload'sız). Trace'i olmayan investigation run_id → recorded=false."""
    try:
        run = await _run(s, u, key)
    except HTTPException:
        inv = (await s.execute(select(Investigation).where(Investigation.run_id == key))).scalar_one_or_none()
        if inv is None:
            raise
        return {"run": {"trace_id": None, "run_id": inv.run_id, "kind": "analysis", "recorded": False,
                        "trigger": getattr(inv.trigger, "value", str(inv.trigger)),
                        "status": getattr(inv.status, "value", str(inv.status)).lower(),
                        "investigation_id": str(inv.id), "thread_id": inv.run_id, "started_at": inv.created_at,
                        "duration_ms": inv.duration_ms, "capture": "none", "title": inv.title},
                "events": [], "children": [], "parent": None, "langsmith_url": None, "session": []}
    evs = (await s.execute(select(*_meta_cols()).where(AgentTraceEvent.trace_run_id == run.id)
                           .order_by(AgentTraceEvent.sequence))).all()
    kids = (await s.execute(select(AgentTraceRun).where(AgentTraceRun.parent_run_id == run.run_id, _visible(u))
                            .order_by(AgentTraceRun.started_at))).scalars().all()
    parent = None
    if run.parent_run_id:
        parent = (await s.execute(select(AgentTraceRun).where(AgentTraceRun.run_id == run.parent_run_id,
                                                               _visible(u)))).scalar_one_or_none()
    url = None
    if run.investigation_id:
        try:
            from ...services import langsmith_trace
            url = (await asyncio.wait_for(langsmith_trace.trace_info(request.app.state.rt, s, run.investigation_id),
                                          5))["url"]
        except Exception:  # noqa: BLE001
            url = None
    # Tek akış: alt çalıştırmaların olayları da döner (arayüz üst akışın ilgili node'una yerleştirir)
    children = []
    for k in kids:
        kev = (await s.execute(select(*_meta_cols()).where(AgentTraceEvent.trace_run_id == k.id)
                               .order_by(AgentTraceEvent.sequence))).all()
        children.append({**_run_out(k), "title": await _title(s, k), "events": [_meta(r) for r in kev],
                         "related": await _related(s, k.run_id)})
    return {"run": {**_run_out(run), "title": await _title(s, run), **await _agent_info(s, run),
                    "related": await _related(s, run.run_id)},
            "events": [_meta(r) for r in evs],
            "children": children, "parent": _run_out(parent) if parent else None, "langsmith_url": url,
            "session": await _session(s, u, run)}


# Run'ın diğer gözlem sayfalarındaki kayıtlarını node başına sayar (Guardrails, Agent Memory, Agent Middleware).
async def _related(s: AsyncSession, run_id: str) -> dict:
    """Adım listesinde "bu node'da kaç guardrail değerlendirmesi / memory işlemi var" bilgisini verir; kayıtların
    kendisi kendi sayfalarında kalır (bağlantı run_id ile). Node'u olmayan kayıtlar "" anahtarında toplanır.
    `retrieval`: node'un son memory retrieval kaydının kimliği (Agent Memory › Memory Retrieval'da doğrudan açılır).
    Sayım hatası trace detayını bozmaz: savepoint geri alınır ve boş döner."""
    out: dict = {"guardrail": {}, "memory": {}, "middleware": 0, "retrieval": {}}
    try:
        async with s.begin_nested():
            ge = GuardrailEvaluation
            for node, total, stopped, changed in (await s.execute(
                    select(ge.node, func.count(),
                           func.count().filter(ge.decision.in_(("blocked", "approval_required", "terminated"))),
                           func.count().filter(ge.decision.in_(("redacted", "sanitized"))))
                    .where(ge.run_id == run_id).group_by(ge.node))).all():
                out["guardrail"][node or ""] = {"total": total, "stopped": stopped, "changed": changed}
            for model in (MemoryEvent, MemoryRetrieval):
                for node, total in (await s.execute(select(model.node, func.count()).where(model.run_id == run_id)
                                                    .group_by(model.node))).all():
                    out["memory"][node or ""] = out["memory"].get(node or "", 0) + total
            mr = MemoryRetrieval
            for node, rid in (await s.execute(select(mr.node, mr.id).where(mr.run_id == run_id)
                                              .order_by(mr.ts))).all():
                out["retrieval"][node or ""] = str(rid)          # aynı node'da birden çok varsa sonuncusu
            out["middleware"] = (await s.execute(select(func.count()).select_from(MiddlewareExecution)
                                                 .where(MiddlewareExecution.run_id == run_id))).scalar_one()
    except Exception:  # noqa: BLE001 — yardımcı bilgi; trace detayı yine döner
        return {"guardrail": {}, "memory": {}, "middleware": 0, "retrieval": {}}
    return out


# Özel agent çalıştırması için agent adını ve node etiket / tür sözlüğünü döner.
async def _agent_info(s: AsyncSession, run: AgentTraceRun) -> dict:
    """`nodes`: {node_id: {label, type}} — adım listesinde kimlik yerine tasarımdaki ad gösterilir. Çalıştırma kaydı
    node'lar çalıştıkça dolar; kayıt yoksa (eski / silinmiş) boş döner ve arayüz node kimliğini gösterir."""
    if run.kind != "custom_agent":
        return {}
    name = (await s.execute(select(Agent.name).where(Agent.id == run.agent_id))).scalar_one_or_none() \
        if run.agent_id else None
    rows = (await s.execute(select(AgentRun.nodes).where(AgentRun.run_id == run.run_id))).scalar_one_or_none()
    nodes = {str(n["node_id"]): {"label": n.get("label"), "type": n.get("type")}
             for n in (rows or []) if isinstance(n, dict) and n.get("node_id")}
    return {"agent_name": name, "nodes": nodes}


# Tek bir trace olayını payload'ıyla döner.
@router.get("/agent-traces/{key}/events/{event_id}")
async def event_detail(key: str, event_id: uuid.UUID, u: User = Depends(perm(P.OBSERVABILITY_READ)),
                       s: AsyncSession = Depends(db)) -> dict:
    run = await _run(s, u, key)
    e = (await s.execute(select(AgentTraceEvent).where(AgentTraceEvent.trace_run_id == run.id,
                                                       AgentTraceEvent.id == event_id))).scalar_one_or_none()
    if e is None:
        raise HTTPException(404, "olay bulunamadı")
    return _full(e)


# Trace olayını tüm alanlarıyla sözlüğe çevirir.
def _full(e: AgentTraceEvent) -> dict:
    return {"event_id": str(e.id), "sequence": e.sequence, "ts": e.ts, "event_type": e.event_type, "node": e.node,
            "node_exec_id": e.node_exec_id, "step": e.step, "attempt": e.attempt, "call_id": e.call_id,
            "related_call_id": e.related_call_id, "status": e.status, "duration_ms": e.duration_ms,
            "truncated": e.truncated, "size_bytes": e.size_bytes, "payload": e.payload}


# Run'ın verilen koşullara uyan olaylarını sıra numarasına göre getirir.
async def _events(s, run_id, *conds) -> list[AgentTraceEvent]:
    return list((await s.execute(select(AgentTraceEvent).where(AgentTraceEvent.trace_run_id == run_id, *conds)
                                 .order_by(AgentTraceEvent.sequence))).scalars())


# Node'un guardrail değerlendirmelerini üç bölüme ayırır: node başlamadan önce, çalışırken, bittikten sonra.
async def _node_guardrails(s: AsyncSession, run_id: str, node: str | None) -> dict | None:
    """Kayıtlar `guardrail_evaluations` tablosundan run + node adıyla okunur; geçenler (policy, aşama) başına tek
    satırdır (`count`). Aynı node bir run'da birden çok kez çalıştıysa kayıtlar tüm çalıştırmalarını kapsar.
    Okuma hatası node detayını bozmaz (None döner)."""
    if not node:
        return None
    from ...db.models import GuardrailPolicy
    from ...guardrails.queries import _row
    try:
        async with s.begin_nested():
            ge = GuardrailEvaluation
            rows = list((await s.execute(select(ge).where(ge.run_id == run_id, ge.node == node)
                                         .order_by(ge.ts).limit(300))).scalars())
            names = dict((await s.execute(select(GuardrailPolicy.key, GuardrailPolicy.name).where(
                GuardrailPolicy.key.in_({r.policy_key for r in rows})))).all()) if rows else {}
    except Exception:  # noqa: BLE001 — yardımcı bilgi
        return None
    items = []
    for r in rows:
        d = _row(r, full=r.decision != "passed")
        d["policy_name"] = names.get(r.policy_key) or r.policy_key
        d["phase"] = "before" if r.stage == "node_start" else "after" if r.stage == "node_end" else "during"
        items.append(d)
    checks = sum(i["count"] or 1 for i in items)
    passed = sum(i["count"] or 1 for i in items if i["decision"] == "passed")
    return {"items": items, "checks": checks, "passed": passed,
            "changed": sum(1 for i in items if i["decision"] in ("redacted", "sanitized")),
            "stopped": sum(1 for i in items if i["decision"] in ("blocked", "approval_required", "terminated")),
            "other": sum(1 for i in items if i["decision"] not in ("passed", "redacted", "sanitized", "blocked",
                                                                   "approval_required", "terminated"))}


# Bir node çalıştırmasının State In, Node Update, State Out ve diff bilgisini döner.
@router.get("/agent-traces/{key}/node-execs/{exec_id}")
async def node_exec(key: str, exec_id: str, u: User = Depends(perm(P.OBSERVABILITY_READ)),
                    s: AsyncSession = Depends(db)) -> dict:
    """Node çalıştırması: Before (State In), Node Update, After (adım sonu State Out), Diff, stream olayları, geçişler,
    LLM / Pydantic olayları (metadata). After paralel adımda birleşik state'tir (`after_combined`)."""
    run = await _run(s, u, key)
    own = await _events(s, run.id, AgentTraceEvent.node_exec_id == exec_id)
    start = next((e for e in own if e.event_type == "node_start"), None)
    if start is None:
        raise HTTPException(404, "node çalıştırması bulunamadı")
    end = next((e for e in own if e.event_type == "node_end"), None)
    step = start.step
    st_out = next(iter(await _events(s, run.id, AgentTraceEvent.event_type == "state_out",
                                     AgentTraceEvent.step == step)), None)
    trans = await _events(s, run.id, AgentTraceEvent.event_type == "transition",
                          AgentTraceEvent.step.in_([step - 1, step]))
    t_in = next((t for t in trans if t.step == step - 1 and start.node in (t.payload.get("to") or [])), None)
    t_out = next((t for t in trans if t.step == step), None)
    nxt = await _events(s, run.id, AgentTraceEvent.event_type == "node_start", AgentTraceEvent.step == step + 1)
    before = (start.payload or {}).get("state_in")
    after = (st_out.payload or {}).get("values") if st_out else None
    diff_ok = before is not None and after is not None and not start.truncated and not (st_out and st_out.truncated)
    return {
        "node": start.node, "node_exec_id": exec_id, "step": step, "attempt": start.attempt,
        "status": end.status if end else "running", "duration_ms": end.duration_ms if end else None,
        "before": {"captured": before is not None, "truncated": start.truncated, "value": before,
                   "event_id": str(start.id)},
        # Guardrail'in bu node'da yaptıkları (başlamadan önce / çalışırken / bittikten sonra)
        "guardrails": await _node_guardrails(s, run.run_id, start.node),
        # Analyze node'u: risk score'un girdileri (ölçülen değerler) ve o koşudaki ağırlık / eşik ayarları
        "risk_calc": next(({"apps": (e.payload or {}).get("apps"), "config": (e.payload or {}).get("config"),
                            "event_id": str(e.id)} for e in own if e.event_type == "risk_calc"), None),
        # Explain node'unun hazırladığı taslak rapor ve modele gönderilen payload; kayıt yoksa None
        "explain_report": next(({"report": (e.payload or {}).get("report"),
                                 "llm_payload": (e.payload or {}).get("llm_payload"),
                                 "sent_to_llm": (e.payload or {}).get("sent_to_llm"), "event_id": str(e.id)}
                                for e in own if e.event_type == "explain_report"), None),
        # Node'un adıyla okuduğu üst düzey state alanları; eski run'larda kayıt yoktur (None)
        "reads": (end.payload or {}).get("state_reads") if end else None,
        "update": {"captured": end is not None, "truncated": bool(end and end.truncated),
                   "value": (end.payload or {}).get("node_update") if end else None,
                   "error": (end.payload or {}).get("error") if end else None,
                   "event_id": str(end.id) if end else None},
        "after": {"captured": after is not None, "truncated": bool(st_out and st_out.truncated), "value": after,
                  "combined": bool(st_out and st_out.payload.get("combined")),
                  "step_node_exec_ids": (st_out.payload.get("node_exec_ids") if st_out else []),
                  "event_id": str(st_out.id) if st_out else None},
        "diff": {"available": diff_ok, "changes": state_diff(before, after) if diff_ok else [],
                 "reason": None if diff_ok else ("kırpılmış snapshot" if before is not None and after is not None
                                                 else "snapshot kaydedilemedi")},
        "transition_in": ({"from": t_in.payload.get("from"), "from_exec_ids": t_in.payload.get("from_exec_ids"),
                           "routing": t_in.payload.get("routing"), "event_id": str(t_in.id)} if t_in else None),
        "transition_out": ({"to": t_out.payload.get("to"), "routing": t_out.payload.get("routing"),
                            "to_exec_ids": [n.node_exec_id for n in nxt if n.node in (t_out.payload.get("to") or [])],
                            "event_id": str(t_out.id)} if t_out else None),
        "events": [{k: v for k, v in _full(e).items() if k != "payload"} for e in own],
    }


# Bir LLM çağrısının istek, yanıt ve ona bağlı parser olaylarını döner.
@router.get("/agent-traces/{key}/calls/{call_id}")
async def call_detail(key: str, call_id: str, u: User = Depends(perm(P.OBSERVABILITY_READ)),
                      s: AsyncSession = Depends(db)) -> dict:
    """LLM çağrısı (request / provider request / response) ve ona bağlı parser olayları; validation error'da takip
    eden retry ya da fallback. `context_window`: aynı çağrının Context Windows kaydı (HTTP denemeleri, kapasite,
    bileşenler); kayıt yoksa null."""
    run = await _run(s, u, key)
    evs = await _events(s, run.id, or_(AgentTraceEvent.call_id == call_id,
                                       AgentTraceEvent.related_call_id == call_id))
    if not evs:
        raise HTTPException(404, "çağrı bulunamadı")
    llm_id = next((e.call_id for e in evs if e.event_type == "llm_request"), None) or \
        next((e.related_call_id for e in evs if e.related_call_id), None)
    if llm_id and llm_id != call_id:
        evs = await _events(s, run.id, or_(AgentTraceEvent.call_id == llm_id,
                                           AgentTraceEvent.related_call_id == llm_id))
    out = [_full(e) for e in evs]
    for e, d in zip(evs, out):
        if e.event_type == "validation_error":
            d["followup"] = await _followup(s, run.id, e)
    req = next((e for e in evs if e.event_type == "llm_request"), None)
    resp = next((e for e in evs if e.event_type == "llm_response"), None)
    cw = await cw_queries.by_trace_call(
        s, (str(u.id), getattr(u, "role", None) == Role.ADMIN), llm_id or call_id, run_id=run.run_id,
        node=req.node if req else None, started=req.ts if req else None, ended=resp.ts if resp else None)
    return {"call_id": llm_id or call_id, "events": out, "context_window": cw}


# Hatadan sonra aynı node'da gelen retry isteğini ya da fallback işaretini bulur.
async def _followup(s, run_id, err: AgentTraceEvent) -> dict:
    """Hatadan sonra aynı node çalıştırmasındaki ilk LLM isteği (retry) ya da açık fallback işareti."""
    nxt = await _events(s, run_id, AgentTraceEvent.node_exec_id == err.node_exec_id,
                        AgentTraceEvent.sequence > err.sequence,
                        AgentTraceEvent.event_type.in_(["llm_request", "fallback"]))
    if not nxt:
        return {"kind": "none", "label": "retry yok"}
    n = nxt[0]
    if n.event_type == "llm_request":
        return {"kind": "retry", "call_id": n.call_id, "attempt": n.attempt, "event_id": str(n.id)}
    return {"kind": "fallback", "to": (n.payload or {}).get("to"), "event_id": str(n.id)}


# ---------------------------------------------------------------- canlı takip (SSE)
# Trace olaylarının metadata'sını SSE ile canlı stream eder.
@router.get("/agent-traces/{key}/stream")
async def stream(key: str, request: Request, after: int = Query(0, ge=0),
                 last_event_id: str | None = Header(None, alias="Last-Event-ID"),
                 u: User = Depends(perm(P.OBSERVABILITY_READ)), s: AsyncSession = Depends(db)):
    """Olay metadata'sını sıra numarasıyla yayınlar (SSE id = sequence). Yeniden bağlanan istemci Last-Event-ID ile
    kaldığı yerden devam eder → aynı olay iki kez gelmez. Run bitip olaylar tükenince akış kapanır."""
    run = await _run(s, u, key)
    rid, start = run.id, int(last_event_id) if last_event_id and last_event_id.isdigit() else after
    sm, sid = request.app.state.rt.sm, getattr(request.state, "session_id", None)

    # Yeni trace olaylarını periyodik sorgulayıp SSE olarak gönderir.
    async def gen():
        last, idle = start, 0
        while True:
            if await request.is_disconnected():
                return
            async with transaction(sm) as s2:
                rows = (await s2.execute(select(*_meta_cols()).where(AgentTraceEvent.trace_run_id == rid,
                                                                     AgentTraceEvent.sequence > last)
                                         .order_by(AgentTraceEvent.sequence).limit(500))).all()
                r = await s2.get(AgentTraceRun, rid)
                st = svc.effective_status(r) if r else "failed"
            for row in rows:
                m = _meta(row)
                last = m["sequence"]
                m.update(type="trace_event", seq=last)             # mevcut SSE istemcisi: seq ile tekrar elenir
                yield {"id": str(last), "event": "trace_event", "data": json.dumps(m, ensure_ascii=False, default=str)}
            if not rows and st != "running":
                yield {"event": "trace_done", "data": json.dumps({"type": "done", "status": st, "last_sequence": last})}
                return
            if not rows:
                idle += 1
                if idle % 15 == 0:
                    if sid and not await sec_sessions.is_active(sm, sid):
                        yield {"event": "session_revoked", "data": json.dumps({"type": "session_revoked"})}
                        return
                    yield {"comment": "keepalive"}
                await asyncio.sleep(1)
            else:
                idle = 0

    return EventSourceResponse(gen(), ping=20, headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
