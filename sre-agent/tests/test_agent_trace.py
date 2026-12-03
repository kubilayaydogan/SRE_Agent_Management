"""Agent Trace kaydedicisi (airlab_agent.agent_trace).

1. Analiz graph'ı: collect → analyze State In / Node Update / State Out ayrı; geçişler checkpoint.next'ten; routing
   kararı (needs_extra) koşullu kenar callback'inden; tekrar çalışan node'un attempt'i; LLM (explain) framework
   payload'ı; updates tüketicisi (on_node) değişmedi.
2. Gerçek ChatAnthropic adaptörü (_create sahte): Provider payload request/response, structured output parser girdisi,
   doğrulanmış çıktı, iç içe olmayan alanda ValidationError ve takip eden retry.
3. Paralel node'lar aynı graph adımında; birleşik state adım düzeyinde.
4. Maskeleme: gizli değerler hiçbir olayda yok; orijinal state değişmedi. Kayıt hatası agent'ı durdurmaz.
"""
from __future__ import annotations

import json
import operator
from types import SimpleNamespace as NS
from typing import Annotated, TypedDict

import pytest
from synth import cfg, windows
from test_trace_observability import PLAIN, SecretLlm, _setup

from airlab_agent.agent_trace import (STREAM_MODES, TraceRecorder, safe_copy, state_diff, traced_chat_anthropic_cls,
                                      validation_details, with_callback, ACTIVE)
from airlab_agent.graph import run_analysis

SECRET_KEY = "sk-ant-api03-" + "Q" * 32


def rec_sink():
    evs: list[dict] = []
    return evs, evs.append


def by(evs, t, **kw):
    return [e for e in evs if e["event_type"] == t and all(e.get(k) == v for k, v in kw.items())]


def test_analysis_graph_nodes_state_transitions_llm(tmp_path):
    settings, factory, start, end, _, _, _ = _setup(tmp_path, {})
    evs, sink = rec_sink()
    rec = TraceRecorder("rep-1", sink, graph="airlab-sre-analysis")
    seen: list[tuple] = []
    out = run_analysis(settings, factory, start, end, llm=SecretLlm(), question=f"neden? {SECRET_KEY}",
                       persist_files=False, run_id="rep-1", trace_recorder=rec,
                       on_node=lambda n, u: seen.append((n, sorted(u))))
    assert out["report"]["status"] in ("complete", "partial")
    # updates tüketicisi aynı biçimde
    assert [n for n, _ in seen][:3] == ["plan", "collect", "analyze"] and seen[-1][0] == "finalize"
    seqs = [e["sequence"] for e in evs]
    assert seqs == list(range(1, len(evs) + 1))                                 # kararlı, boşluksuz sıra
    starts = {e["node"]: e for e in by(evs, "node_start")}
    ends = {e["node"]: e for e in by(evs, "node_end")}
    states = {e["step"]: e for e in by(evs, "state_out")}
    c_end, a_start, a_end = ends["collect"], starts["analyze"], ends["analyze"]
    # collect sonrası results (State Out) = analyze girişi (State In); Node Update ayrı tür
    after_collect = states[c_end["step"]]["payload"]["values"]
    assert after_collect["results"] == a_start["payload"]["state_in"]["results"]
    assert "results" in c_end["payload"]["node_update"] and "plan" not in c_end["payload"]["node_update"]
    assert "attribution" not in after_collect and "attribution" in states[a_end["step"]]["payload"]["values"]
    assert states[c_end["step"]]["payload"]["node_exec_ids"] == [c_end["node_exec_id"]]
    # analyze: risk score'un girdileri ve kullanılan ayarlar ayrı bir olay olarak yazılır
    rc = by(evs, "risk_calc")
    assert len(rc) == 1 and rc[0]["node"] == "analyze" and rc[0]["node_exec_id"] == ends["analyze"]["node_exec_id"]
    rcp = rc[0]["payload"]
    assert set(rcp["config"]["weights"]) == {"latency", "errors", "saturation", "lock", "resource"}
    assert abs(sum(rcp["config"]["weights"].values()) - 1.0) < 1e-9 and rcp["config"]["thresholds"]["latency"] == [1.2, 3.0]
    assert rcp["apps"] and all({"latency_ratio", "error_rate", "pool_ratio", "lock_waiters_avg", "app_host_cpu"} <= set(v)
                               for v in rcp["apps"].values())
    # explain: hazırlanan taslak rapor ve modele gönderilen payload ayrı bir olay olarak yazılır
    er = by(evs, "explain_report")
    assert len(er) == 1 and er[0]["node"] == "explain" and er[0]["node_exec_id"] == ends["explain"]["node_exec_id"]
    erp = er[0]["payload"]
    assert erp["sent_to_llm"] is True and erp["report"]["id"] == "rep-1" and "evidence" in erp["report"]
    assert set(erp["llm_payload"]) == {"windows", "risk", "data_coverage", "causality", "impacted", "mechanisms",
                                       "alternatives", "data_gaps", "true_zero_signals", "human_review",
                                       "extra_evidence", "notes", "features_summary", "status"}
    assert SECRET_KEY not in json.dumps(erp)
    # node'un okuduğu state alanları: analyze, collect'in yazdığı results'ı okur
    reads = a_end["payload"]["state_reads"]
    assert "results" in reads["keys"] and reads["keys"] == sorted(reads["keys"])
    # diff: analyze'nin eklediği alanlar
    diff = state_diff(a_start["payload"]["state_in"], states[a_end["step"]]["payload"]["values"])
    assert any(d["path"].startswith("attribution") and d["change"] == "added" for d in diff)
    # geçişler ve routing kararı
    tr = {tuple(e["payload"]["from"]): e["payload"] for e in by(evs, "transition")}
    assert tr[("collect",)]["to"] == ["analyze"] and tr[("collect",)]["routing"] is None
    assert tr[("analyze",)]["routing"]["analyze"][0]["function"] == "needs_extra"
    assert tr[("analyze",)]["to"] == [tr[("analyze",)]["routing"]["analyze"][0]["result"]]
    # node'un çalıştırdığı fonksiyon: guardrail sarmalayıcısı değil asıl node fonksiyonu; mutlak yol yazılmaz
    fn = starts["collect"]["payload"]["node_function"]
    assert fn["name"] == "collect" and fn["file"] == "airlab_agent/graph.py" and fn["line"] > 0
    assert fn["module"] == "airlab_agent.graph" and "make_nodes" in fn["qualname"]
    assert {e["payload"]["node_function"]["name"] for e in by(evs, "node_start")} <= set(starts)
    ref = by(evs, "routing")[0]["payload"]["function_ref"]
    assert ref["name"] == "needs_extra" and ref["file"] == "airlab_agent/graph.py"
    # node içi fonksiyon çağrıları (@traced): çağıran node'a bağlı, girdi / çıktı yalnız özet
    calls = {e["payload"]["name"]: e for e in by(evs, "fn_call") if not e["payload"].get("auto")}
    assert {"build_queries", "extract", "assess_quality", "score_all", "detect", "report.build"} <= set(calls)
    assert calls["build_queries"]["node"] == "collect" and calls["extract"]["node"] == "analyze"
    assert calls["extract"]["node_exec_id"] == a_start["node_exec_id"] and calls["extract"]["status"] == "ok"
    ex_call = calls["extract"]["payload"]
    assert ex_call["fn"]["file"] == "airlab_agent/features.py" and ex_call["kind"] == "fn"
    assert ex_call["args"]["results"]["_type"] == "dict" and "records" not in json.dumps(ex_call["args"])
    assert ex_call["result"]["_type"] == "dict" and calls["extract"]["duration_ms"] >= 0
    assert rec.fn_calls == len(calls_all := [e for e in by(evs, "fn_call") if not e["payload"].get("auto")])
    assert calls_all and rec.fn_dropped == 0
    # otomatik yakalama: node çalışırken proje kodundaki HER fonksiyon, çağrı yolu başına tek satır
    auto = [e for e in by(evs, "fn_call") if e["payload"].get("auto")]
    assert rec.auto_fn and rec.fn_auto == len(auto) > 50
    col = [e for e in auto if e["node"] == "collect"]
    names = {e["payload"]["name"] for e in col}
    assert {"q_http", "q_spans", "iso", "Engine.evaluate"} <= names                 # işaretsiz yardımcılar da görünür
    assert not names & {"collect", "TraceRecorder.emit", "safe_copy"}                  # node'un kendisi ve kayıt altyapısı yok
    assert all(e["payload"]["fn"]["file"].startswith(("airlab_agent/", "sre_platform/")) for e in auto)
    assert all(e["node_exec_id"] == c_end["node_exec_id"] and e["sequence"] < c_end["sequence"] for e in col)
    # ağaç: çocuk, üstünün yolunu taşır ve bir düzey derindedir; @traced çağrısı da aynı ağaçtadır
    bq = calls["build_queries"]["payload"]
    kids = [e["payload"] for e in col if e["payload"]["sort"].startswith(bq["sort"] + ".")]
    assert {"q_http", "q_spans"} <= {k["name"] for k in kids if k["depth"] == bq["depth"] + 1}
    assert ex_call["depth"] == len(ex_call["sort"].split(".")) >= 1
    root = next(e["payload"] for e in col if e["payload"]["depth"] == 1)
    assert "." not in root["sort"] and root["count"] == 1 and root["total_ms"] >= root["max_ms"] > 0
    iso = [e["payload"] for e in col if e["payload"]["name"] == "iso"]
    assert max(p["count"] for p in iso) >= 2 and all(p["failed"] == 0 and p["started_at"] for p in iso)
    assert len({e["payload"]["sort"] for e in col}) == len(col)                        # yol başına tek satır
    # tekrar çalışan node: extra_evidence attempt'leri artar (row_lock senaryosunda en az bir kez)
    ex = by(evs, "node_start", node="extra_evidence")
    assert [e["attempt"] for e in ex] == list(range(1, len(ex) + 1)) and len(ex) >= 1
    # stream olayları: tüketilen modlar
    modes = {(e["payload"]["mode"], e["payload"].get("type")) for e in by(evs, "stream")}
    assert {("updates", None), ("debug", "task"), ("debug", "task_result"), ("debug", "checkpoint")} <= modes
    # LLM: explain çağrısı explain node'una bağlı, framework payload
    req = by(evs, "llm_request")
    resp = by(evs, "llm_response")
    assert len(req) == len(resp) == 1 and req[0]["node"] == "explain" and req[0]["call_id"] == resp[0]["call_id"]
    assert req[0]["payload"]["source"] == "framework" and req[0]["payload"]["messages"][0]["role"] == "user"
    assert resp[0]["payload"]["provider_response_status"] == "not_captured"
    # maskeleme
    blob = json.dumps(evs, ensure_ascii=False)
    assert SECRET_KEY not in blob and "dqlQueryString" not in blob
    assert all('"…"' in e["payload"]["values"]["results"]["http"]["dql"] for e in by(evs, "state_out")
               if "results" in (e["payload"].get("values") or {}))
    assert SECRET_KEY in out["question"]                                          # agent state'i değişmedi
    assert rec.capture_errors == 0


# ------------------------------------------------------------------ gerçek adaptör + structured output
def _anthropic_message(text: str):
    from anthropic.types import Message
    return Message.model_validate({
        "id": "msg_test", "type": "message", "role": "assistant", "model": "claude-test",
        "content": [{"type": "text", "text": text}], "stop_reason": "end_turn", "stop_sequence": None,
        "usage": {"input_tokens": 11, "output_tokens": 7}})


def test_provider_payload_parser_validation_error_and_retry():
    from langgraph.checkpoint.memory import InMemorySaver
    from langgraph.graph import END, START, StateGraph
    from pydantic import BaseModel, Field

    class Inner(BaseModel):
        minutes: int = Field(ge=1)

    class Route(BaseModel):
        intent: str
        window: Inner

    replies = iter([json.dumps({"intent": "analyze", "window": {"minutes": 0}, "note": f"{SECRET_KEY}"}),
                    json.dumps({"intent": "analyze", "window": {"minutes": 30}})])
    Traced = traced_chat_anthropic_cls()
    llm = Traced(model="claude-test", api_key="sk-ant-api03-" + "K" * 32, max_tokens=100, max_retries=0)
    sent: list[dict] = []

    def fake_create(payload):
        sent.append(payload)
        return NS(parse=lambda: _anthropic_message(next(replies)))
    object.__setattr__(llm, "_create", fake_create)

    class S(TypedDict, total=False):
        q: str
        route: dict

    def route_node(state):
        r = llm.with_structured_output(Route, include_raw=True, method="json_schema")
        for _ in range(2):                                   # uygulama düzeyinde 1 retry
            out = r.invoke([("system", "ayrıştır"), ("human", state["q"])], config={"run_name": "route_question"})
            if out["parsed"] is not None:
                return {"route": out["parsed"].model_dump()}
        return {"route": {}}

    g = StateGraph(S)
    g.add_node("route", route_node)
    g.add_edge(START, "route")
    g.add_edge("route", END)
    graph = g.compile(checkpointer=InMemorySaver())
    evs, sink = rec_sink()
    rec = TraceRecorder("chat-1", sink)
    cfg_ = with_callback({"configurable": {"thread_id": "t"}}, rec)
    tok = ACTIVE.set(rec)
    try:
        for mode, chunk in graph.stream({"q": f"son yarım saat, anahtar {SECRET_KEY}"}, cfg_, stream_mode=STREAM_MODES):
            rec.on_stream(mode, chunk)
    finally:
        ACTIVE.reset(tok)
    assert graph.get_state(cfg_).values["route"] == {"intent": "analyze", "window": {"minutes": 30}}
    assert len(sent) == 2

    reqs, preq, resps = by(evs, "llm_request"), by(evs, "llm_provider_request"), by(evs, "llm_response")
    assert [e["attempt"] for e in reqs] == [1, 2] and all(e["node"] == "route" for e in reqs)
    assert reqs[0]["payload"]["task"] == "route_question" and reqs[0]["payload"]["structured_output"]
    # Provider payload: sağlayıcıya giden JSON ve sağlayıcı yanıtı aynı çağrı kimliğiyle
    assert [e["call_id"] for e in preq] == [e["call_id"] for e in reqs]
    assert preq[0]["payload"]["payload"]["model"] == "claude-test" and preq[0]["payload"]["payload"]["messages"]
    assert resps[0]["payload"]["provider_response_status"] == "captured"
    assert resps[0]["payload"]["provider_response"]["usage"]["input_tokens"] == 11
    assert resps[0]["payload"]["finish_reason"] == "end_turn"
    # Parser: girdi metin + JSON; ilk deneme alan yolu korunmuş ValidationError, ikinci doğrulanmış çıktı
    pin, err, pout = by(evs, "parser_input"), by(evs, "validation_error"), by(evs, "parser_output")
    assert len(pin) == 2 and pin[0]["payload"]["json"]["window"] == {"minutes": 0}
    assert isinstance(pin[0]["payload"]["text"], str)
    assert pin[0]["related_call_id"] == reqs[0]["call_id"] and pin[1]["related_call_id"] == reqs[1]["call_id"]
    paths = {x["path"] for x in err[0]["payload"]["errors"]}
    assert "window.minutes" in paths and err[0]["payload"]["error_type"] == "ValidationError"
    assert err[0]["related_call_id"] == reqs[0]["call_id"]
    assert pout[0]["payload"]["model"] == "Route" and pout[0]["payload"]["validated"]["window"]["minutes"] == 30
    assert err[0]["sequence"] < reqs[1]["sequence"]                         # retry hatadan sonra
    blob = json.dumps(evs, ensure_ascii=False)
    assert SECRET_KEY not in blob and "K" * 32 not in blob


def test_parallel_nodes_grouped_by_step():
    from langgraph.checkpoint.memory import InMemorySaver
    from langgraph.graph import END, START, StateGraph

    class S(TypedDict, total=False):
        log: Annotated[list, operator.add]

    g = StateGraph(S)
    g.add_node("a", lambda s: {"log": ["a"]})
    g.add_node("b", lambda s: {"log": ["b"]})
    g.add_node("c", lambda s: {"log": ["c"]})
    g.add_edge(START, "a"), g.add_edge("a", "b"), g.add_edge("a", "c"), g.add_edge("b", END), g.add_edge("c", END)
    graph = g.compile(checkpointer=InMemorySaver())
    evs, sink = rec_sink()
    rec = TraceRecorder("p", sink)
    for mode, chunk in graph.stream({"log": []}, {"configurable": {"thread_id": "p"}}, stream_mode=STREAM_MODES):
        rec.on_stream(mode, chunk)
    b, c = by(evs, "node_end", node="b")[0], by(evs, "node_end", node="c")[0]
    assert b["step"] == c["step"]
    assert b["payload"]["node_update"] == {"log": ["b"]} and c["payload"]["node_update"] == {"log": ["c"]}
    st = [e for e in by(evs, "state_out") if e["step"] == b["step"]][0]["payload"]
    assert st["combined"] is True and set(st["node_exec_ids"]) == {b["node_exec_id"], c["node_exec_id"]}
    assert sorted(st["values"]["log"]) == ["a", "b", "c"]


def test_masking_truncation_and_sink_failure():
    big = {"password": "hunter2", "nested": {"api_key": "abc123", "Authorization": "Bearer xyz"},
           "text": f"key {SECRET_KEY} mail ali@example.com", "dql": 'fetch logs | filter x == "gizli-deger"',
           "items": list(range(500)), "records": [{"content": "log satırı PLAIN-X", "ts": 1}], "long": "x" * 50_000, "input_tokens": 12}
    data, trunc, size = safe_copy(big)
    s = json.dumps(data, ensure_ascii=False)
    for v in ("hunter2", "abc123", "Bearer xyz", SECRET_KEY, "ali@example.com", "gizli-deger"):
        assert v not in s
    assert data["input_tokens"] == 12 and trunc and data["items"][-1] == {"_truncated_items": 300}
    assert data["records"] == {"_records_omitted": True, "count": 1, "fields": ["content", "ts"],
                               "reason": "ham telemetri trace kopyasına alınmaz"} and "PLAIN-X" not in s
    assert big["password"] == "hunter2" and len(big["items"]) == 500             # orijinal değişmedi
    huge, t2, _ = safe_copy({"k": ["y" * 15_000 for _ in range(100)]})
    assert t2 and huge["_truncated"] is True and len(huge["preview"]) <= 16_000
    # Agent Trace olayları: maskeleme aynı, boyut sınırı yok
    full, t3, size = safe_copy(big, limit=False)
    fs = json.dumps(full, ensure_ascii=False)
    assert not t3 and len(full["items"]) == 500 and len(full["long"]) == 50_000 and size == len(fs.encode())
    for v in ("hunter2", "abc123", "Bearer xyz", SECRET_KEY, "ali@example.com", "gizli-deger", "PLAIN-X"):
        assert v not in fs
    huge2, t4, _ = safe_copy({"k": ["y" * 15_000 for _ in range(100)]}, limit=False)
    assert not t4 and len(huge2["k"]) == 100 and len(huge2["k"][0]) == 15_000

    def boom(_ev):
        raise RuntimeError("db down")
    rec = TraceRecorder("x", boom)
    rec.emit("node_start", {"a": 1})                                             # hata yutulur ve sayılır
    assert rec.capture_errors == 1
    assert validation_details(ValueError("düz hata"))["errors"] == []


def test_recorder_failure_does_not_stop_analysis(tmp_path):
    settings, factory, start, end, _, _, _ = _setup(tmp_path, {})
    base = run_analysis(settings, factory, start, end, persist_files=False, run_id="r-a", use_llm=False)

    def boom(_ev):
        raise RuntimeError("kayıt deposu yok")
    rec = TraceRecorder("r-b", boom)
    out = run_analysis(settings, factory, start, end, persist_files=False, run_id="r-b", use_llm=False,
                       trace_recorder=rec)
    assert out["report"]["risk"] == base["report"]["risk"] and out["status"] == base["status"]
    assert rec.capture_errors > 0


def test_describe_function_unwraps_and_unknown_graph_is_silent():
    import functools

    from airlab_agent.agent_trace import describe_function, register_node_functions
    from airlab_agent.guardrails.runtime import guard_node

    def inner(state):
        return {}

    async def ainner(state):
        return {}

    d = describe_function(functools.partial(guard_node("x", inner)))
    assert d["name"] == "inner" and d["is_async"] is False and d["file"].endswith("test_agent_trace.py")
    assert describe_function(guard_node("y", ainner))["is_async"] is True
    # kayıtlı olmayan graph / node: alan boş kalır, kayıt sürer
    evs, sink = rec_sink()
    rec = TraceRecorder("r-fn", sink, graph="kayitsiz-graph")
    assert rec.function_of("collect") is None
    register_node_functions("g-fn", {"a": inner, "bozuk": None}, {"pick": inner})
    rec2 = TraceRecorder("r-fn2", sink, graph="g-fn")
    assert rec2.function_of("a")["name"] == "inner" and rec2.function_of("pick", "routers")["name"] == "inner"
    assert rec2.function_of("yok") is None and rec2.function_of("bozuk") is None



def test_traced_decorator_sync_async_error_limit_and_noop():
    import asyncio

    import airlab_agent.agent_trace as at

    @at.traced()
    def inner(token, rows):
        return {"n": len(rows)}

    @at.traced("dis.cagri", kind="tool")
    async def outer(x):
        return inner("gizli-deger", [1, 2, 3])

    @at.traced()
    def boom(q):
        raise ValueError("olmadı")

    # kaydedici yokken: dönüş ve hata aynen, olay yok
    assert inner("t", [1]) == {"n": 1} and asyncio.run(outer(1)) == {"n": 3}
    evs, sink = rec_sink()
    rec = TraceRecorder("r-tr", sink, graph="g")
    tok = ACTIVE.set(rec)
    try:
        assert asyncio.run(outer(7)) == {"n": 3}
        with pytest.raises(ValueError):
            boom("s")
        calls = by(evs, "fn_call")
        assert [c["payload"]["name"] for c in calls] == ["inner", "dis.cagri", "boom"]     # iç çağrı önce biter
        assert [c["payload"]["depth"] for c in calls] == [2, 1, 1] and calls[1]["payload"]["kind"] == "tool"
        assert calls[0]["payload"]["sort"].startswith(calls[1]["payload"]["sort"] + ".")     # üstünün altında
        assert calls[0]["payload"]["args"] == {"token": "***", "rows": {"_type": "list", "len": 3}}   # hassas ad maskeli
        assert calls[0]["payload"]["started_at"] >= calls[1]["payload"]["started_at"]
        assert calls[2]["status"] == "error" and calls[2]["payload"]["error"]["error_type"] == "ValueError"
        assert calls[2]["payload"]["result"] is None and calls[2]["node"] is None            # node dışında: bağsız
        # sınır: fazlası yazılmaz, sayılır; fonksiyon çalışmaya devam eder
        rec.fn_calls = at.MAX_FN_CALLS
        assert inner("t", []) == {"n": 0}
        assert rec.fn_dropped == 1 and len(by(evs, "fn_call")) == 3
    finally:
        ACTIVE.reset(tok)


def test_auto_function_capture_tree_async_errors_and_switch(monkeypatch):
    """Otomatik yakalama: işaretsiz fonksiyonlar çağrı yolu başına toplanır; coroutine askıdayken çağıran taraf kendi
    düğümüne döner; hata sayılır ve aynen yükselir; kapatılınca hiçbir satır yazılmaz."""
    import asyncio
    import airlab_agent.agent_trace as at
    from airlab_agent.agent_trace import ACTIVE, TraceRecorder
    monkeypatch.setattr(at, "_AUTO_ROOTS", at._AUTO_ROOTS + ["tests"])

    def leaf(x):
        return x + 1

    def mid(x):
        return leaf(x) + leaf(x)

    async def aleaf(x):
        await asyncio.sleep(0)
        return leaf(x)

    async def amain():
        a, b = await asyncio.gather(aleaf(1), aleaf(2))
        return a + b + mid(1)

    def bad():
        raise KeyError("yok")

    def gen():
        yield leaf(1)
        yield leaf(2)

    for f in (leaf, mid, aleaf, amain, bad, gen):
        at._CODE.pop(f.__code__, None)                    # önceki testte "izlenmez" diye önbelleğe alınmış olabilir

    def run(rec):
        tok = ACTIVE.set(rec)
        rec._execs["t1"] = {"node": "n1", "step": 1, "attempt": 1, "t0": 0.0}
        monkeypatch.setattr(at, "_current_exec", lambda r: ("t1", r._execs["t1"]))
        try:
            assert asyncio.run(amain()) == 9
            with pytest.raises(KeyError):
                bad()
            assert [v for v in gen()] == [2, 3] and mid(5) == 12
        finally:
            ACTIVE.reset(tok)
        rec.flush_functions("t1")

    evs, sink = rec_sink()
    rec = TraceRecorder("r-auto", sink, graph="g")
    if not rec.auto_fn:
        pytest.skip("sys.monitoring yok (Python < 3.12)")
    run(rec)
    rows = [e["payload"] for e in by(evs, "fn_call")]
    assert all(r["auto"] and r["kind"] == "fn" for r in rows) and all(e["node"] == "n1" for e in by(evs, "fn_call"))
    assert [r["sort"] for r in rows] == sorted(r["sort"] for r in rows)                # ağaç sırasıyla yazılır
    by_name = {}
    for r in rows:
        by_name.setdefault(r["name"].rsplit(".", 1)[-1], []).append(r)
    top = {n: r for n, rs in by_name.items() for r in rs if r["depth"] == 1}
    assert set(top) == {"amain", "bad", "gen", "mid"}
    assert top["bad"]["failed"] == 1 and top["gen"]["failed"] == 0 and top["mid"]["count"] == 1
    am = top["amain"]
    under = lambda p: [r for r in rows if r["sort"].startswith(p["sort"] + ".") and r["depth"] == p["depth"] + 1]  # noqa: E731
    assert {r["name"].rsplit(".", 1)[-1]: r["count"] for r in under(am)} == {"aleaf": 2, "mid": 1}
    al = next(r for r in under(am) if r["name"].endswith("aleaf"))
    assert [(r["name"].rsplit(".", 1)[-1], r["count"]) for r in under(al)] == [("leaf", 2)] and al["fn"]["is_async"]
    # aynı fonksiyon farklı üstlerin altında ayrı satırdır: mid→leaf (amain içinde ×2, üst düzeyde ×2), gen→leaf ×2
    assert sorted(r["count"] for r in by_name["leaf"]) == [2, 2, 2, 2]
    assert rec.fn_auto == len(rows) and rec.fn_calls == 0
    # node özeti yazıldıktan sonra o node için yeni satır açılmaz; sınır aşılınca yol sayılır, yazılmaz
    tok = ACTIVE.set(rec)
    try:
        assert mid(1) == 4
        rec._fn_done.clear()
        monkeypatch.setattr(at, "MAX_FN_NODES", 1)
        assert mid(1) == 4
    finally:
        ACTIVE.reset(tok)
    rec.flush_functions()
    assert [e["payload"]["name"].rsplit(".", 1)[-1] for e in by(evs, "fn_call")][len(rows):] == ["mid"]
    assert rec.fn_dropped == 2
    # kapalı: hiçbir otomatik satır yok
    monkeypatch.setenv("SRE_AGENT_TRACE_FUNCS", "0")
    monkeypatch.setattr(at, "MAX_FN_NODES", 600)
    evs2, sink2 = rec_sink()
    rec2 = TraceRecorder("r-off", sink2, graph="g")
    assert rec2.auto_fn is False
    run(rec2)
    assert by(evs2, "fn_call") == []


def test_streaming_cagrisi_provider_request_zarf_ve_ilk_token():
    """Streaming (astream): langchain-core `_astream`'e run_manager vermez; çağrı yine de aynı call_id'ye bağlanır.
    Provider Request yazılır, yanıtta stream zarfı (message_start / message_delta) ve ilk token anı bulunur.
    Gerçek TracedChatAnthropic + SDK; ağ yerine httpx MockTransport (SSE)."""
    import asyncio

    try:                                                   # Anthropic SDK httpx2 kullanıyorsa yanıt da ondan olmalı
        import httpx2 as httpx
    except ImportError:
        import httpx

    def sse(*events):
        return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()

    body = sse(
        {"type": "message_start", "message": {"id": "msg_stream_1", "type": "message", "role": "assistant",
                                               "model": "claude-served", "content": [], "stop_reason": None,
                                               "stop_sequence": None, "usage": {"input_tokens": 21, "output_tokens": 1}}},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "mer"}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "haba"}},
        {"type": "content_block_stop", "index": 0},
        {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None},
         "usage": {"output_tokens": 9}},
        {"type": "message_stop"})
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, headers={"content-type": "text/event-stream", "request-id": "req_s1"}, content=body)

    Traced = traced_chat_anthropic_cls()
    llm = Traced(model="claude-test", api_key="test-only-key", max_tokens=100, max_retries=0,
                 base_url="http://trace-test.invalid")
    hc = llm._async_client._client
    hc._transport = httpx.MockTransport(handler)
    hc._mounts = {}
    evs, sink = rec_sink()
    rec = TraceRecorder("chat-s", sink)

    async def go():
        tok = ACTIVE.set(rec)
        try:
            return [c.content async for c in llm.astream([("human", "selam")], config=with_callback({}, rec))]
        finally:
            ACTIVE.reset(tok)
    parts = asyncio.run(go())
    assert "".join(p if isinstance(p, str) else "".join(x.get("text", "") for x in p) for p in parts) == "merhaba"
    assert sent and sent[0]["stream"] is True

    req, preq, resp = by(evs, "llm_request"), by(evs, "llm_provider_request"), by(evs, "llm_response")
    assert len(req) == len(preq) == len(resp) == 1
    assert preq[0]["call_id"] == req[0]["call_id"] and preq[0]["payload"]["streaming"] is True
    assert preq[0]["payload"]["payload"]["messages"]
    p = resp[0]["payload"]
    assert p["provider_response_status"] == "not_capturable_streaming" and p["streamed"] is True
    assert p["stream_envelope"]["message_start"]["id"] == "msg_stream_1"
    assert p["stream_envelope"]["message_start"]["model"] == "claude-served"
    assert "content" not in p["stream_envelope"]["message_start"]
    assert p["stream_envelope"]["message_delta"]["delta"]["stop_reason"] == "end_turn"
    t = p["stream_timing"]
    assert t["chunks"] >= 2 and t["first_token_ms"] is not None and t["first_token_ms"] <= t["last_chunk_ms"]
    assert rec.capture_errors == 0
