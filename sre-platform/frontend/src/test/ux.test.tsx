import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { CopyId } from "@/components/ui/primitives";
import { PolicyModeNotice } from "@/features/guardrails/PolicyModeNotice";
import { AnswerStatus } from "@/pages/InvestigatePage";
import { tokenStore } from "@/services/api";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function Boom({ msg }: { msg: string }): ReactNode {
  throw new Error(msg);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  tokenStore.clear();
});

describe("ErrorBoundary", () => {
  it("sayfa hatasında ham hata yerine açıklama ve Retry düğmesi gösterir; adres değişince kapanır", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rerender } = render(
      <ErrorBoundary resetKey="/a">
        <Boom msg="Minified React error #31" />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Bu sayfa gösterilemedi")).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Yeniden dene" })).toBeInTheDocument();
    // teknik ayrıntı kapalı bir bölümde
    expect(within(alert).getByText("Minified React error #31").closest("details")).not.toHaveAttribute("open");
    rerender(
      <ErrorBoundary resetKey="/b">
        <p>başka sayfa</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText("başka sayfa")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("eski paket bulunamazsa yeni sürüm olduğunu söyler ve yeniden yüklemeyi önerir", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Boom msg="Failed to fetch dynamically imported module: /assets/AgentTracePage-x.js" />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Yeni bir sürüm yayınlandı")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Yeniden dene" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sayfayı yeniden yükle" })).toBeInTheDocument();
  });
});

describe("AnswerStatus", () => {
  it("genel soru: engelleme olmadığını söyler ve analiz sorusunu tek tıkla gönderir", async () => {
    const onPick = vi.fn();
    wrap(<AnswerStatus md={{ intent: "smalltalk", route: { focus_apps: ["checkin-service"] } }} onPick={onPick} busy={false} canOpen />);
    expect(screen.getByText(/Genel soru olarak değerlendirildi; analiz yapılmadı/)).toBeInTheDocument();
    expect(screen.getByText(/Bu bir engelleme değildir/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "checkin-service için son 15 dakikayı analiz et" }));
    expect(onPick).toHaveBeenCalledWith("checkin-service için son 15 dakikayı analiz et");
  });

  it("güvenlik engeli: ayrı tonda gösterilir ve Guardrails kaydına bağlanır", () => {
    wrap(<AnswerStatus md={{ intent: "guardrail_blocked", answer_source: "guardrail", run_id: "chat-1" }} onPick={() => undefined} busy={false} canOpen />);
    expect(screen.getByRole("alert")).toHaveTextContent("Güvenlik policy'si bu isteği engelledi");
    expect(screen.getByRole("link", { name: /Guardrails kaydını aç/ })).toHaveAttribute("href", "/guardrails?tab=logs&run_id=chat-1");
  });

  it("analiz yanıtında durum satırı yoktur", () => {
    const { container } = wrap(<AnswerStatus md={{ intent: "analyze", answer_source: "llm" }} onPick={() => undefined} busy={false} canOpen />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("PolicyModeNotice", () => {
  const P = (key: string, name: string, mode: string, mandatory = false) => ({ key, name, mode, mandatory, status: "active" });

  it("kapalı ve monitor modundaki policy'leri adıyla yazar; mandatory olanları saymaz", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            items: [P("a", "Direct prompt injection", "disabled"), P("b", "Query time range limit", "monitor"), P("c", "Kill switch", "disabled", true), P("d", "Tool allowlist", "enforce")],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    wrap(<PolicyModeNotice linkToPolicies />);
    const n = await screen.findByRole("status");
    expect(n).toHaveTextContent("1 güvenlik policy'si kapalı: Direct prompt injection");
    expect(n).toHaveTextContent("1 policy yalnız izliyor (monitor): Query time range limit");
    expect(n).not.toHaveTextContent("Kill switch");
    expect(within(n).getByRole("link", { name: "Guardrails › Policy'ler" })).toHaveAttribute("href", "/guardrails?tab=policies");
  });

  it("hepsi enforce ise hiçbir şey göstermez", async () => {
    tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
    const f = vi.fn(async () => new Response(JSON.stringify({ items: [P("d", "Tool allowlist", "enforce")] }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    const { container } = wrap(<PolicyModeNotice />);
    await vi.waitFor(() => expect(f).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("CopyId", () => {
  it("kimliği panoya kopyalar ve onay gösterir; değer yoksa düğme çıkmaz", async () => {
    const u = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const { rerender } = render(<CopyId value="chat-332e7203" />);
    await u.click(screen.getByRole("button", { name: "Kopyala" }));
    expect(writeText).toHaveBeenCalledWith("chat-332e7203");
    expect(await screen.findByRole("button", { name: "Kopyalandı" })).toBeInTheDocument();
    rerender(<CopyId value={null} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
