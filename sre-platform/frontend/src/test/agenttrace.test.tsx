import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import AgentTracePage, { buildSteps, groupCalls, mergeFlow, msgText, rootErrors, tokenTotals } from "@/pages/AgentTracePage";
import { AuthProvider } from "@/services/auth";
import { tokenStore } from "@/services/api";
import type { NodeExec, TraceCall, TraceDetail, TraceEventMeta, TraceRunRow } from "@/types/api";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function mockFetch(routes: [string, unknown][]) {
  const f = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const hit = routes.find(([k]) => url.startsWith(k));
    return hit ? json(hit[1]) : json({ error: "not_found", message: url, correlation_id: "c" }, 404);
  });
  vi.stubGlobal("fetch", f);
  return f;
}

function wrap(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/agent-trace/:key?" element={<AgentTracePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  tokenStore.clear();
});

const USER = { id: "u1", username: "nobetci", display_name: "Nöbetçi", role: "sre", is_active: true, last_login_at: null, created_at: "2026-11-21T00:00:00Z" };
let seq = 0;
const ev = (p: Partial<TraceEventMeta>): TraceEventMeta => ({
  event_id: `e${++seq}`, sequence: seq, ts: "2026-11-26T10:00:00Z", event_type: "stream", node: null, node_exec_id: null, step: null,
  attempt: null, call_id: null, related_call_id: null, status: null, duration_ms: null, truncated: false, size_bytes: 10, summary: {}, ...p,
});
const events = [
  ev({ event_type: "run_start" }),
  ev({ event_type: "node_start", node: "collect", node_exec_id: "t-col", step: 2, attempt: 1 }),
  ev({ event_type: "node_end", node: "collect", node_exec_id: "t-col", step: 2, attempt: 1, status: "ok", duration_ms: 1200 }),
  ev({ event_type: "state_out", step: 2, summary: { nodes: ["collect"] } }),
  ev({ event_type: "transition", step: 2, summary: { from: ["collect"], to: ["analyze"] } }),
  ev({ event_type: "node_start", node: "analyze", node_exec_id: "t-ana", step: 3, attempt: 1 }),
  ev({ event_type: "node_end", node: "analyze", node_exec_id: "t-ana", step: 3, attempt: 1, status: "ok" }),
  ev({ event_type: "routing", node: "analyze", node_exec_id: "t-ana", step: 3, summary: { function: "needs_extra", result: "explain" } }),
  ev({ event_type: "llm_request", node: "route", node_exec_id: "t-r", step: 1, attempt: 1, call_id: "llm-1", summary: { task: "route_question" } }),
  ev({ event_type: "validation_error", node: "route", node_exec_id: "t-r", step: 1, attempt: 1, call_id: "p-1", related_call_id: "llm-1", status: "error", summary: { errors: 1 } }),
  ev({ event_type: "llm_request", node: "route", node_exec_id: "t-r", step: 1, attempt: 2, call_id: "llm-2", summary: { task: "route_question" } }),
];
const detail: TraceDetail = {
  run: { trace_id: "tr1", run_id: "man-1", kind: "analysis", trigger: "manual", status: "completed", recorded: true, investigation_id: "i1", thread_id: "man-1",
    started_at: "2026-11-26T10:00:00Z", duration_ms: 5000, attempt: 1, capture: "complete", event_count: events.length },
  events, children: [], parent: null, langsmith_url: "https://ls.test/r/1",
};
const results = { http: { status: "OK", records: { _records_omitted: true, count: 12, fields: ["p95"] } } };
const col: NodeExec = {
  node: "collect", node_exec_id: "t-col", step: 2, attempt: 1, status: "ok", duration_ms: 1200,
  before: { captured: true, truncated: false, value: { plan: { apps: ["reservation-service"] } }, event_id: "e2" },
  update: { captured: true, truncated: false, value: { results }, error: null, event_id: "e3" },
  after: { captured: true, truncated: false, value: { plan: { apps: ["reservation-service"] }, results }, combined: false, step_node_exec_ids: ["t-col"], event_id: "e4" },
  diff: { available: true, reason: null, changes: [{ path: "results.http.status", change: "added", old: null, new: "OK" }] },
  transition_in: { from: ["plan"], from_exec_ids: [], routing: null, event_id: "x" },
  transition_out: { to: ["analyze"], routing: null, to_exec_ids: ["t-ana"], event_id: "e5" },
  events: [],
};
const ana: NodeExec = {
  ...col, node: "analyze", node_exec_id: "t-ana", step: 3,
  before: { ...col.after, event_id: "e6" },
  reads: { keys: ["results"], bulk: false },
  guardrails: {
    checks: 5, passed: 4, changed: 1, stopped: 0, other: 0,
    items: [
      { id: "g1", run_id: "rep-1", stage: "node_start", phase: "before", policy_key: "loop-guard", policy_name: "Node çalıştırma sınırı", category: "runtime", decision: "passed", enforced: true, severity: "high", reason: null, error: null, count: 1, duration_ms: 0.2, tool: null, model: null },
      { id: "g2", run_id: "rep-1", stage: "llm_request", phase: "during", policy_key: "pii-mask", policy_name: "Hassas veri maskeleme", category: "privacy", decision: "passed", enforced: true, severity: "high", reason: null, error: null, count: 3, duration_ms: 0.4, tool: null, model: "claude-opus-5-5" },
      { id: "g3", run_id: "rep-1", stage: "llm_response", phase: "during", policy_key: "risk-consistency", policy_name: "Risk tutarlılığı", category: "output", decision: "sanitized", enforced: true, severity: "medium", reason: "yanıttaki risk değeri hesaplananla tutarsız", error: null, count: 1, duration_ms: 2, tool: null, model: "claude-opus-5-5", matched: [{ type: "band" }], thresholds: {}, changed_fields: ["$.text"], snapshot: { before: { text: "risk kritik" }, after: { text: "…" } } },
    ],
  },
  explain_report: { report: { id: "rep-1", risk: { overall: { score: 72 } }, evidence: [] }, llm_payload: { risk: { overall: { score: 72 } }, status: "complete" }, sent_to_llm: true, event_id: "e99" },
  update: { captured: true, truncated: false, value: { attribution: { mechanism: "row_lock" } }, error: null, event_id: "e7" },
  after: { captured: true, truncated: false, value: { results, attribution: { mechanism: "row_lock" } }, combined: false, step_node_exec_ids: ["t-ana"], event_id: "e8" },
  diff: { available: true, reason: null, changes: [{ path: "attribution.mechanism", change: "added", old: null, new: "row_lock" }] },
  transition_in: { from: ["collect"], from_exec_ids: ["t-col"], routing: null, event_id: "e5" },
  transition_out: { to: ["explain"], routing: { analyze: [{ function: "needs_extra", result: "explain" }] }, to_exec_ids: [], event_id: "e9" },
};
const call: TraceCall = {
  call_id: "llm-1",
  events: [
    { ...events[8], payload: { source: "framework", task: "route_question", model: "claude-test", messages: [{ role: "user", content: "soru" }] } },
    { ...events[9], payload: { error_type: "ValidationError", model: "ChatRoute", errors: [{ path: "window.minutes", type: "greater_than_equal", message: "Input should be ≥ 1" }] },
      followup: { kind: "retry", call_id: "llm-2", attempt: 2, event_id: "e11" } },
  ],
};

describe("AgentTracePage", () => {
  it("collect → analyze: Before / Node Update / After / Diff ve gerçek state alanı", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1/node-execs/t-col", col],
      ["/api/agent-traces/man-1/node-execs/t-ana", ana],
      ["/api/agent-traces/man-1/calls/llm-1", call],
      ["/api/agent-traces/man-1", detail],
    ]);
    wrap("/agent-trace/man-1?v=events");
    const tl = await screen.findByRole("list", { name: "olay zaman çizelgesi" });
    expect(within(tl).getByText(/Graph adımı 2/)).toBeInTheDocument();

    // collect
    await userEvent.click(within(tl).getAllByRole("button", { name: /Node başladı · State In\s*collect/ })[0]);
    expect(await screen.findByText("Before · State In")).toBeInTheDocument();
    expect(screen.getByText("After · State Out")).toBeInTheDocument();
    expect(screen.getAllByText(/^results:/)).toHaveLength(1); // yalnız After'da (collect'in ürettiği alan)
    expect(screen.getByText(/^results:/)).toHaveAttribute("data-bold", "true");
    expect(screen.getByText(/Okunan alan kaydı yok/)).toBeInTheDocument();      // eski run: okuma kaydı yok
    expect(screen.queryByRole("tab", { name: "Rapor ve payload" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Node Update" }));
    expect(await screen.findByText(/^results:/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Diff/ }));
    expect(await screen.findByText("results.http.status")).toBeInTheDocument();
    // geçiş: collect → analyze (bağlantıyla analyze run'ına atlanır)
    await userEvent.click(screen.getByRole("button", { name: "analyze" }));

    // analyze
    expect(await screen.findByText(/graph adımı 3/)).toBeInTheDocument();
    expect(screen.getAllByText(/^results:/)).toHaveLength(2); // State In'de collect'in sonucu var
    expect(screen.getByText(/routing: needs_extra\(\) → explain/)).toBeInTheDocument();
    // State In: okunan alan kalın; State Out: eklenen alan kalın, dokunulmayan alan normal
    const [inResults, outResults] = screen.getAllByText(/^results:/);
    expect(inResults).toHaveAttribute("data-bold", "true");
    expect(outResults).not.toHaveAttribute("data-bold");
    expect(screen.getByText(/^attribution:/)).toHaveAttribute("data-bold", "true");
    expect(screen.getByText(/node'un adıyla okuduğu alanlar \(1\)/)).toBeInTheDocument();
    // Guardrails sekmesi: node başlamadan önce / çalışırken / bittikten sonra
    await userEvent.click(screen.getByRole("tab", { name: "Guardrails (5)" }));
    expect(await screen.findByText(/5 kontrol çalıştı: 4 geçti, 1 içeriği değiştirdi\./)).toBeInTheDocument();
    const during = within(screen.getByRole("region", { name: "Node çalışırken" }));
    expect(during.getByText("Risk tutarlılığı")).toBeInTheDocument();
    expect(during.getByText("düzeltildi")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Node başlamadan önce" })).getByText("Node çalıştırma sınırı")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Node bittikten sonra" })).getByText(/kontrol yok/)).toBeInTheDocument();
    await userEvent.click(during.getByRole("button", { name: "ayrıntı" }));
    expect(await screen.findByText("Önce (maskeli)")).toBeInTheDocument();
    expect(screen.getByText(/Değişen alanlar: \$\.text/)).toBeInTheDocument();
    // Rapor ve payload sekmesi: yalnız kaydı olan node'da (collect'te yoktu)
    await userEvent.click(screen.getByRole("tab", { name: "Rapor ve payload" }));
    expect(await screen.findByText("Hazırlanan rapor (taslak)")).toBeInTheDocument();
    expect(screen.getByText("LLM payload (modele gönderilen veri)")).toBeInTheDocument();
    expect(screen.getAllByText(/^risk:/)).toHaveLength(2);
    await userEvent.click(screen.getByRole("tab", { name: "Node Update" }));
    expect(await screen.findByText(/^attribution:/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Diff/ }));
    const row = (await screen.findByText("attribution.mechanism")).closest("tr")!;
    expect(within(row).getByText("eklendi")).toBeInTheDocument();
    expect(within(row).getByText("row_lock")).toBeInTheDocument();
  });

  it("validation error: alan yolu ve retry bağlantısı; framework/provider ayrımı", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1/calls/llm-1", call],
      ["/api/agent-traces/man-1", detail],
    ]);
    wrap("/agent-trace/man-1?f=errors");
    const tl = await screen.findByRole("list", { name: "olay zaman çizelgesi" });
    await userEvent.click(within(tl).getByRole("button", { name: /Validation Error/ }));
    expect(await screen.findByText("window.minutes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry: deneme #2/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Provider Request" }));
    expect(await screen.findByText(/Kaydedilemedi/)).toBeInTheDocument();
  });

  it("eski run: trace verisi kaydedilmemiş", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/legacy-1", { ...detail, run: { ...detail.run, run_id: "legacy-1", recorded: false, capture: "none" }, events: [] }],
    ]);
    wrap("/agent-trace/legacy-1");
    expect(await screen.findByText("Bu run için trace verisi kaydedilmemiş")).toBeInTheDocument();
  });

  it("varsayılan görünüm adımlar: node başına tek satır, açıklama ve özet paneli", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1/node-execs/t-col", col],
      ["/api/agent-traces/man-1", detail],
    ]);
    wrap("/agent-trace/man-1");
    const list = await screen.findByRole("list", { name: "adım akışı" });
    expect(within(list).getAllByRole("button", { name: /^Adım \d+: / })).toHaveLength(3); // collect, analyze, route
    expect(within(list).getByText("Dynatrace MCP üzerinden signal'ları toplar")).toBeInTheDocument();
    expect(within(list).getByText("1 hata")).toBeInTheDocument(); // route: validation error
    // hiçbir şey seçili değilken özet
    expect(screen.getByText("En uzun süren adımlar")).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: "Adım 1: collect" }));
    expect(await screen.findByText("Before · State In")).toBeInTheDocument();
  });

  it("ilgili kayıtlar: retrieval yapan node'da Memory Retrieval kaydı doğrudan açılır", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const withRel: TraceDetail = {
      ...detail,
      run: { ...detail.run, related: { guardrail: {}, memory: { collect: 3 }, middleware: 0, retrieval: { collect: "r-77" } } },
    };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1", withRel],
    ]);
    wrap("/agent-trace/man-1");
    const note = await screen.findByRole("note", { name: "collect ilgili kayıtlar" });
    expect(within(note).getByRole("link", { name: "Memory Retrieval kaydını aç" }))
      .toHaveAttribute("href", "/agent-memory?tab=retrieval&run_id=man-1&retrieval=r-77");
    expect(within(note).getByRole("link", { name: "memory: 3 işlem" })).toHaveAttribute("href", "/agent-memory?tab=activity&run_id=man-1");
    // retrieval'ı olmayan node'da bağlantı yok
    expect(screen.getAllByRole("link", { name: "Memory Retrieval kaydını aç" })).toHaveLength(1);
  });

  it("tek akış: danışma turunun analizi investigate adımının içinde, olayları kendi run'ından okunur", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const at = (sec: number) => `2026-11-26T10:00:${String(sec).padStart(2, "0")}Z`;
    const parentEvents = [
      ev({ event_type: "run_start", ts: at(0) }),
      ev({ event_type: "node_start", node: "route", node_exec_id: "p-route", step: 1, attempt: 1, ts: at(0) }),
      ev({ event_type: "node_end", node: "route", node_exec_id: "p-route", step: 1, attempt: 1, status: "ok", duration_ms: 1000, ts: at(1) }),
      ev({ event_type: "node_start", node: "investigate", node_exec_id: "p-inv", step: 2, attempt: 1, ts: at(1) }),
      ev({ event_type: "node_end", node: "investigate", node_exec_id: "p-inv", step: 2, attempt: 1, status: "ok", duration_ms: 9000, ts: at(10) }),
      ev({ event_type: "node_start", node: "respond", node_exec_id: "p-res", step: 4, attempt: 1, ts: at(10) }),
      ev({ event_type: "node_end", node: "respond", node_exec_id: "p-res", step: 4, attempt: 1, status: "ok", duration_ms: 2000, ts: at(12) }),
    ];
    const childEvents = [
      ev({ event_type: "run_start", ts: at(2) }),
      ev({ event_type: "node_start", node: "plan", node_exec_id: "c-plan", step: 1, attempt: 1, ts: at(2) }),
      ev({ event_type: "node_end", node: "plan", node_exec_id: "c-plan", step: 1, attempt: 1, status: "ok", duration_ms: 5, ts: at(2) }),
      ev({ event_type: "node_start", node: "collect", node_exec_id: "c-col", step: 2, attempt: 1, ts: at(2) }),
      ev({ event_type: "node_end", node: "collect", node_exec_id: "c-col", step: 2, attempt: 1, status: "ok", duration_ms: 6000, ts: at(8) }),
      ev({ event_type: "node_start", node: "finalize", node_exec_id: "c-fin", step: 3, attempt: 1, ts: at(8) }),
      ev({ event_type: "node_end", node: "finalize", node_exec_id: "c-fin", step: 3, attempt: 1, status: "ok", duration_ms: 5, ts: at(8) }),
    ];
    const snap = (value: unknown) => ({ captured: true, truncated: false, value, event_id: "s" });
    const invExec = { ...col, node: "investigate", node_exec_id: "p-inv",
      before: snap({ question: "Son 10 dakikada checkin neden yavaşladı?", route: { intent: "analyze", minutes: 10, focus_apps: ["checkin-service"] }, messages: [{ role: "user" }], focus: { apps: [] } }),
      update: { ...col.update, value: { investigation: { run_id: "chat-20261126-a1", status: "COMPLETED", risk_score: 72, severity: "high", mechanism: "row_lock" }, last_investigation_id: "inv-9" } } };
    const planExec = { ...col, node: "plan", node_exec_id: "c-plan", before: snap({ run_id: "chat-20261126-a1", mode: "chat", question: "Son 10 dakikada checkin neden yavaşladı?", start: "2026-11-26T09:50:00Z", end: "2026-11-26T10:00:00Z", window_source: "user_question", use_llm: true, notes: ["Odak: checkin-service"] }) };
    const finExec = { ...col, node: "finalize", node_exec_id: "c-fin", update: { ...col.update, value: { report: { id: "chat-20261126-a1", status: "complete", risk: { overall: { score: 72, band: "high" } }, causality: { primary_mechanism: "row_lock" }, impacted: { "checkin-service": {} } } } } };
    const child = { ...detail.run, run_id: "chat-20261126-a1", parent_run_id: "chat-m1", duration_ms: 7000, started_at: at(2), events: childEvents };
    const chat: TraceDetail = {
      run: { ...detail.run, run_id: "chat-m1", kind: "chat_turn", trigger: "chat", investigation_id: null, duration_ms: 12000, title: "Checkin neden yavaşladı?" },
      events: parentEvents, children: [child], parent: null, langsmith_url: null,
    };
    // saf birleştirme: analiz bloğu investigate'in başlangıcından hemen sonra, bölünmeden
    const flow = mergeFlow("chat-m1", parentEvents, [child]);
    expect(flow.map((e) => e.node ?? e.event_type).join(" ")).toBe(
      "run_start route route investigate run_start plan plan collect collect finalize finalize investigate respond respond");
    expect(flow.filter((e) => e.depth === 1).every((e) => e.runKey === "chat-20261126-a1" && e.parentExec === "p-inv")).toBe(true);
    const steps = buildSteps(flow, [child]);
    expect(steps.map((x) => x.node)).toEqual(["route", "investigate", "respond"]);
    expect(steps[1].sub.map((x) => x.node)).toEqual(["plan", "collect", "finalize"]);

    const f = mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/chat-20261126-a1/node-execs/c-col", { ...col, node_exec_id: "c-col" }],
      ["/api/agent-traces/chat-20261126-a1/node-execs/c-plan", planExec],
      ["/api/agent-traces/chat-20261126-a1/node-execs/c-fin", finExec],
      ["/api/agent-traces/chat-m1/node-execs/p-inv", invExec],
      // alt run'ın adresi açılırsa üst akışa yönlenir
      ["/api/agent-traces/chat-20261126-a1", { run: child, events: childEvents, children: [], parent: chat.run, langsmith_url: null }],
      ["/api/agent-traces/chat-m1", chat],
    ]);
    wrap("/agent-trace/chat-20261126-a1");
    expect(await screen.findByText("Checkin neden yavaşladı?", { selector: "div" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "adım akışı" });
    const inner = within(list).getByRole("list", { name: "investigate içindeki adımlar" });
    expect(within(inner).getAllByRole("button", { name: /^Adım 2\.\d: / })).toHaveLength(3);
    expect(within(list).getByRole("button", { name: "Adım 3: respond" })).toBeInTheDocument();
    await userEvent.click(within(inner).getByRole("button", { name: "Adım 2.2: collect" }));
    expect(await screen.findByText("Before · State In")).toBeInTheDocument();
    expect(f.mock.calls.some(([u]) => String(u).includes("/agent-traces/chat-20261126-a1/node-execs/c-col"))).toBe(true);
    // State aktarımı: yalnız sohbet turunun investigate node'unda; gidiş ve dönüş gerçek değerlerle
    expect(screen.queryByRole("tab", { name: "State aktarımı" })).not.toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: "Adım 2: investigate" }));
    await userEvent.click(await screen.findByRole("tab", { name: "State aktarımı" }));
    const go = within(await screen.findByRole("table", { name: "gidiş aktarımı" }));
    expect(go.getByText("window_source").closest("tr")).toHaveTextContent("user_question");
    expect(go.getByText("start").closest("tr")).toHaveTextContent("26-11-2026 12:50");
    const back = within(screen.getByRole("table", { name: "dönüş aktarımı" }));
    expect(back.getByText("investigation.risk_score").closest("tr")).toHaveTextContent("report.risk.overall.score72→investigation.risk_score72");
    expect(back.getByText("investigation.severity").closest("tr")).toHaveTextContent("high");
    expect(screen.getByText(/Analize aktarılmayan ChatState alanları/)).toHaveTextContent("messages, focus");
  });

  it("liste: başlık (soru) ve analiz içeren soru tek satır", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const row: TraceRunRow = {
      trace_id: "t1", run_id: "chat-m1", kind: "chat_turn", trigger: "chat", status: "completed", started_at: "2026-11-26T10:00:00Z", duration_ms: 12000,
      event_count: 47, investigation_id: null, thread_id: "th", parent_run_id: null, recorded: true, problems: 0, truncated_count: 0,
      title: "Checkin neden yavaşladı?", child_count: 1, child_run_ids: ["chat-20261126-a1"],
    };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces?", { items: [row], total: 1, page: 1, size: 50, pages: 1 }],
    ]);
    wrap("/agent-trace");
    const link = await screen.findByRole("link", { name: "Checkin neden yavaşladı?" });
    const tr = link.closest("tr")!;
    expect(within(tr).getByText("chat-m1")).toBeInTheDocument();
    expect(within(tr).getByText("analiz içerir")).toBeInTheDocument();
    expect(within(tr).getByText("Danışma")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2); // başlık satırı + tek run
  });

  it("iyileştirmeler: özel agent adı / etiketi, token, atlanan adım, kök hata, mesaj görünümü ve gizli stream", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const evs = [
      ev({ event_type: "run_start" }),
      ev({ event_type: "stream", step: -1, summary: { mode: "debug", type: "checkpoint" } }),
      ev({ event_type: "state_out", step: -1 }),
      ev({ event_type: "state_out", step: 0 }),
      ev({ event_type: "node_start", node: "llm_1", node_exec_id: "x-llm", step: 1, attempt: 1 }),
      ev({ event_type: "llm_request", node: "llm_1", node_exec_id: "x-llm", step: 1, attempt: 1, call_id: "c-1", summary: { task: "llm_1", model: "claude-test" } }),
      ev({ event_type: "llm_response", node: "llm_1", node_exec_id: "x-llm", step: 1, attempt: 1, call_id: "c-1", status: "error", summary: { task: "llm_1", input_tokens: 1200, output_tokens: 34 } }),
      ev({ event_type: "stream", node: "llm_1", summary: { mode: "updates" } }),
      ev({ event_type: "node_end", node: "llm_1", node_exec_id: "x-llm", step: 1, attempt: 1, status: "error", duration_ms: 400 }),
      ev({ event_type: "node_start", node: "analyze", node_exec_id: "x-ana", step: 2, attempt: 1 }),
      ev({ event_type: "node_end", node: "analyze", node_exec_id: "x-ana", step: 2, attempt: 1, status: "ok", duration_ms: 5, summary: { skip_reason: "ek evidence gerektiren mechanism yok" } }),
      ev({ event_type: "routing", node: "analyze", node_exec_id: "x-ana", step: 2, summary: { function: "needs_extra", result: "explain" } }),
      ev({ event_type: "run_end", status: "error" }),
    ];
    const flow = mergeFlow("agent-1", evs);
    // aynı hata LLM Response → Node Update → Run bitti olarak üç olayda; kök hata tek
    expect(flow.filter((e) => e.status === "error")).toHaveLength(3);
    expect(rootErrors(flow).map((e) => e.event_type)).toEqual(["llm_response"]);
    expect(tokenTotals(flow)).toEqual({ input: 1200, output: 34, calls: 1 });
    const steps = buildSteps(flow);
    expect(steps[0].errors).toBe(1);
    expect(steps[0].tok["c-1"]).toEqual({ input: 1200, output: 34 });
    expect(steps[1].skipped).toEqual({ nodes: ["extra_evidence"], fn: "needs_extra", to: "explain", reason: "ek evidence gerektiren mechanism yok" });
    expect(msgText([{ type: "text", text: "a" }, "b"])).toBe("a\n\nb");

    const run = { ...detail.run, run_id: "agent-1", kind: "custom_agent" as const, trigger: "test", status: "failed", investigation_id: null, title: "son 20 dakikada ne oldu",
      agent_id: "ag-1", agent_name: "Deneme Agent", agent_version: "draft", nodes: { llm_1: { label: "Yanıt üret", type: "llm" }, analyze: { label: "Risk ve mechanism", type: "sre_analyze" } } };
    const c1: TraceCall = {
      call_id: "c-1",
      events: [
        { ...evs[5], payload: { source: "framework", task: "llm_1", model: "claude-test", messages: [{ role: "system", content: "Sen bir SRE asistanısın." }, { role: "human", content: [{ type: "text", text: "son 20 dakikada ne oldu" }] }] } },
        { ...evs[6], payload: { task: "llm_1", content: "Sorun görünmüyor.", finish_reason: "end_turn", usage: { input_tokens: 1200, output_tokens: 34 }, provider_response_status: "captured", provider_response: {} } },
      ],
    };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/agent-1/calls/c-1", c1],
      ["/api/agent-traces/agent-1/node-execs/x-llm", { ...col, node: "llm_1", node_exec_id: "x-llm", step: 1 }],
      ["/api/agent-traces/agent-1/node-execs/x-ana", { ...ana, node_exec_id: "x-ana", step: 2 }],
      ["/api/agent-traces/agent-1", { run, events: evs, children: [], parent: null, langsmith_url: null }],
    ]);
    wrap("/agent-trace/agent-1");
    // başlık kartı: girdi, agent bağlantısı, token toplamı, tek hata
    expect(await screen.findByText("son 20 dakikada ne oldu", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Deneme Agent" })).toHaveAttribute("href", "/agent-builder/ag-1");
    expect(screen.getAllByText("1.200 / 34").length).toBeGreaterThan(0);
    // özet: run'daki LLM çağrıları tablosu (görev, model, token, sonuç)
    const llmTable = await screen.findByRole("region", { name: "LLM çağrıları" });
    expect(within(llmTable).getByRole("button", { name: "llm_1" })).toBeInTheDocument();
    expect(llmTable).toHaveTextContent("1.200 / 34");
    expect(screen.getByTitle("Aynı hatanın zincirleme tekrarları tek sayılır")).toHaveTextContent("1");
    // adımlar: etiket + kimlik · tür; token; atlanan adım
    const list = await screen.findByRole("list", { name: "adım akışı" });
    const s1 = within(list).getByRole("button", { name: "Adım 1: llm_1" });
    expect(within(s1).getByText("Yanıt üret")).toBeInTheDocument();
    expect(within(s1).getByText("llm_1 · LLM")).toBeInTheDocument();
    expect(within(list).getByText("1.200 / 34 token")).toBeInTheDocument();
    expect(within(list).getByRole("note", { name: "extra_evidence atlandı" })).toHaveTextContent("ek evidence gerektiren mechanism yok");
    // klavye: ↓ sonraki adımı seçer; Özete dön seçimi kaldırır
    await userEvent.click(s1);
    await userEvent.keyboard("{ArrowDown}");
    expect(within(list).getByRole("button", { name: "Adım 2: analyze" })).toHaveAttribute("aria-current", "true");
    await userEvent.click(screen.getByRole("button", { name: /Özete dön/ }));
    expect(await screen.findByText("En uzun süren adımlar")).toBeInTheDocument();
    // LLM çağrısı: mesajlar düz metin, özet satırı, yanıt metni
    await userEvent.click(within(list).getByRole("button", { name: /LLM: llm_1/ }));
    // çağrı önce Özet sekmesiyle açılır
    expect(await screen.findByRole("group", { name: "Girdi token" })).toHaveTextContent("1.200");
    await userEvent.click(screen.getByRole("tab", { name: "LLM Request" }));
    const msgs = await screen.findByRole("list", { name: "mesajlar" });
    expect(within(msgs).getByText("System")).toBeInTheDocument();
    expect(within(msgs).getByText("Sen bir SRE asistanısın.")).toBeInTheDocument();
    expect(within(msgs).getByText("son 20 dakikada ne oldu")).toBeInTheDocument();
    expect(screen.getByLabelText("çağrı özeti")).toHaveTextContent("1.200 girdi / 34 çıktı");
    await userEvent.click(screen.getByRole("radio", { name: "JSON" }));
    expect(await screen.findByText(/^messages:/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "LLM Response" }));
    expect(within(await screen.findByLabelText("yanıt metni")).getByText("Sorun görünmüyor.")).toBeInTheDocument();
    // tüm olaylar: stream gizli, iç adımlar tek "Graph başlangıcı" başlığında
    await userEvent.click(screen.getByRole("radio", { name: "Tüm olaylar" }));
    const tl = await screen.findByRole("list", { name: "olay zaman çizelgesi" });
    expect(within(tl).queryByText("Stream olayı")).not.toBeInTheDocument();
    expect(within(tl).getAllByText("Graph başlangıcı")).toHaveLength(1);
    expect(within(tl).getAllByText(/^Graph adımı 1$/)).toHaveLength(1);
    // stream olayları için filtre ya da "göster" bağlantısı yok
    expect(screen.queryByRole("radio", { name: "Stream" })).not.toBeInTheDocument();
    expect(screen.queryByText(/stream olayı gizli/)).not.toBeInTheDocument();
  });

  it("adım satırı: node fonksiyonu, LLM modeli / süresi ve routing kararı", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const fn = { name: "analyze", qualname: "make_nodes.<locals>.analyze", module: "airlab_agent.graph", file: "airlab_agent/graph.py", line: 212, is_async: false };
    const ref = { name: "needs_extra", file: "airlab_agent/graph.py", line: 330 };
    const evs = [
      ev({ event_type: "node_start", node: "analyze", node_exec_id: "f-ana", step: 1, attempt: 1, summary: { node_function: fn } }),
      ev({ event_type: "routing", node: "analyze", node_exec_id: "f-ana", step: 1, summary: { function: "needs_extra", result: "explain", function_ref: ref } }),
      ev({ event_type: "node_end", node: "analyze", node_exec_id: "f-ana", step: 1, attempt: 1, status: "ok", duration_ms: 300 }),
      ev({ event_type: "node_start", node: "explain", node_exec_id: "f-exp", step: 2, attempt: 1 }), // eski kayıt: fonksiyon bilgisi yok
      ev({ event_type: "llm_request", node: "explain", node_exec_id: "f-exp", step: 2, attempt: 1, call_id: "f-c1", summary: { task: "explain_findings", model: "claude-opus-5-5" } }),
      ev({ event_type: "llm_response", node: "explain", node_exec_id: "f-exp", step: 2, attempt: 1, call_id: "f-c1", status: "ok", duration_ms: 12300, summary: { input_tokens: 18400, output_tokens: 2100 } }),
      ev({ event_type: "llm_request", node: "explain", node_exec_id: "f-exp", step: 2, attempt: 2, call_id: "f-c2", summary: { task: "explain_findings" } }),
    ];
    const steps = buildSteps(mergeFlow("man-9", evs));
    expect(steps[0].fn).toEqual(fn);
    expect(steps[0].route).toEqual({ fn: "needs_extra", to: "explain", event_id: evs[1].event_id, ref });
    expect(steps[1].fn).toBeNull();
    expect(steps[1].done).toEqual({ "f-c1": { duration_ms: 12300, error: false } });
    const d: TraceDetail = { ...detail, run: { ...detail.run, run_id: "man-9", event_count: evs.length }, events: evs };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-9/events/", { ...evs[1], payload: { function: "needs_extra", result: "explain" } }],
      ["/api/agent-traces/man-9", d],
    ]);
    wrap("/agent-trace/man-9");
    const list = await screen.findByRole("list", { name: "adım akışı" });
    expect(within(list).getByText("analyze()")).toBeInTheDocument();
    expect(within(list).getByText("airlab_agent/graph.py:212")).toBeInTheDocument();
    expect(within(list).queryByText("explain()")).not.toBeInTheDocument();
    expect(within(list).getByText("claude-opus-5-5")).toBeInTheDocument();
    expect(within(list).getByText("18.400 / 2.100 token")).toBeInTheDocument();
    expect(within(list).getByText("yanıt bekleniyor")).toBeInTheDocument(); // ikinci çağrının yanıtı yok
    const route = within(list).getByRole("button", { name: "Routing kararı: needs_extra → explain" });
    expect(route).toHaveAttribute("title", "Kararı veren fonksiyon: airlab_agent/graph.py:330");
  });

  it("fonksiyon çağrıları: başlangıç sırası, ×N grubu, MCP etiketi ve graph geçişi", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const call = (name: string, at: string, p: Partial<TraceEventMeta> = {}, s: Record<string, unknown> = {}) =>
      ev({ event_type: "fn_call", node: "collect", node_exec_id: "g-col", step: 1, status: "ok", duration_ms: 10, ...p,
        summary: { name, kind: "fn", depth: 1, started_at: `2026-11-26T10:00:${at}+00:00`, fn: { name, file: "airlab_agent/signals.py", line: 240 }, ...s } });
    const kid = [
      ev({ event_type: "node_start", node: "collect", node_exec_id: "g-col", step: 1, attempt: 1 }),
      // olaylar bitiş sırasıyla yazılır: iç çağrılar (DQL) dıştakinden (mcp.run_many) önce gelir
      call("build_queries", "01.000000"),
      call("execute_dql", "02.100000", { duration_ms: 900 }, { kind: "tool", depth: 2, arg_key: "http" }),
      call("execute_dql", "02.200000", { duration_ms: 2100, status: "error" }, { kind: "tool", depth: 2, arg_key: "edges" }),
      call("mcp.run_many", "02.000000", { duration_ms: 2300 }),
      ev({ event_type: "node_end", node: "collect", node_exec_id: "g-col", step: 1, attempt: 1, status: "ok", duration_ms: 2400 }),
    ];
    const top = [
      ev({ event_type: "node_start", node: "investigate", node_exec_id: "g-inv", step: 2, attempt: 1 }),
      ev({ event_type: "node_end", node: "investigate", node_exec_id: "g-inv", step: 2, attempt: 1, status: "ok", duration_ms: 3000 }),
    ];
    const child = { ...detail.run, run_id: "rep-g", kind: "analysis" as const, graph: "airlab-sre-analysis", parent_run_id: "turn-g", events: kid };
    const flow = mergeFlow("turn-g", top, [child]);
    const steps = buildSteps(flow, [child]);
    const groups = groupCalls(steps[0].sub[0].calls);
    expect(groups.map((g) => [g.name, g.depth, g.items.length, g.kind])).toEqual([
      ["build_queries", 1, 1, "fn"], ["mcp.run_many", 1, 1, "fn"], ["execute_dql", 2, 2, "tool"],
    ]);
    expect(groups[2]).toMatchObject({ maxMs: 2100, errors: 1 });
    const d: TraceDetail = {
      ...detail, run: { ...detail.run, run_id: "turn-g", kind: "chat_turn", graph: "chat-turn", trigger: "chat", investigation_id: null, event_count: top.length },
      events: top, children: [child],
    };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/rep-g/events/", { ...kid[2], payload: { name: "execute_dql", kind: "tool", args: { key: "http" } } }],
      ["/api/agent-traces/turn-g", d],
    ]);
    wrap("/agent-trace/turn-g");
    const list = await screen.findByRole("list", { name: "adım akışı" });
    // graph geçişi ve dönüş
    expect(within(list).getByRole("note", { name: "graph geçişi" })).toHaveTextContent("graph geçişi chat-turn → airlab-sre-analysis");
    expect(within(list).getByText(/dönüş →/)).toHaveTextContent("dönüş → chat-turn");
    // çağrı satırları
    const rows = within(within(list).getByRole("list", { name: "fonksiyon çağrıları" }));
    expect(rows.getByText("build_queries()")).toBeInTheDocument();
    const dql = rows.getByRole("button", { name: /execute_dql\(\)/ });
    expect(dql).toHaveTextContent("MCP");
    expect(dql).toHaveTextContent("×2");
    expect(dql).toHaveTextContent("1 hata");
    expect(rows.queryByText("edges")).not.toBeInTheDocument();
    await userEvent.click(dql); // grup açılır: çağrılar signal adıyla
    expect(rows.getByText("edges")).toBeInTheDocument();
    await userEvent.click(rows.getByText("http"));
    expect(await screen.findByText("Fonksiyon çağrısı", { selector: "h2" })).toBeInTheDocument();
  });

  it("çağrı ağacı: otomatik yakalanan tüm fonksiyonlar, ×N sayısı, dal açma / kapama", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const row = (name: string, sort: string, s: Record<string, unknown> = {}, p: Partial<TraceEventMeta> = {}) =>
      ev({ event_type: "fn_call", node: "collect", node_exec_id: "t-col", step: 1, status: "ok", duration_ms: 0, ...p,
        summary: { name, kind: "fn", depth: sort.split(".").length, sort, auto: true, count: 1, max_ms: 0.2, failed: 0, fn: { name, file: "airlab_agent/signals.py", line: 10 }, ...s } });
    const events = [
      ev({ event_type: "node_start", node: "collect", node_exec_id: "t-col", step: 1, attempt: 1 }),
      // @traced çağrıları tek tek ve bitince yazılır; otomatik satırlar node biterken ağaç sırasıyla gelir
      row("execute_dql", "0000.0005.0006", { kind: "tool", auto: undefined, count: undefined, arg_key: "http", started_at: "2026-11-26T10:00:02+00:00" }, { duration_ms: 900 }),
      row("execute_dql", "0000.0005.0006", { kind: "tool", auto: undefined, count: undefined, arg_key: "edges", started_at: "2026-11-26T10:00:03+00:00" }, { duration_ms: 700 }),
      row("guard_node.node", "0000", {}, { duration_ms: 2400 }),
      row("build_queries", "0000.0001", { auto: undefined, count: undefined, started_at: "2026-11-26T10:00:01+00:00" }, { duration_ms: 3 }),
      row("q_http", "0000.0001.0002", { count: 1 }),
      row("iso", "0000.0001.0002.0003", { count: 14, failed: 1, max_ms: 0.4 }, { duration_ms: 2, status: "error" }),
      row("mcp.run_many", "0000.0005", { auto: undefined, count: undefined, started_at: "2026-11-26T10:00:02+00:00" }, { duration_ms: 1700 }),
      ev({ event_type: "node_end", node: "collect", node_exec_id: "t-col", step: 1, attempt: 1, status: "ok", duration_ms: 2400 }),
    ];
    const groups = groupCalls(buildSteps(mergeFlow("rep-t", events, []), [])[0].calls);
    expect(groups.map((g) => [g.name, g.depth, g.count, g.parent, g.auto])).toEqual([
      ["guard_node.node", 1, 1, true, true], ["build_queries", 2, 1, true, false], ["q_http", 3, 1, true, true], ["iso", 4, 14, false, true],
      ["mcp.run_many", 2, 1, true, false], ["execute_dql", 3, 2, false, false],
    ]);
    expect(groups[3]).toMatchObject({ errors: 1, totalMs: 2, maxMs: 0.4 });
    const d: TraceDetail = { ...detail, run: { ...detail.run, run_id: "rep-t", event_count: events.length }, events, children: [] };
    mockFetch([["/api/auth/me", USER], ["/api/agent-traces/rep-t", d]]);
    wrap("/agent-trace/rep-t");
    const list = await screen.findByRole("list", { name: "adım akışı" });
    const rows = within(within(list).getByRole("list", { name: "fonksiyon çağrıları" }));
    // varsayılan: bütün dallar kapalı; + ile dal açılır, − ile kapanır
    const top = rows.getByRole("button", { name: "guard_node.node alt çağrıları" });
    expect(top).toHaveTextContent("+");
    expect(rows.queryByText("build_queries()")).not.toBeInTheDocument();
    expect(within(list).getByText(/6 fonksiyon satırı, 1 görünüyor/)).toBeInTheDocument();
    await userEvent.click(top);
    expect(top).toHaveTextContent("−");
    expect(rows.getByText("build_queries()")).toBeInTheDocument();
    expect(rows.queryByText("q_http()")).not.toBeInTheDocument();
    await userEvent.click(rows.getByRole("button", { name: "build_queries alt çağrıları" }));
    expect(rows.getByText("q_http()")).toBeInTheDocument();
    expect(rows.queryByText("iso()")).not.toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: "tümünü aç" }));
    const iso = rows.getByRole("button", { name: /iso\(\)/ });
    expect(iso).toHaveTextContent("×14");
    expect(iso).toHaveTextContent("1 hata");
    expect(rows.getByRole("button", { name: /execute_dql\(\)/ })).toHaveTextContent("×2");
    expect(rows.getByRole("button", { name: /q_http\(\)/ })).toHaveTextContent("<1 ms");
    await userEvent.click(within(list).getByRole("button", { name: "tümünü kapat" }));
    expect(rows.queryByText("build_queries()")).not.toBeInTheDocument();
  });

  it("oturum: aynı danışmanın soruları listede tek satır, detayda tek sayfada sekmeler", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const row: TraceRunRow = {
      trace_id: "t1", run_id: "chat-m1", kind: "chat_turn", trigger: "chat", status: "completed", started_at: "2026-11-26T10:00:00Z", duration_ms: 12000,
      event_count: 47, investigation_id: null, thread_id: "th", parent_run_id: null, recorded: true, problems: 0, truncated_count: 0,
      title: "Checkin neden yavaşladı?", child_count: 1, child_run_ids: ["chat-a1"], session_count: 2, session_last_at: "2026-11-26T10:05:00Z",
    };
    const session = [
      { trace_id: "t1", run_id: "chat-m1", kind: "chat_turn" as const, trigger: "chat", status: "completed", started_at: "2026-11-26T10:00:00Z", duration_ms: 12000, title: "Checkin neden yavaşladı?" },
      { trace_id: "t2", run_id: "chat-m2", kind: "chat_turn" as const, trigger: "chat", status: "completed", started_at: "2026-11-26T10:05:00Z", duration_ms: 4000, title: "Hangi query bekletiyor?" },
    ];
    const run1 = { ...detail.run, run_id: "chat-m1", kind: "chat_turn" as const, title: "Checkin neden yavaşladı?" };
    const run2 = { ...detail.run, run_id: "chat-m2", kind: "chat_turn" as const, title: "Hangi query bekletiyor?" };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces?", { items: [row], total: 1, page: 1, size: 50, pages: 1 }],
      ["/api/agent-traces/chat-m1", { ...detail, run: run1, session }],
      ["/api/agent-traces/chat-m2", { ...detail, run: run2, session }],
    ]);
    const list = wrap("/agent-trace");
    const link = await screen.findByRole("link", { name: "Checkin neden yavaşladı?" });
    expect(within(link.closest("tr")!).getByText("2 soru")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2); // iki soru tek satır
    list.unmount();

    wrap("/agent-trace/chat-m1");
    const nav = await screen.findByRole("navigation", { name: "danışmadaki sorular" });
    const tabs = within(nav).getAllByRole("link");
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toHaveAttribute("aria-current", "page");
    expect(tabs[1]).not.toHaveAttribute("aria-current");
    await userEvent.click(tabs[1]);
    // ikinci soru aynı sayfada açılır: şerit durur, seçili sekme değişir
    const nav2 = await screen.findByRole("navigation", { name: "danışmadaki sorular" });
    await vi.waitFor(() => expect(within(nav2).getAllByRole("link")[1]).toHaveAttribute("aria-current", "page"));
    expect(within(nav2).getAllByRole("link")[0]).not.toHaveAttribute("aria-current");
  });

  it("liste: özel agent run'ı agent adı ve girdisiyle görünür", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const row: TraceRunRow = {
      trace_id: "t9", run_id: "agent-1", kind: "custom_agent", trigger: "test", status: "completed", started_at: "2026-11-26T10:00:00Z", duration_ms: 900,
      event_count: 12, investigation_id: null, thread_id: "agent-1", parent_run_id: null, recorded: true, problems: 0, truncated_count: 0,
      title: "son 20 dakikada ne oldu", agent_id: "ag-1", agent_name: "Deneme Agent", agent_version: "draft", agent_mode: "test",
    };
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agents", { items: [] }],
      ["/api/agent-traces?", { items: [row], total: 1, page: 1, size: 50, pages: 1 }],
    ]);
    wrap("/agent-trace");
    const tr = (await screen.findByRole("link", { name: "son 20 dakikada ne oldu" })).closest("tr")!;
    expect(within(tr).getByText("Deneme Agent")).toBeInTheDocument();
    expect(within(tr).getByText("draft")).toBeInTheDocument();
  });
});

describe("Agent Trace: explain raporu, model çağrılmadıysa", () => {
  it("LLM payload gösterilmez; sekme yalnız raporu taşır", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1/node-execs/t-ana", { ...ana, explain_report: { ...ana.explain_report!, sent_to_llm: false } }],
      ["/api/agent-traces/man-1", detail],
    ]);
    wrap("/agent-trace/man-1");
    await userEvent.click(await screen.findByRole("button", { name: /^Adım \d+: analyze/ }));
    expect(screen.queryByRole("tab", { name: "Rapor ve payload" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("tab", { name: "Rapor" }));
    expect(await screen.findByText("Hazırlanan rapor (taslak)")).toBeInTheDocument();
    expect(screen.queryByText("LLM payload (modele gönderilen veri)")).not.toBeInTheDocument();
    expect(screen.getByText(/model çağrılmadı/)).toBeInTheDocument();
  });
});

describe("Agent Trace: analyze node'unda risk score hesabı", () => {
  const scores = {
    apps: {
      "checkin-service": { score: 42.8, band: "orta", coverage: 1, missing: [], components: { latency: 0.5, errors: 0.333, saturation: 0.6, lock: 0.5, resource: 0, _latency_ratio: 2.1 } },
      "baggage-service": { score: null, band: null, coverage: 0.45, missing: ["latency", "errors"], components: { latency: null, errors: null, saturation: 0, lock: 0, resource: 0 } },
    },
    overall: { score: 42.8, band: "orta", coverage: 0.72, scored_apps: 1, total_apps: 2 },
  };
  const risk_calc = {
    event_id: "rc1",
    apps: {
      "checkin-service": { latency_ratio: 2.1, latency_source: "span_p95", latency_delta_ms: 180, requests: 1200, error_rate: 0.02, pool_ratio: 0.9, db_conn_ratio: 0.4, pool_timeouts: 0, pool_pending_max: 0, lock_waiters_avg: 1.5, app_host_cpu: 60 },
      "baggage-service": { latency_ratio: null, latency_source: null, latency_delta_ms: null, requests: 0, error_rate: null, pool_ratio: 0.2, db_conn_ratio: 0.4, pool_timeouts: 0, pool_pending_max: 0, lock_waiters_avg: 0, app_host_cpu: 60 },
    },
    config: { weights: { latency: 0.3, errors: 0.25, saturation: 0.2, lock: 0.15, resource: 0.1 }, bands: { low: 25, medium: 50, high: 75 }, thresholds: { latency: [1.2, 3], errors: [0.005, 0.05], saturation: [0.75, 1], lock: [0, 3], resource: [70, 95] }, min_score_coverage: 0.6, latency_min_delta_ms: 20 },
  };

  it("genel skor, belirleyen uygulama ve adım adım hesap; skor üretilemeyen uygulamada nedeni", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    mockFetch([
      ["/api/auth/me", USER],
      ["/api/agent-traces/man-1/node-execs/t-ana", { ...ana, update: { ...ana.update, value: { scores } }, risk_calc }],
      ["/api/agent-traces/man-1/node-execs/t-col", col],
      ["/api/agent-traces/man-1", detail],
    ]);
    wrap("/agent-trace/man-1");
    await userEvent.click(await screen.findByRole("button", { name: /^Adım \d+: analyze/ }));
    await userEvent.click(await screen.findByRole("tab", { name: "Risk score" }));
    expect(await screen.findByText(/Genel skor uygulama skorlarının en yükseğidir/)).toBeInTheDocument();
    const t = within(screen.getByRole("table", { name: "checkin-service risk hesabı" }));
    const lat = t.getByText("Latency").closest("tr")!;
    expect(lat).toHaveTextContent("×2,1 baseline (fark 180 ms) · span_p95");
    expect(lat).toHaveTextContent("×1,2 → ×3");
    expect(lat).toHaveTextContent("0,5");
    expect(within(lat).getAllByRole("cell")[6]).toHaveTextContent("15");
    expect(t.getByText("Saturation").closest("tr")).toHaveTextContent("pool %90, DB connection %40 (büyük olan alınır)");
    expect(screen.getByText(/100 × 0,428 ÷ 1 =/)).toHaveTextContent("42,8");
    // skor üretilemeyen uygulama: ağırlığın %45'i ölçüldü, en az %60 gerekir
    await userEvent.click(screen.getByRole("tab", { name: /baggage/ }));
    expect(await screen.findByText("Skor üretilmedi.")).toBeInTheDocument();
    expect(screen.getByText(/en az %60 gerekir/)).toHaveTextContent("0,45 / 1 = %45");
    // risk score üretmeyen node'da sekme yok
    await userEvent.click(screen.getByRole("button", { name: /^Adım \d+: collect/ }));
    await screen.findByText("Before · State In");
    expect(screen.queryByRole("tab", { name: "Risk score" })).not.toBeInTheDocument();
  });
});
