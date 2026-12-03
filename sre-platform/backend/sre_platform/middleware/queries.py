"""Middleware gözlem query'leri: overview, katalog, detay, execution explorer, run timeline.

Yalnız gerçekten kaydedilen değerler döner; ölçülmeyen alan `None` (arayüz "yakalanmadı" / "desteklenmiyor" yazar).
İçerik kayıttan önce maskelenmiştir; istemciye gönderimden önce yeniden maskelenir (savunma derinliği).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import Float, and_, cast, func, not_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from airlab_agent import middleware as mw
from airlab_agent.agent_trace import state_diff
from airlab_agent.redact import redact

from ..db.models import GuardrailEvaluation as G
from ..db.models import LlmContextCall, LlmUsage, MemoryRetrieval
from ..db.models import MiddlewareExecution as E
from . import service

RANGES = {"1h": timedelta(hours=1), "24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30)}


Viewer = tuple[str | None, bool]            # (user_id, admin mi)


# Kullanıcının görebileceği middleware kayıtlarını sınırlayan filtreyi üretir.
def visible(viewer: Viewer):
    """Sohbet turu (chat_turn) kayıtları yalnız sahibine görünür (admin hepsini görür) — Agent Trace ile aynı kural."""
    uid, admin = viewer
    if admin:
        return true()
    return or_(E.run_kind.is_(None), E.run_kind != "chat_turn", E.user_id == uid)


# Aralık anahtarını başlangıç zamanına çevirir.
def since_of(rng: str | None) -> datetime:
    return datetime.now(timezone.utc) - RANGES.get(rng or "24h", RANGES["24h"])


# Kolonun verilen yüzdelik değerini hesaplayan SQL ifadesini üretir.
def _pct(col, p: float):
    return func.percentile_cont(p).within_group(cast(col, Float))


# Değeri üç ondalıklı float'a çevirir.
def _f(v):
    return round(float(v), 3) if v is not None else None


# Yürütme kaydını API sözlüğüne çevirir.
def view(r: E, *, full: bool = False) -> dict:
    out = {"execution_id": str(r.id), "run_id": r.run_id, "run_kind": r.run_kind, "thread_id": r.thread_id,
           "trace_id": r.trace_id, "span_id": None,
           "parent_execution_id": str(r.parent_execution_id) if r.parent_execution_id else None,
           "sequence": r.sequence, "depth": r.depth, "entry_type": r.entry_type, "middleware": r.middleware,
           "middleware_version": r.middleware_version, "hook": r.hook, "target_kind": r.target_kind,
           "target": r.target, "task": r.task, "connector": r.connector, "tool_call_id": r.tool_call_id,
           "attempt_no": r.attempt_no, "started_at": r.started_at.isoformat(),
           "ended_at": r.ended_at.isoformat() if r.ended_at else None, "overhead_ms": r.overhead_ms,
           "wrapped_ms": r.wrapped_ms, "result": r.result, "decision": r.decision, "outcome": r.outcome,
           "reason": r.reason, "error_code": r.error_code, "policy": r.policy,
           "changed_fields": list(r.changed_fields or []), "truncated": r.truncated,
           "payload_captured": r.before is not None or r.after is not None}
    if full:
        before, after = redact(r.before, "trace"), redact(r.after, "trace")
        out.update(before=before, after=after, extra=redact(r.extra or {}, "trace"),
                   diff=state_diff(before, after) if (before is not None and after is not None) else None,
                   cache="not_supported")
    return out


# Middleware yürütmelerinin özet sayılarını ve overhead sürelerini hesaplar.
async def overview(s: AsyncSession, rng: str | None) -> dict:
    since = since_of(rng)
    cfg = await service.load(s)
    win = E.started_at >= since
    mid = and_(win, E.entry_type == "middleware")
    row = (await s.execute(select(
        func.count().filter(mid),
        func.count().filter(and_(mid, E.decision == "block")),
        func.count().filter(and_(mid, E.result == "error")),
        func.count().filter(and_(mid, E.decision == "modify")),
        func.count().filter(and_(win, E.entry_type == "call")),
        func.count(func.distinct(E.run_id)).filter(and_(win, E.entry_type == "agent")),
    ))).one()
    lat = (await s.execute(select(
        _pct(E.overhead_ms, 0.5), _pct(E.overhead_ms, 0.95), _pct(E.wrapped_ms, 0.5), _pct(E.wrapped_ms, 0.95),
        func.count(E.wrapped_ms)).where(win, E.entry_type == "call"))).one()
    bucket = "hour" if (rng or "24h") in ("1h", "24h") else "day"
    b = func.date_trunc(bucket, E.started_at)
    trend = [{"t": t.isoformat(), "executions": n, "blocked": bl, "errors": er} for t, n, bl, er in (await s.execute(
        select(b, func.count(), func.count().filter(E.decision == "block"), func.count().filter(E.result == "error"))
        .where(mid).group_by(b).order_by(b))).all()]
    by_hook = [{"hook": h, "executions": n, "overhead_p95_ms": _f(p)} for h, n, p in (await s.execute(
        select(E.hook, func.count(), _pct(E.overhead_ms, 0.95)).where(mid).group_by(E.hook))).all()]
    return {"range": rng or "24h", "since": since.isoformat(),
            "registered": len(mw.REGISTRY), "enabled": sum(1 for c in cfg.values() if c["enabled"]),
            "mandatory": sum(1 for m in mw.REGISTRY.values() if m.mandatory),
            "executions": row[0], "blocked": row[1], "errors": row[2], "modified": row[3], "wrapped_calls": row[4],
            "runs": row[5], "pending_policy_decisions": None,
            "pending_policy_note": "desteklenmiyor: middleware'de bekleyen karar yok (onaylar Approvals sayfasında)",
            "overhead_ms": {"p50": _f(lat[0]), "p95": _f(lat[1])},
            "wrapped_ms": {"p50": _f(lat[2]), "p95": _f(lat[3]), "measured": lat[4]},
            "trend": trend, "trend_bucket": bucket, "by_hook": by_hook}


# Middleware başına yürütme, block, hata ve overhead istatistiklerini hesaplar.
async def _stats(s: AsyncSession, since: datetime) -> dict[str, dict]:
    q = select(E.middleware, func.count(), func.count().filter(E.decision == "block"),
               func.count().filter(E.result == "error"), func.count().filter(E.decision == "modify"),
               _pct(E.overhead_ms, 0.5), _pct(E.overhead_ms, 0.95)) \
        .where(E.started_at >= since, E.entry_type == "middleware").group_by(E.middleware)
    return {n: {"executions": c, "blocked": bl, "errors": er, "modified": mo, "overhead_p50_ms": _f(p50),
                "overhead_p95_ms": _f(p95)} for n, c, bl, er, mo, p50, p95 in (await s.execute(q)).all()}


# Her middleware'in en son yürütme kaydını döner.
async def _last(s: AsyncSession) -> dict[str, dict]:
    sub = select(E.middleware, func.max(E.started_at).label("m")).where(E.entry_type == "middleware") \
        .group_by(E.middleware).subquery()
    rows = (await s.execute(select(E).join(sub, and_(E.middleware == sub.c.middleware, E.started_at == sub.c.m))
                            )).scalars()
    return {r.middleware: {"at": r.started_at.isoformat(), "decision": r.decision, "result": r.result,
                           "reason": r.reason, "execution_id": str(r.id)} for r in rows}


# Kayıtlı middleware'leri tanım, yapılandırma ve istatistikleriyle listeler.
async def catalog(s: AsyncSession, rng: str | None = "24h") -> list[dict]:
    cfg = await service.load(s)
    stats, last = await _stats(s, since_of(rng)), await _last(s)
    out = []
    for n, m in mw.REGISTRY.items():
        c = cfg[n]
        out.append({**mw.describe(n), "enabled": c["enabled"], "order": c["order"], "scope": c["scope"],
                    "scope_label": "global (zorunlu)" if m.mandatory else _scope_label(c["scope"]),
                    "version": c["version"], "updated_at": c.get("updated_at"), "updated_by": c.get("updated_by"),
                    "last": last.get(n), "stats": stats.get(n) or {"executions": 0, "blocked": 0, "errors": 0,
                                                                   "modified": 0, "overhead_p50_ms": None,
                                                                   "overhead_p95_ms": None}})
    out.sort(key=lambda x: x["order"])
    return out


# Kapsam sözlüğünü okunabilir etikete çevirir.
def _scope_label(scope: dict) -> str:
    parts = [f"{k}: {', '.join(v)}" for k, v in (scope or {}).items() if v]
    return "; ".join(parts) if parts else "global"


# Tek bir middleware'in tanımını, sürümlerini ve son yürütmelerini döner.
async def detail(s: AsyncSession, name: str, viewer: Viewer, rng: str | None = "24h") -> dict:
    cat = {c["name"]: c for c in await catalog(s, rng)}
    if name not in cat:
        raise service.MiddlewareError(404, "kayıtlı olmayan middleware")
    d = cat[name]
    cfg = (await service.load(s))[name]
    hooks = [{"hook": h, "executions": n, "blocked": bl, "errors": er, "overhead_p50_ms": _f(p50),
              "overhead_p95_ms": _f(p95)} for h, n, bl, er, p50, p95 in (await s.execute(
                  select(E.hook, func.count(), func.count().filter(E.decision == "block"),
                         func.count().filter(E.result == "error"), _pct(E.overhead_ms, 0.5),
                         _pct(E.overhead_ms, 0.95))
                  .where(E.middleware == name, E.started_at >= since_of(rng)).group_by(E.hook))).all()]
    recent = [view(r) for r in (await s.execute(select(E).where(E.middleware == name, visible(viewer))
                                                .order_by(E.started_at.desc()).limit(25))).scalars()]
    return {**d, "config_json": service.masked({k: cfg[k] for k in ("enabled", "order", "params", "scope",
                                                                     "version")}),
            "hook_info": {h: mw.HOOK_INFO[h] for h in d["hooks"]}, "versions": await service.versions(s, name),
            "hook_stats": hooks, "recent": recent}


# Yürütme kayıtlarını filtre ve sayfalama ile listeler.
async def executions(s: AsyncSession, viewer: Viewer, *, rng: str | None = "24h", middleware: str | None = None,
                     hook: str | None = None, decision: str | None = None, result: str | None = None,
                     run_id: str | None = None, target: str | None = None, tool_call_id: str | None = None,
                     entry_type: str | None = "middleware", limit: int = 50, offset: int = 0) -> dict:
    conds = [visible(viewer)] + ([E.started_at >= since_of(rng)] if not run_id and not tool_call_id else [])
    for col, v in ((E.middleware, middleware), (E.hook, hook), (E.decision, decision), (E.result, result),
                   (E.target, target), (E.tool_call_id, tool_call_id),
                   (E.entry_type, entry_type)):
        if v:
            conds.append(col == v)
    if run_id:                                           # bağlı çalıştırmalar da dahil (sohbet turu ↔ analiz)
        from ..services import run_links
        conds.append(E.run_id.in_(await run_links.family(s, run_id, viewer)))
    total = (await s.execute(select(func.count()).select_from(E).where(*conds))).scalar_one()
    rows = (await s.execute(select(E).where(*conds).order_by(E.started_at.desc(), E.sequence.desc())
                            .limit(min(max(limit, 1), 200)).offset(max(offset, 0)))).scalars()
    return {"total": total, "items": [view(r) for r in rows], "limit": limit, "offset": offset}


# Tek bir yürütme kaydını bağlantılarıyla döner.
async def execution(s: AsyncSession, eid, viewer: Viewer) -> dict:
    r = (await s.execute(select(E).where(E.id == eid, visible(viewer)))).scalar_one_or_none()
    if r is None:
        raise service.MiddlewareError(404, "execution bulunamadı")
    out = view(r, full=True)
    parent = await s.get(E, r.parent_execution_id) if r.parent_execution_id else None
    out["parent"] = view(parent) if parent is not None else None
    out["links"] = _links(r)
    return out


# Yürütme kaydının Agent Trace, timeline ve MCP çağrısı bağlantılarını üretir.
def _links(r: E) -> dict:
    return {"agent_trace": f"/agent-trace/{r.run_id}" if r.run_id else None,
            "timeline": f"/agent-middleware?tab=timeline&run={r.run_id}" if r.run_id else None,
            "mcp_call": f"/mcp-calls?call={r.tool_call_id}" if r.tool_call_id else None,
            "llm_monitoring": "/llm" if r.target_kind == "model" else None}


# Middleware kaydı olan çalıştırmaları listeler.
async def runs(s: AsyncSession, viewer: Viewer, rng: str | None = "24h", limit: int = 50, offset: int = 0,
               kind: str | None = None) -> dict:
    conds = [E.entry_type == "agent", E.started_at >= since_of(rng), visible(viewer)]
    if kind:
        conds.append(E.run_kind == kind)
    total = (await s.execute(select(func.count()).select_from(E).where(*conds))).scalar_one()
    rows = (await s.execute(select(E).where(*conds).order_by(E.started_at.desc()).limit(min(limit, 200))
                            .offset(offset))).scalars()
    items = []
    for r in rows:
        v = view(r)
        v["lost_records"] = (r.extra or {}).get("lost_records")
        items.append(v)
    if items:
        ids = [i["run_id"] for i in items]
        agg = {rid: (n, bl, er) for rid, n, bl, er in (await s.execute(
            select(E.run_id, func.count().filter(E.entry_type == "middleware"),
                   func.count().filter(E.decision == "block"),
                   func.count().filter(and_(E.result == "error", E.entry_type == "middleware")))
            .where(E.run_id.in_(ids)).group_by(E.run_id))).all()}
        for i in items:
            n, bl, er = agg.get(i["run_id"], (0, 0, 0))
            i.update(executions=n, blocked=bl, errors=er)
    return {"total": total, "items": items}


# Bir çalıştırmanın yürütmelerini gerçek sırasıyla parent/child ağacı olarak döner.
async def timeline(s: AsyncSession, run_id: str, viewer: Viewer) -> dict:
    """Gerçek yürütme sırası: `sequence` (run içi monoton sayaç) + parent/child ağacı. Zaman damgasına göre sıralanmaz.
    Paralel tool çağrıları aynı parent (run kökü) altında kardeş zarflardır; iç içe wrapper'lar depth ile görünür.
    İç run'lar (ör. sohbet turunun başlattığı analiz) kendi ağaçlarıyla, başladıkları anda üst run'ın ağacına eklenir:
    sıra numarası run'a özgü olduğundan iki run'ın kayıtları arasındaki sıra başlangıç zamanından gelir."""
    rows, roots, root, nested = await _run_tree(s, run_id, viewer, 0)
    if not rows:
        raise service.MiddlewareError(404, "bu run için middleware kaydı yok")
    parent = None
    if root is not None and root.parent_execution_id:
        p = (await s.execute(select(E).where(E.id == root.parent_execution_id, visible(viewer)))).scalar_one_or_none()
        parent = {"run_id": p.run_id, "run_kind": p.run_kind} if p is not None and p.run_id else None
    parallel = _parallel_groups(rows)
    return {"run_id": run_id, "root": view(root) if root else None,
            "status": root.outcome if root else "running_or_unknown", "tree": roots, "count": len(rows),
            "nested_runs": nested, "parent_run": parent, "parallel_groups": parallel,
            "config_versions": (root.extra or {}).get("config_versions") if root else None,
            "lost_records": (root.extra or {}).get("lost_records") if root else None,
            "ordering": "sequence + parent_execution_id (zaman damgası değil)"}


# Bir run'ın (iç run'larıyla birlikte) ayak izi: kaç model / tool çağrısı, middleware, guardrail, hafıza, token.
async def footprint(s: AsyncSession, run_id: str, viewer: Viewer) -> dict:
    """AI Danışma'da yanıtın altındaki "bu yanıt nasıl üretildi" özeti. Yalnız kayıtlı değerler sayılır; kaydı
    olmayan alan 0 / None döner. Sohbet turunda analiz iç run'dır: sayılar turun tamamını kapsar."""
    root = (await s.execute(select(E).where(E.run_id == run_id, E.entry_type == "agent", visible(viewer))
                            .order_by(E.started_at))).scalars().first()
    if root is None:
        raise service.MiddlewareError(404, "bu run için middleware kaydı yok")
    inner = [r for r in (await s.execute(select(E.run_id, E.run_kind).where(
        E.entry_type == "agent", E.parent_execution_id == root.id, visible(viewer)).order_by(E.started_at))).all()
        if r.run_id and r.run_id != run_id]
    ids = [run_id, *[r.run_id for r in inner]]
    hit = or_(E.decision.in_(("block", "modify", "short_circuit")), E.result == "error")
    calls = {k: (n, err) for k, n, err in (await s.execute(
        select(E.target_kind, func.count(), func.count().filter(E.result == "error"))
        .where(E.run_id.in_(ids), E.entry_type == "call").group_by(E.target_kind))).all()}
    mw_n, mw_hit = (await s.execute(select(func.count(), func.count().filter(hit)).where(
        E.run_id.in_(ids), E.entry_type == "middleware"))).one()
    gr = {d: int(n or 0) for d, n in (await s.execute(
        select(G.decision, func.sum(G.count)).where(G.run_id.in_(ids)).group_by(G.decision))).all()}
    # LLM kullanımı: sohbet turunda kayıt kimliği "chat-" öneki olmadan yazılır
    usage_ids = ids + [i[5:] for i in ids if i.startswith("chat-")]
    u_n, u_in, u_out = (await s.execute(select(
        func.count(), func.coalesce(func.sum(LlmUsage.input_tokens), 0),
        func.coalesce(func.sum(LlmUsage.output_tokens), 0)).where(LlmUsage.run_id.in_(usage_ids)))).one()
    m_n, m_ret = (await s.execute(select(func.count(), func.coalesce(func.sum(MemoryRetrieval.returned_count), 0))
                                  .where(MemoryRetrieval.run_id.in_(ids)))).one()
    ctx_n = (await s.execute(select(func.count()).select_from(LlmContextCall)
                             .where(LlmContextCall.run_id.in_(ids)))).scalar_one()
    ms = (root.ended_at - root.started_at).total_seconds() * 1000 if root.ended_at else None
    return {"run_id": run_id, "run_kind": root.run_kind, "status": root.outcome, "duration_ms": _f(ms),
            "inner_runs": [{"run_id": r.run_id, "run_kind": r.run_kind} for r in inner],
            "model_calls": calls.get("model", (0, 0))[0], "tool_calls": calls.get("tool", (0, 0))[0],
            "tool_errors": calls.get("tool", (0, 0))[1],
            "middleware": {"executions": mw_n, "interventions": mw_hit},
            "guardrails": {"evaluations": sum(gr.values()),
                           "violations": sum(n for d, n in gr.items() if d != "passed"), "by_decision": gr},
            "llm": {"records": u_n, "input_tokens": int(u_in), "output_tokens": int(u_out)},
            "memory": {"retrievals": m_n, "returned": int(m_ret)}, "context_windows": ctx_n}


# Bir run'ın kayıtlarını ağaç olarak kurar; iç run'ların ağaçlarını başlangıç zamanına göre içine yerleştirir.
async def _run_tree(s: AsyncSession, run_id: str, viewer: Viewer, level: int) -> tuple[list[E], list[dict], E | None, list[dict]]:
    rows = list((await s.execute(select(E).where(E.run_id == run_id, visible(viewer)).order_by(E.sequence))).scalars())
    if not rows:
        return [], [], None, []
    nodes = {str(r.id): {**_tview(r), "children": []} for r in rows}
    for cid, items in (await _guardrails(s, rows)).items():
        nodes[cid]["guardrails"] = items
    roots = []
    for r in rows:
        n = nodes[str(r.id)]
        p = str(r.parent_execution_id) if r.parent_execution_id else None
        if p and p in nodes:
            nodes[p]["children"].append(n)
        else:
            roots.append(n)

    # Ağaç düğümlerini sıra numarasına göre özyinelemeli sıralar.
    def sort(ns):
        ns.sort(key=lambda x: x["sequence"])
        for x in ns:
            sort(x["children"])
    sort(roots)
    root = next((r for r in rows if r.entry_type == "agent"), None)
    inner = list((await s.execute(select(E).where(E.entry_type == "agent", visible(viewer),
                                                  E.parent_execution_id == root.id).order_by(E.started_at))).scalars()) \
        if root is not None else []
    if level < 3:
        for r in inner:
            if not r.run_id or r.run_id == run_id:
                continue
            sub_rows, sub_roots, _, _ = await _run_tree(s, r.run_id, viewer, level + 1)
            kids = nodes[str(root.id)]["children"]
            for sub in sub_roots:
                sub["nested"] = True
                at = sum(1 for k in kids if k["started_at"] <= sub["started_at"])
                kids.insert(at, sub)
            rows = rows + sub_rows
    return rows, roots, root, [view(r) for r in inner]


# Timeline düğümü: kayıt + `extra` içindeki süre ayrımı (wrap giriş / çıkış, çağrı toplamı).
def _tview(r: E) -> dict:
    x = r.extra or {}
    call = r.entry_type == "call"
    return {**view(r), "pre_ms": _f(x.get("pre_ms")), "post_ms": _f(x.get("post_ms")),
            "total_ms": _f(x.get("total_ms")) if call else None, "stream": bool(x.get("stream")) if call else None,
            "attempts": len(x["attempts"]) if call and isinstance(x.get("attempts"), list) else None,
            "guardrails": []}


# Çağrı zarflarına bağlı guardrail değerlendirmelerini döner (zarf kimliği → liste).
async def _guardrails(s: AsyncSession, rows: list[E]) -> dict[str, list[dict]]:
    """Yalnız `passed` olmayan değerlendirmeler: geçenler run başına (policy, stage) tek satırda toplandığı için tek
    bir çağrıya bağlanamaz. Middleware'e bağlı (`bound_to = middleware:*`) kayıtlar zaten middleware satırıdır."""
    calls = [r for r in rows if r.entry_type == "call"]
    llm = {str(r.id): str(r.id) for r in calls if r.target_kind == "model"}
    mcp = {r.tool_call_id: str(r.id) for r in calls if r.target_kind == "tool" and r.tool_call_id}
    conds = ([G.llm_call_id.in_(list(llm))] if llm else []) + ([G.mcp_call_id.in_(list(mcp))] if mcp else [])
    if not conds:
        return {}
    out: dict[str, list[dict]] = {}
    for g in (await s.execute(select(G).where(
            or_(*conds), G.decision != "passed",
            or_(G.bound_to.is_(None), not_(G.bound_to.like("middleware:%")))).order_by(G.ts))).scalars():
        cid = llm.get(g.llm_call_id or "") or mcp.get(g.mcp_call_id or "")
        if cid:
            out.setdefault(cid, []).append({
                "evaluation_id": str(g.id), "stage": g.stage, "policy_key": g.policy_key, "decision": g.decision,
                "enforced": g.enforced, "severity": g.severity, "reason": g.reason, "code": g.code,
                "duration_ms": _f(g.duration_ms)})
    return out


# Zaman aralığı örtüşen (eşzamanlı çalışan) tool çağrılarını gruplar.
def _parallel_groups(rows: list[E]) -> list[list[str]]:
    """Zaman aralığı örtüşen tool zarfları (gerçekten eşzamanlı çalışanlar). Yalnız bilgi amaçlıdır."""
    calls = sorted([r for r in rows if r.entry_type == "call" and r.target_kind == "tool" and r.ended_at],
                   key=lambda r: r.started_at)
    groups, cur, cur_end = [], [], None
    for r in calls:
        if cur and r.started_at < cur_end:
            cur.append(str(r.id))
            cur_end = max(cur_end, r.ended_at)
        else:
            if len(cur) > 1:
                groups.append(cur)
            cur, cur_end = [str(r.id)], r.ended_at
    if len(cur) > 1:
        groups.append(cur)
    return groups


# Saklama süresi dolan yürütme kayıtlarını siler.
async def retention(s: AsyncSession, days: int) -> int:
    from sqlalchemy import delete
    cutoff = datetime.now(timezone.utc) - timedelta(days=max(int(days), 1))
    res = await s.execute(delete(E).where(E.started_at < cutoff))
    return res.rowcount or 0
