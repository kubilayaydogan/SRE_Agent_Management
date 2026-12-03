import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { idKind } from "@/lib/ids";
import IdLookupPage, { type IdLookup } from "@/pages/IdLookupPage";
import { tokenStore } from "@/services/api";

afterEach(() => vi.unstubAllGlobals());

const CHAT = "chat-e5378384-92a3-48ac-a2c2-e488ae0fded0";
const REP = "chat-20261203-152400-8a73f1";
const found: IdLookup = {
  query: REP, kind: "analysis", label: "Analiz çalıştırması",
  conversations: [{ id: "3c3c34c8-0000-0000-0000-000000000000", display_id: "DNS-3C3C34C8", title: "Checkin yavaş", thread_id: "conv-20261203-abc" }],
  investigations: [{ id: "inv-1", display_id: "DNS-3C3C34C8", title: "Checkin latency", run_id: REP, status: "completed" }],
  runs: [
    { run_id: CHAT, kind: "chat_turn", label: "Sohbet turu", status: "completed", started_at: "2026-12-03T15:24:00Z", parent_run_id: null, matched: false },
    { run_id: REP, kind: "analysis", label: "Analiz çalıştırması", status: "completed", started_at: "2026-12-03T15:24:01Z", parent_run_id: CHAT, matched: true },
  ],
  run_ids: [REP, CHAT],
};

function mount(path: string, body: (q: string) => IdLookup) {
  tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const u = new URL(String(input), "http://x");
    asked.push(u.searchParams.get("q") ?? "");
    return new Response(JSON.stringify(body(u.searchParams.get("q") ?? "")), { status: 200, headers: { "content-type": "application/json" } });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <IdLookupPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return asked;
}

describe("kimlik türü biçimden okunur", () => {
  it("chat- öneki iki ayrı şeyi ayırt eder", () => {
    expect(idKind(CHAT)).toBe("chat_turn");
    expect(idKind(REP)).toBe("analysis");
    expect(idKind("rep-20261203-152400-8a73f1")).toBe("analysis");
    expect(idKind("DNS-3C3C34C8")).toBe("conversation");
    expect(idKind("conv-20261203-ab12cd34ef56")).toBe("conversation");
    expect(idKind("MNL-1A2B3C4D")).toBe("investigation");
    expect(idKind("inv:665e04e6-b1d9-4f3c-9ef8-586cbe204b60")).toBe("investigation");
    expect(idKind("bir-sey")).toBe("unknown");
    expect(idKind(null)).toBe("unknown");
  });
});

describe("Kimlik arama", () => {
  it("kimliğin türünü, bağlı danışma / inceleme / çalıştırmaları ve ekran bağlantılarını gösterir", async () => {
    mount(`/find?q=${REP}`, () => found);
    expect(await screen.findByText(/Bu bir/)).toHaveTextContent("Bu bir Analiz kimliği");
    const t = within(screen.getByRole("table", { name: "bağlı çalıştırmalar" }));
    const rows = t.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Sohbet turu");
    expect(rows[0]).toHaveTextContent(CHAT);
    expect(rows[1]).toHaveTextContent("Analiz");
    expect(rows[1]).toHaveTextContent("aradığın");
    expect(screen.getByRole("link", { name: "Checkin yavaş" })).toHaveAttribute("href", "/investigate/3c3c34c8-0000-0000-0000-000000000000");
    expect(screen.getByRole("link", { name: "Checkin latency" })).toHaveAttribute("href", "/investigations/inv-1");
    expect(screen.getByRole("link", { name: /MCP Çağrıları/ })).toHaveAttribute("href", `/mcp-calls?run_id=${REP}`);
    expect(screen.getByRole("link", { name: /Guardrails/ })).toHaveAttribute("href", `/guardrails?tab=logs&run_id=${REP}`);
  });

  it("bulunamayan kimlikte nedenleri söyler; yeni arama formdan yapılır", async () => {
    const asked = mount("/find?q=rep-yok", (q) => (q === REP ? found : { ...found, query: q, kind: "unknown", label: "", conversations: [], investigations: [], runs: [], run_ids: [] }));
    expect(await screen.findByText(/ile eşleşen bir kayıt bulunamadı/)).toBeInTheDocument();
    const box = screen.getByLabelText("kimlik");
    await userEvent.clear(box);
    await userEvent.type(box, REP);
    await userEvent.click(screen.getByRole("button", { name: "Ara" }));
    expect(await screen.findByRole("table", { name: "bağlı çalıştırmalar" })).toBeInTheDocument();
    expect(asked).toEqual(["rep-yok", REP]);
  });

  it("kimlik yokken yalnız sözlüğü gösterir, sunucuya sormaz", () => {
    const asked = mount("/find", () => found);
    expect(screen.getByRole("table", { name: "kimlik sözlüğü" })).toBeInTheDocument();
    expect(asked).toEqual([]);
  });
});
