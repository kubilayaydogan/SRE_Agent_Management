import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CallSummary, SchemaTable, callFacts } from "@/features/agenttrace/CallSummary";
import type { CwCallDetail } from "@/features/contextwindows/api";
import type { TraceEventFull } from "@/types/api";

const ev = (event_type: string, payload: Record<string, unknown>, extra: Partial<TraceEventFull> = {}): TraceEventFull =>
  ({ event_id: event_type, sequence: 1, ts: "2026-12-02T10:00:00Z", event_type, node: "respond", node_exec_id: "x", step: 3, attempt: 1, call_id: "c1", related_call_id: null, status: "ok", duration_ms: null, truncated: false, size_bytes: 10, payload, ...extra }) as TraceEventFull;

const REQ = ev("llm_request", {
  task: "respond", model: "claude-sonnet-5-5", provider: "anthropic",
  params: { max_tokens: 16000, max_retries: 2, temperature: null, default_request_timeout: 150, output_config: { effort: "high" }, model_kwargs: { fallbacks: "default" } },
  messages: [{ role: "system", content: "s".repeat(300) }, { role: "human", content: [{ type: "text", text: "k".repeat(100) }] }],
});
const PREQ = ev("llm_provider_request", { streaming: true, payload: { model: "claude-sonnet-5-5", max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", output_config: { effort: "high" } } });
const RESP = ev(
  "llm_response",
  {
    task: "respond", streamed: true, finish_reason: "end_turn", chunks_dropped: 20,
    usage: { input_tokens: 28190, output_tokens: 4000, input_token_details: { cache_read: 0, cache_creation: 0 }, output_token_details: { reasoning: 1000 } },
    stream_envelope: { message_start: { id: "msg_s1", model: "claude-opus-5-5", usage: { service_tier: "standard", inference_geo: "global" } } },
    stream_timing: { first_chunk_ms: 600, first_token_ms: 5000, last_chunk_ms: 24900, chunks: 420 },
  },
  { duration_ms: 25000 },
);
const ERR = ev("llm_response", { error: { error_type: "AnthropicInvalidRequestError", message: "Error code: 400 - {'request_id': 'req_011ChSvM1o1X'}" } }, { status: "error", duration_ms: 399 });

describe("callFacts", () => {
  it("streaming çağrıda süre, ilk token, token dağılımı, hız ve fallback'i kayıttan türetir", () => {
    const f = callFacts([REQ, PREQ, RESP]);
    expect(f).toMatchObject({
      task: "respond", node: "respond", model: "claude-sonnet-5-5", servedModel: "claude-opus-5-5", fallback: true, messageId: "msg_s1", status: "ok", streamed: true,
      durationMs: 25000, firstTokenMs: 5000, generationMs: 20000, inputTokens: 28190, outputTokens: 4000, thinkingTokens: 1000, tokensPerSec: 200,
      maxTokens: 16000, maxTokensUse: 0.25, finishReason: "end_turn", effort: "high", temperature: null, timeoutS: 150, maxRetries: 2, fallbacks: "default",
      betas: ["server-side-fallback-2026-07-01"], serviceTier: "standard", inferenceGeo: "global", chunks: 420, schemaName: null, error: null,
    });
    expect(f.roles).toEqual([{ role: "system", count: 1, chars: 300 }, { role: "human", count: 1, chars: 100 }]);
  });

  it("hatalı çağrıda HTTP kodunu ve request id'yi mesajdan ayıklar; yanıt yokken 'running' der, sayı uydurmaz", () => {
    const f = callFacts([REQ, ERR]);
    expect(f.status).toBe("error");
    expect(f.error).toEqual({ type: "AnthropicInvalidRequestError", message: expect.stringContaining("Error code: 400"), code: 400, requestId: "req_011ChSvM1o1X" });
    expect(f.outputTokens).toBeNull();
    expect(f.tokensPerSec).toBeNull();
    expect(callFacts([REQ]).status).toBe("running");
    expect(callFacts([REQ]).durationMs).toBeNull();
  });
});

describe("CallSummary", () => {
  it("ölçümleri, fallback uyarısını, parametreleri ve HTTP denemelerini gösterir", () => {
    const att = { call_id: "a0", attempt_no: 0, status: "retried", error_code: "overloaded", duration_ms: 800, input_tokens: null, output_tokens: null };
    const cw = {
      call_id: "a1", attempt_no: 1, status: "ok", error_code: null, duration_ms: 24000, input_tokens: 28190, output_tokens: 4000, model: "claude-sonnet-5-5", served_model: "claude-opus-5-5",
      streaming: true, capacity: 200000, actual_fill: 0.141, planned_fill: 0.15, http_status: 200, request_id: "req_ok1", reserved_output: 16000,
      components: [{ key: "system", label: "System prompt", tokens: 3000, method: "tahmin", refs: [] }, { key: "analysis", label: "Analiz verisi", tokens: 25000, method: "tahmin", refs: [] }],
      attempts: [att, { ...att, call_id: "a1", attempt_no: 1, status: "ok", error_code: null, duration_ms: 24000, input_tokens: 28190, output_tokens: 4000 }],
      links: { agent_trace: null, agent_trace_level: null, middleware_timeline: "/agent-middleware?tab=timeline&run=r1", llm_monitoring: "/llm" }, match: "call_id",
    } as unknown as CwCallDetail;
    render(
      <MemoryRouter>
        <CallSummary events={[REQ, PREQ, RESP]} cw={cw} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("group", { name: "Süre" })).toHaveTextContent("25");
    expect(screen.getByRole("group", { name: "İlk token" })).toHaveTextContent("%20'i beklemede");
    expect(screen.getByRole("group", { name: "Çıktı token" })).toHaveTextContent("düşünme 1.000 · yanıt 3.000");
    expect(screen.getByRole("group", { name: "Çıktı hızı" })).toHaveTextContent("200");
    expect(screen.getByRole("group", { name: "Context doluluğu" })).toHaveTextContent("%14");
    expect(screen.getByText(/başka bir modelle yanıtladı/)).toBeInTheDocument();
    const call = screen.getByRole("region", { name: "Çağrı" });
    expect(call).toHaveTextContent("msg_s1");
    expect(call).toHaveTextContent("req_ok1");
    expect(call).toHaveTextContent("end_turn — model yanıtı kendisi bitirdi");
    expect(screen.getByRole("region", { name: "Parametreler" })).toHaveTextContent("çıktı sınırın %25'ini kullandı");
    expect(within(screen.getByRole("region", { name: "istek bileşimi" })).getByText("Analiz verisi")).toBeInTheDocument();
    const attempts = within(screen.getByRole("region", { name: "HTTP denemeleri" })).getAllByRole("row").slice(1);
    expect(attempts.map((r) => r.textContent)).toEqual([expect.stringContaining("#1retry edildioverloaded"), expect.stringContaining("#2başarılı")]);
    expect(screen.getByRole("link", { name: "Context Windows kaydı" })).toHaveAttribute("href", "/context-windows?call=a1");
  });

  it("Context Windows kaydı yokken istek bileşimini karakterle gösterir; hata kutusunu yazar", () => {
    render(
      <MemoryRouter>
        <CallSummary events={[REQ, ERR]} cw={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("AnthropicInvalidRequestError · HTTP 400");
    expect(screen.getByRole("group", { name: "Context doluluğu" })).toHaveTextContent("Context Windows kaydı yok");
    expect(within(screen.getByRole("region", { name: "istek bileşimi" })).getByText("%75")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "HTTP denemeleri" })).toBeNull();
  });
});

describe("SchemaTable", () => {
  it("alan adı, tip, zorunluluk ve enum değerlerini listeler", () => {
    render(<SchemaTable schema={{ title: "ChatRoute", required: ["intent"], properties: { intent: { enum: ["analyze", "history"], description: "niyet" }, minutes: { anyOf: [{ type: "integer" }, { type: "null" }] }, focus_apps: { type: "array", items: { type: "string" } } } }} />);
    const rows = within(screen.getByRole("table", { name: "şema alanları" })).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows).toEqual(["intentenum (2)evetniyetanalyze · history", "minutesinteger | nullhayır—", "focus_appsstring[]hayır—"]);
  });
});
