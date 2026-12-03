"""Agent Trace (backend): gerçek InvestigationRunner + ChatOrchestrator, gerçek PostgreSQL; MCP ve Claude sahtedir.

Doğrulananlar
* Analiz run'ı kaydedilir; collect → analyze node çalıştırmalarında Before (State In), Node Update, After (State Out)
  ve Diff API'den açılır; gerçek bir state alanı (`results` → `attribution`) uçtan uca izlenir.
* Sohbet turu ayrı run; içindeki analiz çocuk run olarak bağlanır; LLM yorumlanamadığında fallback işareti route
  node'una bağlanır.
* Kayıt öncesi trace'i olmayan investigation "kaydedilmemiş" (recorded=false) olarak listelenir.
* Canlı takip: SSE id = sequence, Last-Event-ID ile tekrar bağlanınca yinelenen olay yok; bitmiş run'da akış kapanır.
* Maskeleme: MCP token'ı ve gizli değer hiçbir trace olayında yok.
* Yetki: kimliksiz 401, viewer 403; başka kullanıcının sohbet trace'i 404, admin görür.
* Trace deposu yazılamazsa analiz sonucu değişmez; kayıp run satırında sayılır.
"""
from __future__ import annotations

import json


from sqlalchemy import select, text  # noqa: E402
from test_agent_memory import FakePort, _ctx  # noqa: E402
from test_api import api_settings, lg_ready, login, mkuser, with_client  # noqa: E402,F401
from test_mcp_calls import PLAIN, TOKEN, _run, gateway  # noqa: E402

from sre_platform.agent.chat import ChatOrchestrator  # noqa: E402
from sre_platform.db.models import AgentTraceRun, Role, Trigger  # noqa: E402
from sre_platform.db.session import transaction  # noqa: E402
from sre_platform.repositories import investigations, users  # noqa: E402

PLAN = {"http": ["ok"], "db_conn": ["timeout", "ok"]}


def d_run_id(r) -> str:
    return r["d_owner"]["run"]["run_id"]


async def _sse(c, url, h, last=None):
    hh = dict(h)
    if last is not None:
        hh["Last-Event-ID"] = str(last)
    out = []
    async with c.stream("GET", url, headers=hh) as r:
        assert r.status_code == 200
        ev, data, eid = None, None, None
        async for line in r.aiter_lines():
            if line.startswith("event:"):
                ev = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data = line.split(":", 1)[1].strip()
            elif line.startswith("id:"):
                eid = line.split(":", 1)[1].strip()
            elif line == "" and ev:
                out.append((ev, eid, json.loads(data) if data else None))
                if ev == "trace_done":
                    break
                ev, data, eid = None, None, None
    return out


def test_analysis_trace_nodes_state_diff_stream_masking(api_settings, tmp_path):
    gw, _ = gateway(PLAN)

    async def fn(c, app):
        h = await login(c)
        inv_id, run_id, *_ = await _run(app)
        from sre_platform.guardrails import runtime as g_rt
        if g_rt.writer() is not None:                           # guardrail kayıtları arka planda yazılır
            await g_rt.writer().flush()
        async with transaction(app.state.rt.sm) as s:           # kayıt öncesinden kalma (trace'siz) investigation
            cur = await investigations.get(s, inv_id)
            await investigations.create(s, run_id="legacy-run-1", trigger=Trigger.MANUAL, title="eski",
                                        window_start=cur.window_start, window_end=cur.window_end)
        lst = (await c.get("/api/agent-traces", headers=h)).json()
        det = (await c.get(f"/api/agent-traces/{run_id}", headers=h)).json()
        execs = {}
        for e in det["events"]:
            if e["event_type"] == "node_start":
                execs.setdefault(e["node"], e["node_exec_id"])
        nodes = {n: (await c.get(f"/api/agent-traces/{run_id}/node-execs/{x}", headers=h)).json()
                 for n, x in execs.items()}
        ev_full = [(await c.get(f"/api/agent-traces/{run_id}/events/{e['event_id']}", headers=h)).json()
                   for e in det["events"]]
        legacy_det = (await c.get("/api/agent-traces/legacy-run-1", headers=h)).json()
        only_legacy = (await c.get("/api/agent-traces", headers=h, params={"recorded": "false"})).json()
        sse_all = await _sse(c, f"/api/agent-traces/{run_id}/stream", h)
        sse_rest = await _sse(c, f"/api/agent-traces/{run_id}/stream", h, last=5)
        anon = await c.get(f"/api/agent-traces/{run_id}")
        viewer = await mkuser(c, h, "izleyici", "viewer")
        v = await c.get("/api/agent-traces", headers=viewer)
        async with transaction(app.state.rt.sm) as s:
            raw = json.dumps([list(map(str, r)) for r in (await s.execute(text(
                "SELECT payload FROM sre.agent_trace_events"))).all()], ensure_ascii=False)
        return locals()
    r = with_client(api_settings, tmp_path, fn, gw=gw)
    det, nodes = r["det"], r["nodes"]
    run = det["run"]
    assert run["recorded"] and run["status"] == "completed" and run["kind"] == "analysis"
    assert run["thread_id"] == r["run_id"] and run["capture"] in ("complete", "truncated")
    assert run["event_count"] == len(det["events"]) and run["lost_events"] == 0 and run["capture_errors"] == 0
    seqs = [e["sequence"] for e in det["events"]]
    assert seqs == list(range(1, len(seqs) + 1))
    assert det["events"][0]["event_type"] == "run_start" and det["events"][-1]["event_type"] == "run_end"
    # Liste: kayıtlı run + kaydedilmemiş (eski) investigation
    by_run = {x["run_id"]: x for x in r["lst"]["items"]}
    assert by_run[r["run_id"]]["recorded"] is True and by_run["legacy-run-1"]["recorded"] is False
    assert r["legacy_det"]["run"]["recorded"] is False and r["legacy_det"]["events"] == []
    assert {x["run_id"] for x in r["only_legacy"]["items"]} == {"legacy-run-1"}
    # Kabul: collect → analyze; Before / Node Update / After / Diff ve gerçek state alanı
    col, ana = nodes["collect"], nodes["analyze"]
    # explain: hazırlanan rapor ve modele gönderilen payload; diğer node'larda yok
    xr = nodes["explain"]["explain_report"]
    assert xr["report"]["risk"] and xr["llm_payload"]["risk"] == xr["report"]["risk"] and "evidence" not in xr["llm_payload"]
    assert col["explain_report"] is None
    # analyze: risk score'un girdileri ve ayarları; node'un yazdığı skorlarla aynı uygulamaları kapsar
    rk = ana["risk_calc"]
    assert set(rk["apps"]) == set(ana["update"]["value"]["scores"]["apps"]) and rk["config"]["weights"]["latency"] > 0
    assert col["risk_calc"] is None
    # guardrail'in node'daki işleri: her node'da başlangıç kontrolü; node içi kontroller de node adını taşır
    for name, nd in nodes.items():
        g = nd["guardrails"]
        assert g is not None and g["checks"] >= g["passed"] >= 1, name
        assert {i["phase"] for i in g["items"]} <= {"before", "during", "after"}
        assert any(i["phase"] == "before" and i["stage"] == "node_start" for i in g["items"]), name
        assert all(i["policy_name"] for i in g["items"])
    assert any(i["phase"] == "during" for nd in nodes.values() for i in nd["guardrails"]["items"])
    assert col["before"]["captured"] and col["update"]["captured"] and col["after"]["captured"]
    assert "results" not in (col["before"]["value"] or {}) or not col["before"]["value"]["results"]
    assert set(col["update"]["value"]["results"]) == set(col["after"]["value"]["results"])
    assert any(d["path"].startswith("results.http") and d["change"] == "added" for d in col["diff"]["changes"])
    assert col["transition_out"]["to"] == ["analyze"]
    assert col["transition_out"]["to_exec_ids"] == [ana["node_exec_id"]]
    assert ana["transition_in"]["from"] == ["collect"]
    assert ana["before"]["value"]["results"] == col["after"]["value"]["results"]       # State Out → State In
    # node'un okuduğu state alanları: analyze, collect'in yazdığı results'ı okur
    assert "results" in ana["reads"]["keys"] and ana["reads"]["bulk"] is False
    assert "attribution" in ana["update"]["value"] and "attribution" in ana["after"]["value"]
    assert any(d["path"].startswith("attribution") for d in ana["diff"]["changes"])
    assert ana["transition_out"]["routing"]["analyze"][0]["function"] == "needs_extra"
    assert ana["step"] == col["step"] + 1 and not ana["after"]["combined"]
    # Node'un fonksiyonu ve node içi çağrılar olay özetinde (payload açılmadan adım listesi çizilir)
    starts = {e["node"]: e for e in det["events"] if e["event_type"] == "node_start"}
    assert starts["collect"]["summary"]["node_function"]["name"] == "collect"
    assert starts["collect"]["summary"]["node_function"]["file"] == "airlab_agent/graph.py"
    routing = next(e for e in det["events"] if e["event_type"] == "routing")
    assert routing["summary"]["function"] == "needs_extra" and routing["summary"]["function_ref"]["name"] == "needs_extra"
    calls = [e for e in det["events"] if e["event_type"] == "fn_call"]
    names = {e["summary"]["name"] for e in calls}
    assert {"build_queries", "mcp.run_many", "execute_dql", "extract", "score_all", "detect", "report.build"} <= names
    dql = [e for e in calls if e["summary"]["name"] == "execute_dql"]
    assert all(e["node"] in ("collect", "extra_evidence") and e["summary"]["kind"] == "tool"
               and e["summary"]["depth"] >= 2 and e["summary"]["started_at"] for e in dql)
    # otomatik yakalama: işaretsiz fonksiyonlar çağrı yolu başına tek satır; özet ağaç sırasını ve sayıyı taşır
    auto = [e for e in calls if e["summary"].get("auto")]
    assert len(auto) > 50 and {"q_http", "iso"} <= {e["summary"]["name"] for e in auto}
    assert all(e["summary"]["sort"] and e["summary"]["count"] >= 1 and e["node"] in starts for e in auto)
    many = max(dql, key=lambda e: e["summary"]["sort"])
    assert many["summary"]["sort"].count(".") == many["summary"]["depth"] - 1
    assert det["events"][-1]["event_type"] == "run_end"
    assert {"http", "db_conn"} <= {e["summary"]["arg_key"] for e in dql}
    assert all(e["node_exec_id"] == starts["analyze"]["node_exec_id"] for e in calls if e["summary"]["name"] == "extract")
    assert det["events"][-1]["summary"].get("fn_dropped") is None
    # İlgili kayıtlar: sayılar node adına göre; guardrail değerlendirmesi varsa anahtar gerçek bir node'dur
    rel = run["related"]
    assert set(rel) == {"guardrail", "memory", "middleware", "retrieval"} and isinstance(rel["middleware"], int)
    # retrieval: node → kayıt kimliği; retrieval'ı olan her node'un memory sayacı da vardır
    assert set(rel["retrieval"]) <= set(rel["memory"]) and all(len(v) == 36 for v in rel["retrieval"].values())
    assert set(rel["guardrail"]) <= set(starts) | {""}
    assert all(set(v) == {"total", "stopped", "changed"} and v["total"] >= v["stopped"] for v in rel["guardrail"].values())
    # Canlı takip: tüm olaylar sırayla; Last-Event-ID=5 → yalnız 6.. (yineleme yok); bitince trace_done
    ids = [int(e[1]) for e in r["sse_all"] if e[0] == "trace_event"]
    assert ids == seqs and r["sse_all"][-1][0] == "trace_done"
    assert [int(e[1]) for e in r["sse_rest"] if e[0] == "trace_event"] == seqs[5:]
    # Maskeleme
    for blob in (r["raw"], json.dumps(r["ev_full"], ensure_ascii=False, default=str)):
        assert PLAIN not in blob and TOKEN not in blob and "dqlQueryString" not in blob
    # Yetki
    assert r["anon"].status_code == 401 and r["v"].status_code == 403


def test_chat_turn_trace_child_fallback_and_owner_only(api_settings, tmp_path):
    async def fn(c, app):
        h = await login(c)
        rt = app.state.rt
        async with transaction(rt.sm) as s:
            u = await users.create(s, "sre-trace", "SRE", Role.SRE, "parola-test-12345")
            from sre_platform.repositories import conversations
            conv = await conversations.create(s, u.id, "trace")
            uid, cid, tid = u.id, conv.id, conv.thread_id
        ctx, _ = _ctx(uid, cid, tid)
        res = await ChatOrchestrator(rt).turn(ctx, "Checkin neden yavaşladı?")
        mid = ctx.result["user_message_id"]
        owner = await login(c, "sre-trace", "parola-test-12345")
        other = await mkuser(c, h, "baska-sre", "sre")
        d_owner = (await c.get(f"/api/agent-traces/chat-{mid}", headers=owner)).json()
        d_admin = await c.get(f"/api/agent-traces/chat-{mid}", headers=h)
        d_other = await c.get(f"/api/agent-traces/chat-{mid}", headers=other)
        l_other = (await c.get("/api/agent-traces", headers=other, params={"kind": "chat_turn"})).json()
        child = d_owner["children"][0]
        d_child_other = await c.get(f"/api/agent-traces/{child['run_id']}", headers=other)
        fb = [e for e in d_owner["events"] if e["event_type"] == "fallback"]
        l_owner = (await c.get("/api/agent-traces", headers=owner)).json()
        l_owner_all = (await c.get("/api/agent-traces", headers=owner, params={"include_children": "true"})).json()
        l_title = (await c.get("/api/agent-traces", headers=owner, params={"q": "neden yavaş"})).json()
        l_child_q = (await c.get("/api/agent-traces", headers=owner, params={"q": child["run_id"]})).json()
        l_other_all = (await c.get("/api/agent-traces", headers=other)).json()
        # Kimlik eşleştirme: hangi kimlik yazılırsa yazılsın aynı işin kayıtları
        dns = "DNS-" + str(cid).replace("-", "")[:8].upper()
        lk = {k: (await c.get("/api/id-lookup", headers=owner, params={"q": k})).json()
              for k in (f"chat-{mid}", child["run_id"], dns, str(tid), "rep-yok-boyle-bir-sey")}
        lk_other = (await c.get("/api/id-lookup", headers=other, params={"q": f"chat-{mid}"})).json()
        inv_uuid = child["investigation_id"]
        lk_inv = {k: (await c.get("/api/id-lookup", headers=owner, params={"q": k})).json()
                  for k in (f"inv:{inv_uuid}", inv_uuid, str(cid), "inv:bozuk")}
        lk_other_rep =(await c.get("/api/id-lookup", headers=other, params={"q": child["run_id"]})).json()
        lk_other_dns = (await c.get("/api/id-lookup", headers=other, params={"q": dns})).json()
        lk_anon = await c.get("/api/id-lookup", params={"q": dns})
        l_dns = (await c.get("/api/agent-traces", headers=owner, params={"q": dns})).json()
        from sre_platform.services import run_links
        async with transaction(rt.sm) as s2:
            fam = {k: await run_links.family(s2, k, (uid, False)) for k in (f"chat-{mid}", child["run_id"], dns, "yok-1")}
            fam_other = await run_links.family(s2, f"chat-{mid}", ("00000000-0000-0000-0000-000000000000", False))
            inv_run = (await investigations.get(s2, child["investigation_id"])).run_id
        mcp = {k: (await c.get("/api/mcp-calls", headers=h, params={"run_id": k})).json()["total"]
               for k in (f"chat-{mid}", child["run_id"], dns)}
        from sre_platform.guardrails import runtime as g_rt2
        if g_rt2.writer() is not None:
            await g_rt2.writer().flush()
        gr = {k: (await c.get("/api/guardrails/evaluations", headers=h, params={"run_id": k})).json()["total"]
              for k in (f"chat-{mid}", child["run_id"])}
        return locals()
    r = with_client(api_settings, tmp_path, fn, llm=FakePort(route_fail=True))
    # Kimlik eşleştirme
    chat_id, rep_id, lk = d_run_id(r), r["child"]["run_id"], r["lk"]
    assert lk[chat_id]["kind"] == "chat_turn" and lk[rep_id]["kind"] == "analysis"
    assert lk[r["dns"]]["kind"] == "conversation" and lk[str(r["tid"])]["kind"] == "conversation"
    for k in (chat_id, rep_id, r["dns"], str(r["tid"])):                  # dört kimlik de aynı aileyi bulur
        assert lk[k]["run_ids"] == sorted([chat_id, rep_id]), k
        assert [x["display_id"] for x in lk[k]["conversations"]] == [r["dns"]]
        assert [x["id"] for x in lk[k]["investigations"]] == [r["child"]["investigation_id"]]
    assert [x["run_id"] for x in lk[rep_id]["runs"] if x["matched"]] == [rep_id]
    # inv:<uuid> (Agent Memory ve RCA'da görünen biçim) ve çıplak UUID de aynı işi bulur
    li = r["lk_inv"]
    for k in (f"inv:{r['inv_uuid']}", r["inv_uuid"]):
        assert li[k]["kind"] == "investigation" and li[k]["run_ids"] == sorted([chat_id, rep_id]), k
    assert li[str(r["cid"])]["kind"] == "conversation" and li[str(r["cid"])]["run_ids"] == sorted([chat_id, rep_id])
    assert li["inv:bozuk"]["kind"] == "unknown"
    unknown = lk["rep-yok-boyle-bir-sey"]
    assert unknown["kind"] == "unknown" and unknown["runs"] == [] and unknown["conversations"] == []
    # görünürlük: başkası sohbet turunun kimliğiyle hiçbir şey bulamaz (bağlı analize de ulaşamaz); analizi kendi
    # kimliğiyle arayınca yalnız analizi görür, üstündeki sohbet turunu ve danışmayı görmez
    assert r["lk_other"]["kind"] == "unknown" and r["lk_other"]["run_ids"] == [] and r["lk_other"]["conversations"] == []
    assert r["lk_other_rep"]["run_ids"] == [rep_id] and r["lk_other_rep"]["conversations"] == []
    assert r["fam_other"] == [chat_id]
    assert r["lk_other_dns"]["kind"] == "unknown" and r["lk_other_dns"]["runs"] == []
    assert r["lk_anon"].status_code == 401
    assert [x["run_id"] for x in r["l_dns"]["items"]] == [chat_id]         # Agent Trace'te Danışma ID ile arama
    # MCP çağrıları analiz çalıştırmasına yazılır; sohbet turu ya da Danışma ID ile de aynı sayı gelir
    assert len(set(r["mcp"].values())) == 1
    # liste filtrelerinin kullandığı aile: üç kimlik de aynı run_id kümesini ve incelemenin run_id'sini verir
    assert r["fam"][chat_id] == r["fam"][rep_id] and {chat_id, rep_id, r["inv_run"]} <= set(r["fam"][r["dns"]])
    assert {chat_id, rep_id, r["inv_run"]} <= set(r["fam"][chat_id]) and r["fam"]["yok-1"] == ["yok-1"]
    assert r["gr"][chat_id] == r["gr"][rep_id] and r["gr"][rep_id] > 0
    d = r["d_owner"]
    assert d["run"]["kind"] == "chat_turn" and d["run"]["thread_id"] == str(r["tid"])
    nodes = [e["node"] for e in d["events"] if e["event_type"] == "node_start"]
    assert nodes[:2] == ["route", "investigate"]
    # async graph: route node'unda kural tabanlı yönlendirme (@traced) ve altındaki işaretsiz fonksiyonlar
    rcalls = [e for e in d["events"] if e["event_type"] == "fn_call" and e["node"] == "route"]
    hr = next(e for e in rcalls if e["summary"]["name"] == "heuristic_route")
    assert not hr["summary"].get("auto") and any(e["summary"].get("auto") for e in rcalls)
    assert all(e["node_exec_id"] == hr["node_exec_id"] for e in rcalls)
    assert r["fb"] and r["fb"][0]["node"] == "route" and r["fb"][0]["node_exec_id"]
    assert r["child"]["kind"] == "analysis" and r["child"]["parent_run_id"] == d["run"]["run_id"]
    assert r["child"]["investigation_id"] == r["res"]["investigation"]["investigation_id"]
    # sohbet trace'i yalnız sahibine ve admin'e; analiz (investigation) ekip geneli
    assert r["d_admin"].status_code == 200 and r["d_other"].status_code == 404
    assert r["l_other"]["total"] == 0 and r["d_child_other"].status_code == 200
    # Tek akış: analiz sahibinin listesinde ayrı satır değil; üst satırda sayılır ve detayda olaylarıyla döner
    rows = {x["run_id"]: x for x in r["l_owner"]["items"]}
    assert r["child"]["run_id"] not in rows
    top = rows[d["run"]["run_id"]]
    assert top["child_count"] == 1 and top["child_run_ids"] == [r["child"]["run_id"]]
    assert top["title"] == "Checkin neden yavaşladı?" and d["run"]["title"] == top["title"]
    assert [e["node"] for e in r["child"]["events"] if e["event_type"] == "node_start"][:2] == ["plan", "collect"]
    assert r["child"]["run_id"] in {x["run_id"] for x in r["l_owner_all"]["items"]}
    assert [x["run_id"] for x in r["l_title"]["items"]] == [d["run"]["run_id"]]
    assert [x["run_id"] for x in r["l_child_q"]["items"]] == [d["run"]["run_id"]]      # alt run_id ile arama üst satırı bulur
    # üst çalıştırmayı göremeyen kullanıcı analizi tek başına görmeye devam eder
    assert [x["run_id"] for x in r["l_other_all"]["items"]] == [r["child"]["run_id"]]


def test_conversation_turns_are_one_session(api_settings, tmp_path):
    """Aynı sohbetin turları listede tek satır (ilk tur + session_count); detayda `session` tüm turları sırayla verir."""
    async def fn(c, app):
        h = await login(c)
        rt = app.state.rt
        async with transaction(rt.sm) as s:
            u = await users.create(s, "sre-oturum", "SRE", Role.SRE, "parola-test-12345")
            from sre_platform.repositories import conversations
            conv = await conversations.create(s, u.id, "oturum")
            other_conv = await conversations.create(s, u.id, "başka")
            uid, cid, tid, ocid, otid = u.id, conv.id, conv.thread_id, other_conv.id, other_conv.thread_id
        mids = []
        for q in ("Checkin neden yavaşladı?", "Hangi sorgu kilitliyor?"):
            ctx, _ = _ctx(uid, cid, tid)
            await ChatOrchestrator(rt).turn(ctx, q)
            mids.append(ctx.result["user_message_id"])
        ctx, _ = _ctx(uid, ocid, otid)
        await ChatOrchestrator(rt).turn(ctx, "Baggage durumu nedir?")
        omid = ctx.result["user_message_id"]
        owner = await login(c, "sre-oturum", "parola-test-12345")
        other = await mkuser(c, h, "oturum-baska", "sre")
        grouped = (await c.get("/api/agent-traces", headers=owner)).json()
        flat = (await c.get("/api/agent-traces", headers=owner, params={"group": "false"})).json()
        by_q = (await c.get("/api/agent-traces", headers=owner, params={"q": "sorgu kilitliyor"})).json()
        by_kind = (await c.get("/api/agent-traces", headers=owner, params={"kind": "chat_turn"})).json()
        d1 = (await c.get(f"/api/agent-traces/chat-{mids[0]}", headers=owner)).json()
        d2 = (await c.get(f"/api/agent-traces/chat-{mids[1]}", headers=owner)).json()
        d_other_conv = (await c.get(f"/api/agent-traces/chat-{omid}", headers=owner)).json()
        l_other = (await c.get("/api/agent-traces", headers=other)).json()
        rx = next(e["node_exec_id"] for e in d2["events"] if e["event_type"] == "node_start" and e["node"] == "route")
        route2 = (await c.get(f"/api/agent-traces/chat-{mids[1]}/node-execs/{rx}", headers=owner)).json()
        return locals()
    r = with_client(api_settings, tmp_path, fn, llm=FakePort(route_fail=True))
    first, second, lone = (f"chat-{r['mids'][0]}", f"chat-{r['mids'][1]}", f"chat-{r['omid']}")
    # ikinci turun route node'u önceki turun kararını görmez; odağı ve son investigation'ı görür
    si = r["route2"]["before"]["value"]
    assert si["route"] is None and si["investigation"] is None and si["memory"] is None
    assert si["question"] == "Hangi sorgu kilitliyor?" and si["last_investigation_id"] and si["focus"]
    assert r["route2"]["update"]["value"]["route"]["intent"]
    rows = {x["run_id"]: x for x in r["grouped"]["items"]}
    assert r["grouped"]["grouped"] is True and r["grouped"]["total"] == 2
    assert first in rows and second not in rows and lone in rows
    assert rows[first]["session_count"] == 2 and rows[lone]["session_count"] == 1
    assert rows[first]["session_last_at"] > rows[first]["started_at"]
    # son etkinliğe göre sıralı: en son soru sorulan sohbet üstte
    assert [x["run_id"] for x in r["grouped"]["items"]] == [lone, first]
    # group=false ve filtreler: her tur ayrı satır (arama ikinci turun sorusunu bulur)
    assert {first, second, lone} <= {x["run_id"] for x in r["flat"]["items"]} and r["flat"]["grouped"] is False
    assert [x["run_id"] for x in r["by_q"]["items"]] == [second] and r["by_q"]["items"][0]["session_count"] == 2
    assert {x["run_id"] for x in r["by_kind"]["items"]} == {first, second, lone}
    # detay: hangi turdan açılırsa açılsın aynı oturum, başlangıç sırasıyla
    for d in (r["d1"], r["d2"]):
        assert [x["run_id"] for x in d["session"]] == [first, second]
        assert [x["title"] for x in d["session"]] == ["Checkin neden yavaşladı?", "Hangi sorgu kilitliyor?"]
    assert [x["run_id"] for x in r["d_other_conv"]["session"]] == [lone]
    # başka kullanıcı sohbet turlarını görmez; görebildiği analizler tek başına satırdır
    assert all(x["kind"] == "analysis" and x["session_count"] == 1 for x in r["l_other"]["items"])


def test_trace_store_failure_does_not_change_analysis(api_settings, tmp_path, monkeypatch):
    from sre_platform.services import agent_trace as svc
    gw, _ = gateway(PLAN)

    async def fn(c, app):
        base = await _run(app)

        async def broken_flush(self):
            while not self.q.empty():
                self.q.get_nowait()
                self.lost += 1
        monkeypatch.setattr(svc.TraceSession, "flush", broken_flush)
        again = await _run(app)
        async with transaction(app.state.rt.sm) as s:
            row = (await s.execute(select(AgentTraceRun).where(AgentTraceRun.run_id == again[1]))).scalar_one()
        return base, again, row
    base, again, row = with_client(api_settings, tmp_path, fn, gw=gw)
    assert again[2] == base[2] and again[3] == base[3]                 # durum ve risk aynı
    assert row.lost_events > 0 and row.event_count == 0 and row.status == "completed"
