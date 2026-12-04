import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import KnowledgePage from "@/pages/KnowledgePage";
import { tokenStore } from "@/services/api";
import { AuthProvider } from "@/services/auth";

const SRE = { id: "u1", username: "nobetci", display_name: "Nöbetçi", role: "sre", is_active: true, last_login_at: null, created_at: "2026-11-21T00:00:00Z" };
const ADMIN = { ...SRE, id: "u0", username: "admin", role: "admin" };
const RB = {
  id: "rb-1", title: "Uzun transaction'ı sonlandır", application_id: "reservation-service", mechanism: "row_lock", description: null,
  procedure: "1. Blocker session'ı bul\n2. Sonlandır", risk_level: "medium", requires_approval: true, tags: [], origin: "manual",
  created_at: "2026-12-04T08:00:00Z", updated_at: "2026-12-04T08:00:00Z",
};

function mount(user: typeof SRE) {
  tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  let created = false;
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET") === "POST") {
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      created = true;
      return json(RB, 201);
    }
    if (url.includes("/api/auth/me")) return json(user);
    if (url.includes("/api/applications")) return json([{ id: "reservation-service", name: "reservation-service" }]);
    if (url.includes("/api/runbooks/")) return json(RB);
    if (url.includes("/api/runbooks")) return json({ items: created ? [RB] : [], total: created ? 1 : 0, page: 1, size: 20 });
    if (url.includes("/api/known-issues")) return json({ items: [], total: 0, page: 1, size: 20 });
    return json({ error: "not_found", message: url, correlation_id: "c" }, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/knowledge?tab=runbooks"]}>
          <Routes>
            <Route path="/knowledge" element={<KnowledgePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return posts;
}

afterEach(() => {
  vi.unstubAllGlobals();
  tokenStore.clear();
});

describe("Bilgi bankası › Runbook ekleme", () => {
  it("admin runbook ekler: zorunlu alanlar dolmadan kaydedilmez, kayıt API'ye gider ve yeni runbook seçilir", async () => {
    const posts = mount(ADMIN);
    await userEvent.click(await screen.findByRole("button", { name: "Runbook" }));
    const save = screen.getByRole("button", { name: "Kaydet" });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Başlık"), "Uzun transaction'ı sonlandır");
    expect(save).toBeDisabled();                               // prosedür henüz yok
    await userEvent.type(screen.getByLabelText("Prosedür"), "1. Blocker session'ı bul");
    await userEvent.selectOptions(screen.getByLabelText("Risk"), "medium");
    await userEvent.click(screen.getByLabelText("Uygulamadan önce onay gerekir"));
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toContain("/api/runbooks");
    expect(posts[0].body).toMatchObject({
      title: "Uzun transaction'ı sonlandır", procedure: "1. Blocker session'ı bul", risk_level: "medium", requires_approval: true,
      application_id: null, mechanism: null, description: null,
    });
    expect(await screen.findByRole("heading", { name: RB.title })).toBeInTheDocument();   // liste yenilendi, detay açıldı
    expect(screen.queryByRole("button", { name: "Kaydet" })).not.toBeInTheDocument();
  });

  it("SRE rolünde Runbook düğmesi görünmez (sunucu yalnız admin'e izin verir)", async () => {
    mount(SRE);
    expect(await screen.findByText("Kayıt yok")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Runbook" })).not.toBeInTheDocument();
  });
});
