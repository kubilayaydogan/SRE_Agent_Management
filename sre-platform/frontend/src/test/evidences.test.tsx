import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import EvidencesPage, { type EvidenceHit } from "@/pages/EvidencesPage";
import { tokenStore } from "@/services/api";

const hit = (over: Partial<EvidenceHit>): EvidenceHit => ({
  id: "e1", evidence_key: "ev-d9b741f6b5", evidence_type: "METRIC", source: "dynatrace-mcp:execute-dql", signal: "pg_locks", data_status: "OK",
  application_id: "reservation-service", entity_id: null, trace_id: null, span_id: null, metric_name: null, query_reference: "fetch logs | limit 5",
  dynatrace_query_id: "q-1", timestamp: null, content: "Lock bekleme zinciri görüldü", metadata: { rows: 12 }, created_at: "2026-12-03T11:20:00Z",
  investigation: { id: "i1", title: "Reservation neden yavaşladı?", run_id: "chat-1", trigger: "chat", status: "COMPLETED", window_start: "2026-12-03T11:08:00Z", window_end: "2026-12-03T11:18:00Z" },
  tool: { step: "collect", tool_name: "execute-dql", result_status: "OK", record_count: 12, duration_ms: 840, started_at: null },
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

function setup(byQuery: Record<string, EvidenceHit[]>, path = "/evidence") {
  tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const u = new URL(String(input), "http://x");
    calls.push(u.pathname + u.search);
    const items = u.pathname.endsWith("/evidence") ? (byQuery[u.searchParams.get("q") ?? ""] ?? []) : [];
    return new Response(JSON.stringify(u.pathname.endsWith("/evidence") ? { items, total: items.length, page: 1, pages: 1 } : []), { status: 200, headers: { "content-type": "application/json" } });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <EvidencesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe("EvidencesPage", () => {
  it("kimlikle arama: tek sonuçta ayrıntı doğrudan açılır", async () => {
    const calls = setup({ "": [hit({}), hit({ id: "e2", evidence_key: "ev-aaaa000001", signal: "http" })], "ev-d9b741f6b5": [hit({})] });
    expect(await screen.findByText("ev-aaaa000001")).toBeInTheDocument();
    expect(screen.queryByLabelText("evidence ayrıntısı")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("ara"), "ev-d9b741f6b5");
    const d = await screen.findByLabelText("evidence ayrıntısı");
    expect(calls.some((c) => c.includes("q=ev-d9b741f6b5"))).toBe(true);
    expect(within(d).getByText("Lock bekleme zinciri görüldü")).toBeInTheDocument();
    expect(within(d).getByRole("link", { name: "Reservation neden yavaşladı?" })).toHaveAttribute("href", "/investigations/i1");
    expect(within(d).getByText("fetch logs | limit 5")).toBeInTheDocument();
    expect(within(d).getByText(/execute-dql · collect adımı · 12 kayıt/)).toBeInTheDocument();
    expect(within(d).getByText("veri var (OK)")).toBeInTheDocument();
  });

  it("birden çok sonuçta satıra tıklayınca ayrıntı açılır; sonuç yoksa açıklama", async () => {
    setup({ "": [hit({}), hit({ id: "e2", evidence_key: "ev-aaaa000001", content: "HTTP p95 yükseldi" })] });
    await userEvent.click(await screen.findByText("ev-aaaa000001"));
    expect(within(await screen.findByLabelText("evidence ayrıntısı")).getByText("HTTP p95 yükseldi")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("ara"), "ev-yok");
    expect(await screen.findByText("Eşleşen evidence yok")).toBeInTheDocument();
  });
});
