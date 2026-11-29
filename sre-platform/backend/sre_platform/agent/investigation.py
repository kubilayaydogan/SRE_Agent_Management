"""Araştırma yürütücüsü: mevcut airlab_agent LangGraph analizini (değiştirmeden) bir thread'de çalıştırır,
MCP sorgu olaylarını ve düğüm ilerlemesini asyncio kuyruğuna köprüler; her araç çağrısını
`agent_tool_executions` tablosuna yazar ve SSE olayı olarak yayar. Sonuç raporu araştırma kaydına işlenir.

Sınırlar (Settings > Agent; koşu başında dondurulur, investigations.config_snapshot'a yazılır): genel zaman aşımı,
sorgu bütçesi (max_queries_per_run), ek kanıt turu sınırı (max_iterations), LangGraph recursion_limit.
İptal düğüm sınırlarında uygulanır.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any

from airlab_agent.graph import run_analysis
from airlab_agent.mcp_gateway import safe_error_summary
from airlab_agent.redact import redact_text

from ..db.models import Investigation, ToolExecution, ToolStatus
from ..db.session import transaction
from ..repositories import investigations
from .events import NODE_MESSAGE, SIGNAL_STEP

log = logging.getLogger("sre.investigation")
FAILED_STATUSES = {"ERROR", "PERMISSION", "UNAVAILABLE", "TIMEOUT", "CANCELLED"}
# Analiz aralığının kaynağı (trace'te plan adımında görünür)
WINDOW_SOURCE = {"chat": "user_question", "manual": "user", "scheduled": "scheduler", "watch": "watch"}


class Cancelled(Exception):
    pass


class InvestigationTimeout(Exception):
    pass


_MW_SESSION: ContextVar = ContextVar("sre_mw_session", default=None)
_GR_SESSION: ContextVar = ContextVar("sre_gr_session", default=None)


class InvestigationRunner:
    # Runtime'ı bağlar.
    def __init__(self, rt):
        self.rt = rt

    # Investigation'ı memory ve middleware bağlamı içinde çalıştırır.
    async def run(self, inv_id: uuid.UUID, **kw) -> tuple[Investigation, dict | None]:
        """Memory event korelasyonu (run_id, thread_id, ayar snapshot'ı) koşu boyunca bağlanır ve koşu bitince
        çağıranın bağlamına (ör. sohbet turu) geri döner."""
        from airlab_agent import middleware as mw

        from ..memory import events as mem_events
        token = mem_events.CTX.set(mem_events.CTX.get())
        mw_token = mw.RUN.set(mw.RUN.get())             # middleware run bağlamı koşu sonunda çağırana geri döner
        from airlab_agent.guardrails import runtime as gr
        gr_token = gr.RUN.set(gr.RUN.get())             # guardrail run bağlamı da çağırana geri döner
        sess_token = _MW_SESSION.set(None)
        gsess_token = _GR_SESSION.set(None)
        failed: tuple[str, str] | None = None
        try:
            return await self._run(inv_id, **kw)
        except BaseException as e:
            failed = ("cancelled" if isinstance(e, asyncio.CancelledError) else "failed",
                      redact_text(f"{type(e).__name__}: {e}"))
            raise
        finally:
            # Middleware run'ı koşunun EN SONUNDA kapanır (correlation dahil tüm MCP / LLM çağrıları run içinde)
            msess = _MW_SESSION.get()
            if msess is not None:
                try:
                    await msess.finish(*(getattr(msess, "final", None) or failed or ("completed", None)))
                except BaseException:  # noqa: BLE001 — kayıt kapanışı koşu sonucunu değiştirmez
                    log.exception("middleware run kapanışı başarısız")
            gsess = _GR_SESSION.get()
            if gsess is not None:
                try:
                    msess_final = getattr(msess, "final", None) if msess is not None else None
                    gsess.finish((msess_final or failed or ("completed", None))[0])
                except BaseException:  # noqa: BLE001
                    log.exception("guardrail run kapanışı başarısız")
            _GR_SESSION.reset(gsess_token)
            gr.RUN.reset(gr_token)
            _MW_SESSION.reset(sess_token)
            mw.RUN.reset(mw_token)
            mem_events.CTX.reset(token)

    # Analiz graph'ını thread'de koşturur; olayları işler ve sonucu veritabanına yazar.
    async def _run(self, inv_id: uuid.UUID, *, emit, cancel: threading.Event | None = None,
                   question: str | None = None, mode: str = "chat", core_llm=None,
                   notes: list[str] | None = None, rc=None,
                   window_source: str | None = None) -> tuple[Investigation, dict | None]:
        cancel = cancel or threading.Event()
        sm = self.rt.sm
        from ..settings import runtime as srt
        if rc is None:                                  # sohbet turu kendi yapılandırmasını verir (aynı trace kararı)
            async with transaction(sm) as s:
                trig = (await investigations.get(s, inv_id)).trigger
            # Koşu başına DEĞİŞMEZ yapılandırma: koşu sürerken yapılan ayar değişiklikleri bu koşuyu etkilemez.
            rc = await srt.run_config(self.rt, trigger=getattr(trig, "value", str(trig)))
            srt.apply_llm(self.rt, rc)                  # görev profilleri + arayüzde seçilen model
        notes = list(notes or []) + rc.notes
        llm_requested = core_llm is not None
        if core_llm is not None and not rc.llm_rca:
            core_llm = None
            if not rc.effective["agent"]["llm_enabled"]:
                notes.append("LLM ayarlardan kapalı; deterministik açıklama")
        async with transaction(sm) as s:
            inv = await investigations.get(s, inv_id)
            await investigations.mark_running(s, inv)
            # Koşuya özel LLM kullanımı (çalıştırmaya özel seçim / zamanlama ayarı / Settings) snapshot'a yazılır
            snap = {**rc.snapshot, "llm": {**rc.snapshot["llm"], "run": srt.llm_run(
                rc, mode=mode, requested=llm_requested, used=core_llm is not None)}}
            inv.config_snapshot = snap
            run_id, start, end = inv.run_id, inv.window_start, inv.window_end
            trigger = getattr(inv.trigger, "value", str(inv.trigger))
            from ..services.langsmith_trace import previous_attempts
            trace_meta = {"investigation_id": str(inv_id), "trigger": trigger,
                          "conversation_id": str(inv.conversation_id) if inv.conversation_id else None,
                          "application_id": inv.application_id,
                          "environment": (rc.effective.get("observability") or {}).get("environment_tag"),
                          "attempt": await previous_attempts(s, run_id) + 1}
            window_source = window_source or WINDOW_SOURCE.get(trigger, "default")
            conversation_id = inv.conversation_id
            trace_tags = [f"trigger:{trace_meta['trigger']}"] +                 ([f"env:{trace_meta['environment']}"] if trace_meta.get("environment") else [])
            baseline = (inv.baseline_start, inv.baseline_end) if inv.baseline_start else None
        await emit("investigation_started", {"investigation_id": str(inv_id), "run_id": run_id,
                                             "window": [start.isoformat(), end.isoformat()],
                                             "baseline": [b.isoformat() for b in baseline] if baseline else None})
        await emit("agent_thinking", {"step": "start", "message": "Dynatrace MCP üzerinden uygulama, PostgreSQL, log, "
                                                                  "trace ve host signal'leri için query çalıştırılıyor."})
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue()

        # Thread'den event loop'taki kuyruğa güvenli biçimde öğe ekler.
        def put(item):
            loop.call_soon_threadsafe(q.put_nowait, item)

        # MCP gateway olayını kuyruğa ekler.
        def on_tool(ev: dict):
            put(("tool", ev))

        # Node güncellemesini kuyruğa ekler; iptal istendiyse çalıştırmayı keser.
        def on_node(name: str, update: dict):
            put(("node", name, {"status": update.get("status"), "iterations": update.get("iterations")}))
            if cancel.is_set():
                raise Cancelled()

        agent = rc.agent
        # Agent Trace: sohbet turunun içindeyse üst run'a bağlanır (ACTIVE = sohbet kaydedicisi)
        from airlab_agent.agent_trace import ACTIVE
        from ..services import agent_trace as atrace
        parent = ACTIVE.get()
        att = await atrace.attempt_for(self.rt.sm, run_id) if atrace.enabled() else 1
        tsess = await atrace.start(self.rt, run_id=run_id if att == 1 else f"{run_id}-a{att}", kind="analysis",
                                   graph="airlab-sre-analysis", trigger=trigger, investigation_id=inv_id,
                                   conversation_id=conversation_id, thread_id=run_id,
                                   parent_run_id=parent.run_id if parent else None, platform_run_id=run_id,
                                   attempt=att)
        from ..memory import events as mem_events
        _mc = mem_events.current()
        mem_events.CTX.set(mem_events.MemCtx(
            run_id=tsess.run_id if tsess else run_id, thread_id=run_id, trace_id=str(inv_id), node=None,
            correlation_id=run_id, user_id=_mc.user_id, cfg=(rc.effective or {}).get("agent_memory") or {}))
        from ..middleware import runtime as mw_rt
        msess = None
        try:                                        # middleware bağlamı: snapshot + before_agent (custom run wrapper)
            msess = await mw_rt.start(self.rt, rc, run_id=tsess.run_id if tsess else run_id, kind="analysis",
                                      graph="airlab-sre-analysis", thread_id=run_id, trace_id=str(inv_id),
                                      user_id=_mc.user_id)
            _MW_SESSION.set(msess)
        except Exception:  # noqa: BLE001 — kayıt başlatılamadı; zorunlu middleware'ler kod varsayılanıyla çalışır
            log.exception("middleware run bağlamı başlatılamadı")
        # Guardrails: koşu bağlamı + before_agent (girdi, eşzamanlılık, kill switch). Sohbet içinden gelen analizde
        # soru sohbet turunda zaten değerlendirildi (tekrar ihlal üretilmez).
        from airlab_agent.guardrails import runtime as gr
        from airlab_agent.guardrails.model import GuardrailBlocked
        from ..guardrails import runtime as g_rt
        try:
            _GR_SESSION.set(await g_rt.start(
                self.rt, kind="investigation", run_id=tsess.run_id if tsess else run_id, thread_id=run_id,
                trace_id=str(inv_id), user_id=_mc.user_id, input_text=question or "",
                environment=trace_meta.get("environment"), check_input=gr.RUN.get() is None, self_counted=True))
        except GuardrailBlocked as e:
            msg = "guardrail engelledi: " + g_rt.blocked_message(e)
            if tsess is not None:
                await tsess.finish("failed", msg)
            if msess is not None:
                msess.final = ("failed", msg)
            async with transaction(sm) as s:
                await investigations.fail(s, await investigations.get(s, inv_id), msg)
            await emit("error", {"code": e.code, "message": msg, "investigation_id": str(inv_id)})
            async with transaction(sm) as s:
                return await investigations.get(s, inv_id), None
        except Exception:  # noqa: BLE001 — bağlam kurulamadı: hook'lar süreç snapshot'ıyla (kayıtsız) çalışır
            log.exception("guardrail run bağlamı başlatılamadı")
        use_llm = core_llm is not None
        gw_factory = rc.gateway_factory
        callbacks = (self.rt.callbacks or getattr(core_llm, "callbacks", None)) if rc.trace else []
        trace_meta["config_hash"] = rc.snapshot["hash"]
        kw = dict(llm=core_llm, question=question, mode=mode, notes=notes, run_id=run_id, use_llm=use_llm,
                  baseline=baseline, checkpointer=self.rt.saver, persist_files=False, on_node=on_node,
                  callbacks=callbacks, recursion_limit=rc.recursion_limit, trace_run_id=inv_id,
                  trace_metadata=trace_meta, trace_tags=trace_tags, window_source=window_source,
                  trace_recorder=tsess.recorder if tsess else None)
        args = (agent, lambda: gw_factory(on_event=on_tool), start, end)
        if rc.trace:
            fut = asyncio.ensure_future(asyncio.to_thread(run_analysis, *args, **kw))
        else:                                       # sampling dışı / kapalı: LLM çağrıları da trace göndermez
            from airlab_agent.tracing import without_tracing
            fut = asyncio.ensure_future(asyncio.to_thread(without_tracing, run_analysis, *args, **kw))
        rows: dict[str, uuid.UUID] = {}
        node_t = [time.monotonic()]
        deadline = loop.time() + rc.timeout_s
        timed_out = False
        while True:
            if fut.done() and q.empty():
                break
            try:
                item = await asyncio.wait_for(q.get(), 0.25)
            except TimeoutError:
                if loop.time() > deadline and not fut.done():
                    cancel.set()
                    timed_out = True
                    break
                continue
            try:
                await self._handle(item, inv_id, rows, node_t, emit)
            except Exception:  # noqa: BLE001 — olay işleme hatası analizi durdurmaz
                log.exception("olay işlenemedi")

        error, cancelled, state = None, False, None
        if timed_out:
            error = f"investigation timeout ({rc.timeout_s} sn)"
            fut.add_done_callback(lambda f: f.exception())          # arka plandaki thread'in sonucu yok sayılır
        else:
            try:
                state = fut.result()
            except Cancelled:
                cancelled, error = True, "kullanıcı tarafından iptal edildi"
            except Exception as e:  # noqa: BLE001
                error = redact_text(f"{type(e).__name__}: {e}")
                log.exception("analiz başarısız")
        if tsess is not None:
            await tsess.finish("failed" if error else "completed", error)
        if msess is not None:                       # after_agent yalnız normal tamamlanmada; kapanış run() sonunda
            msess.final = ("cancelled" if cancelled else "timeout" if timed_out else
                           "failed" if error else "completed", error)
        # açık kalan araç kayıtlarını kapat
        if rows:
            async with transaction(sm) as s:
                for rid in rows.values():
                    t = await s.get(ToolExecution, rid)
                    if t and t.execution_status == ToolStatus.STARTED:
                        await investigations.tool_finished(s, t, ok=False, error=error or "sonuç alınamadı")
        report = (state or {}).get("report")
        if rc.trace:                                # platform run_id ↔ LangSmith run/trace eşlemesi (hata olsa da)
            from ..services.langsmith_trace import record_link
            await record_link(self.rt, platform_run_id=run_id, kind="analysis", run_id=inv_id, investigation_id=inv_id,
                              conversation_id=conversation_id, thread_id=run_id, trigger=trace_meta["trigger"],
                              mode=mode)
        async with transaction(sm) as s:
            inv = await investigations.get(s, inv_id)
            if report and not error:
                await investigations.complete(s, inv, report)
            else:
                await investigations.fail(s, inv, error or "rapor üretilmedi", cancelled=cancelled)
        if report and not error:
            await self._memory_context(inv_id, rc)
        if mode != "chat":                          # sohbette tur sonunda (chat._finish) tek seferde yazılır
            from ..security import llm_usage
            await llm_usage.persist(sm, run_id=run_id, trigger=trace_meta["trigger"], investigation_id=inv_id)
        if report and not error and not cancel.is_set():
            try:
                await self._correlate(inv_id, start, end, emit, rc)
            except Exception:  # noqa: BLE001 — ek kanıt toplanamazsa analiz sonucu geçerli kalır
                log.exception("evidence correlation başarısız")
        if report and not error and rc.trace:
            from ..services.langsmith_trace import record_outcome
            await record_outcome(self.rt, inv_id)
        # Sohbette RCA metni bu adımdan sonra yazılır; bildirim orada (chat.respond) gönderilir.
        if report and not error and mode != "chat":
            from ..services.slack_notify import notify_rca
            await notify_rca(self.rt, inv_id)
        if error:
            await emit("error", {"code": "cancelled" if cancelled else "timeout" if timed_out else "analysis_failed",
                                 "message": error, "investigation_id": str(inv_id)})
        return inv, report

    # Açıksa, benzer geçmiş kayıtları analiz için memory bağlamı olarak hazırlar.
    async def _memory_context(self, inv_id: uuid.UUID, rc) -> None:
        """SRE incident analizi memory akışı (Settings: analysis_memory_enabled, varsayılan KAPALI).

        Güncel telemetry analizi BİTTİKTEN sonra benzer episode'lar, ilgili semantic olgular (topology) ve onaylı
        runbook'lar aranır ve rapora `memory_context` olarak eklenir. Bu bölüm evidence DEĞİLDİR: risk skoru,
        mechanism ve LLM açıklama girdisi (analysis_payload) değişmez. Hata analizi etkilemez."""
        cfg = (rc.effective or {}).get("agent_memory") or {}
        if not (cfg.get("memory_enabled", True) and cfg.get("analysis_memory_enabled", False)
                and cfg.get("long_term_enabled", True) and self.rt.memory is not None):
            return
        from ..memory import events as mem_events
        try:
            async with transaction(self.rt.sm) as s:
                inv = await investigations.get(s, inv_id)
                apps = sorted(set(inv.source_apps) | set(inv.affected_apps))
                mech = inv.primary_mechanism
            with mem_events.bind(node="memory_context"):
                kw = {"origin": "analysis"} if hasattr(self.rt.memory, "semantic_records") else {}
                mem = await self.rt.memory.recall(user_id=None, question=f"investigation {inv_id}",
                                                  scope=["investigations", "incidents", "runbooks", "known_issues"],
                                                  apps=apps, mechanism=mech, exclude_investigation=inv_id, **kw)
            keep = {k: mem[k] for k in ("episodes", "current_symptoms", "runbooks", "known_issues", "semantic",
                                        "incidents") if mem.get(k)}
            async with transaction(self.rt.sm) as s:
                inv = await investigations.get(s, inv_id)
                rep = dict(inv.report or {})
                rep["memory_context"] = {"note": "Historical context — evidence değildir; risk skoru ve mechanism "
                                                 "güncel telemetriden hesaplandı.", **keep}
                inv.report = rep
            from ..memory.observed import record_injection
            record_injection(section="report.memory_context", before=keep, after=keep, formatted=None, dropped=[],
                             budget={}, injected=False, reason="rapora eklendi (LLM isteğine eklenmedi)",
                             llm_task=None)
        except Exception as e:  # noqa: BLE001 — memory hatası analizi etkilemez (kontrollü degradation)
            log.warning("analysis memory context eklenemedi: %s", type(e).__name__)
            mem_events.publish("MEMORY_BACKEND_ERROR", status="error", error=e, node="memory_context")

    # Yavaş trace kimliklerini ve Davis problem'lerini ek evidence olarak ekler.
    async def _correlate(self, inv_id: uuid.UUID, start, end, emit, rc=None) -> None:
        """Yavaş trace kimlikleri + Davis problemleri → ek kanıt (puanlamayı değiştirmez)."""
        from ..services import correlation
        await emit("agent_thinking", {"step": "traces", "message": "En yavaş isteklerin trace kimlikleri ve Davis "
                                                                   "problem'leri evidence'a ekleniyor."})
        events: list[dict] = []
        gw = (rc.gateway_factory if rc else self.rt.gateway_factory)(on_event=events.append)
        rows: dict[str, uuid.UUID] = {}
        try:
            res = await asyncio.to_thread(gw.run_many,
                                          correlation.queries(start, end, rc.agent.cfg if rc else self.rt.agent.cfg))
        finally:                                  # MCP erişilemese de gönderilen çağrılar kayda geçer
            for ev in events:
                await self._handle(("tool", ev), inv_id, rows, [time.monotonic()], emit, step_override="traces")
        items = correlation.evidence(res, end)
        async with transaction(self.rt.sm) as s:
            await investigations.upsert_evidence(s, inv_id, items)
        for it in items:
            if it.get("data_status") == "OK":
                await emit("evidence_found", {"evidence_key": it["key"], "signal": it["signal"], "step": "traces",
                                              "records": 1, "trace_id": it.get("trace_id"),
                                              "dynatrace_query_id": it.get("dynatrace_query_id")})

    # Kuyruktaki tool ya da node olayını tool kaydına ve kullanıcı olayına çevirir.
    async def _handle(self, item: tuple, inv_id: uuid.UUID, rows: dict, node_t: list, emit,
                      step_override: str | None = None) -> None:
        kind = item[0]
        if kind == "tool":
            ev = item[1]
            key = ev["key"]
            step = SIGNAL_STEP.get(key, "extra")
            step = step_override or step
            call_id = _uuid(ev.get("mcp_call_id"))
            # Ham DQL çağrı kaydına yazılmaz: yalnız kimlikler; istek önizlemesi request_preview kolonunda
            args = {"query_key": key, **({"mcp_call_id": str(call_id)} if call_id else {}),
                    **({"langsmith_span": True} if ev.get("traced") else {})}
            mcp = mcp_fields(ev)
            tid = call_id or rows.get(key) or uuid.uuid4()
            if ev["phase"] == "start":
                try:
                    async with transaction(self.rt.sm) as s:
                        # Çağrı kaydının kimliği = gateway'in mcp_call_id'si = LangSmith tool span kimliği
                        t = await investigations.tool_started(s, inv_id, ev.get("tool", "execute-dql"), step=step,
                                                              signal=key, arguments=args, id=tid, mcp=mcp)
                        rows[key] = t.id
                except Exception:  # noqa: BLE001 — çağrı kaydı yazılamazsa analiz sonucu değişmez
                    log.warning("MCP çağrı kaydı yazılamadı (start, %s)", key, exc_info=True)
                await emit("tool_started", {"id": str(tid), "tool": ev.get("tool", "execute-dql"), "signal": key,
                                            "step": step, "mcp_call_id": str(tid)})
                return
            status = ev.get("status")
            ok = status not in FAILED_STATUSES
            err = ev.get("error_summary") or (safe_error_summary(ev.get("error")) if ev.get("error") else None)
            tid = rows.pop(key, None) or tid
            try:
                async with transaction(self.rt.sm) as s:
                    t = await s.get(ToolExecution, tid)
                    if t is not None:
                        await investigations.tool_finished(s, t, ok=ok, duration_ms=ev.get("elapsed_ms"),
                                                           result_status=status, record_count=ev.get("records"),
                                                           query_id=ev.get("query_id"),
                                                           evidence_key=ev.get("evidence_id"), error=err,
                                                           skipped=status == "SKIPPED_BUDGET", mcp=mcp)
                    else:
                        await investigations.record_tool(s, inv_id, ev.get("tool", "execute-dql"), ok=ok, step=step,
                                                         signal=key, arguments=args, result_status=status,
                                                         record_count=ev.get("records"), error=err,
                                                         skipped=status == "SKIPPED_BUDGET",
                                                         duration_ms=ev.get("elapsed_ms"), id=tid, mcp=mcp)
            except Exception:  # noqa: BLE001 — çağrı kaydı yazılamazsa analiz sonucu değişmez
                log.warning("MCP çağrı kaydı yazılamadı (end, %s)", key, exc_info=True)
            data = {"id": str(tid), "tool": ev.get("tool", "execute-dql"), "signal": key, "step": step,
                    "status": status, "outcome": ev.get("outcome"), "attempts": ev.get("attempts"),
                    "mcp_call_id": str(tid), "records": ev.get("records"), "duration_ms": ev.get("elapsed_ms"),
                    "dynatrace_query_id": ev.get("query_id")}
            if ok:
                await emit("tool_completed", data)
                if status == "OK" and ev.get("records"):
                    await emit("evidence_found", {"evidence_key": ev.get("evidence_id"), "signal": key, "step": step,
                                                  "records": ev.get("records"), "dynatrace_query_id": ev.get("query_id")})
            else:
                await emit("tool_failed", {**data, "error": err})
            return
        if kind == "node":
            name, info = item[1], item[2]
            now = time.monotonic()
            dur = int((now - node_t[0]) * 1000)
            node_t[0] = now
            if name == "analyze":
                async with transaction(self.rt.sm) as s:
                    await investigations.record_tool(s, inv_id, "airlab:correlate", ok=True, step="correlate",
                                                     duration_ms=dur, result_status=info.get("status"))
            msg = NODE_MESSAGE.get(name)
            if msg:
                await emit("agent_thinking", {"step": {"analyze": "correlate", "extra_evidence": "extra",
                                                       "explain": "rca", "finalize": "rca"}.get(name, name),
                                              "node": name, "message": msg})


# Gateway olayından tool kaydının MCP alanlarını çıkarır.
def mcp_fields(ev: dict) -> dict:
    """Gateway olayından çağrı kaydının MCP alanları. Gönderilmeyen çağrıda (sent=False) mcp_method yazılmaz."""
    out = {"connector": ev.get("connector"), "request_preview": ev.get("request_preview"),
           "outcome": ev.get("outcome"), "http_status": ev.get("http_status"), "attempts": ev.get("attempt_log")}
    if ev.get("sent", True) and ev.get("phase") in ("start", "end") and ev.get("request_preview") is not None:
        out["mcp_method"] = "tools/call"
    return {k: v for k, v in out.items() if v is not None}


# Değeri UUID'ye çevirir; geçersizse None döner.
def _uuid(v) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(v)) if v else None
    except ValueError:
        return None


# Şu anki UTC zamanını döner.
def now_utc() -> datetime:
    return datetime.now(timezone.utc)


# Investigation ve rapordan kısa sonuç özetini üretir.
def summary_of(inv: Investigation, report: dict | None) -> dict[str, Any]:
    r = report or {}
    return {"investigation_id": str(inv.id), "run_id": inv.run_id, "status": inv.status.value,
            "severity": inv.severity.value, "risk_score": float(inv.risk_score) if inv.risk_score is not None else None,
            "data_coverage": float(inv.data_coverage) if inv.data_coverage is not None else None,
            "mechanism": inv.primary_mechanism, "confidence": inv.confidence.value if inv.confidence else None,
            "source_apps": inv.source_apps, "affected_apps": inv.affected_apps,
            "window": [inv.window_start.isoformat(), inv.window_end.isoformat()],
            "data_gaps": (r.get("data_gaps") or [])[:10], "impacted": list((r.get("impacted") or {}).keys()),
            "duration_ms": inv.duration_ms, "error": inv.error}
