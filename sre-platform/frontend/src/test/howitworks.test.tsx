import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DemoTour, TOUR, useDemoTour } from "@/components/DemoTour";
import { RunFootprint } from "@/features/chat/RunFootprint";
import HowItWorksPage from "@/pages/HowItWorksPage";
import { AuthProvider } from "@/services/auth";
import { tokenStore } from "@/services/api";

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
const SRE = { id: "u1", username: "nobetci", display_name: "Nöbetçi", role: "sre", is_active: true, last_login_at: null, created_at: "2026-11-21T00:00:00Z" };
const FP = {
  run_id: "chat-1", run_kind: "chat_turn", status: "completed", duration_ms: 41200, inner_runs: [{ run_id: "chat-2026", run_kind: "analysis" }],
  model_calls: 2, tool_calls: 20, tool_errors: 0, middleware: { executions: 180, interventions: 1 },
  guardrails: { evaluations: 474, violations: 0, by_decision: { passed: 474 } }, llm: { records: 2, input_tokens: 20356, output_tokens: 2641 },
  memory: { retrievals: 2, returned: 12 }, context_windows: 2,
};

function wrap(ui: React.ReactNode, path = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  tokenStore.clear();
  localStorage.clear();
});

describe("Nasıl çalışır", () => {
  it("adıma tıklanınca o adımın ne yaptığı ve izlendiği ekran gösterilir", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    vi.stubGlobal("fetch", vi.fn(async () => json(SRE)));
    wrap(<HowItWorksPage />);
    const u = userEvent.setup();
    await u.click(screen.getByRole("tab", { name: /recall/ }));
    expect(screen.getByText(/Model çağrısı ve vektör araması yoktur/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Agent Memory › Retrieval" })).toHaveAttribute("href", "/agent-memory?tab=retrieval");
    await u.click(screen.getByRole("tab", { name: /analyze/ }));
    expect(screen.getByText(/Bu adımda model yoktur/)).toBeInTheDocument();
    expect(screen.getByText(/6 \/ 7 senaryoda doğru teşhis/)).toBeInTheDocument();
  });
});

describe("RunFootprint", () => {
  it("turun sayılarını gösterir ve her kutu ilgili ekrana run kimliğiyle gider", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(FP)));
    wrap(<RunFootprint runId="chat-1" toolsTo="/investigations/i1?tab=tools" />);
    expect(await screen.findByText("12 kayıt")).toBeInTheDocument();
    expect(screen.getByText("474 denetim · 0 ihlal").closest("a")).toHaveAttribute("href", "/guardrails?tab=logs&run_id=chat-1");
    expect(screen.getByText("180 adım · 1 müdahale").closest("a")).toHaveAttribute("href", "/agent-middleware?tab=timeline&run=chat-1");
    expect(screen.getByText("20").closest("a")).toHaveAttribute("href", "/investigations/i1?tab=tools");
  });

  it("kaydı olmayan run için hiçbir şey göstermez", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: "yok" }, 404)));
    const { container } = wrap(<RunFootprint runId="chat-x" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Sunum turu", () => {
  function Host() {
    const tour = useDemoTour();
    const loc = useLocation();
    return (
      <>
        <span data-testid="loc">{loc.pathname + loc.search}</span>
        <DemoTour tour={tour} />
      </>
    );
  }
  it("Sonraki adım ilgili ekrana götürür ve kaldığı yeri hatırlar", async () => {
    const view = wrap(<Routes><Route path="*" element={<Host />} /></Routes>);
    const u = userEvent.setup();
    expect(screen.getByText(`Sunum turu · 1 / ${TOUR.length}`)).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: /Sonraki/ }));
    await u.click(screen.getByRole("button", { name: /Sonraki/ }));
    expect(screen.getByTestId("loc")).toHaveTextContent(TOUR[2].to);
    view.unmount();
    wrap(<Routes><Route path="*" element={<Host />} /></Routes>);
    expect(screen.getByText(`Sunum turu · 3 / ${TOUR.length}`)).toBeInTheDocument();
  });
});
