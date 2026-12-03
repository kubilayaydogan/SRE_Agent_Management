import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import EvaluationPage, { type EvalRow, type EvalRun } from "@/pages/EvaluationPage";
import { tokenStore } from "@/services/api";

const row = (over: Partial<EvalRow>): EvalRow => ({
  case: "row_lock", passed: true, fails: [], duration_ms: 180, score: 65, band: "yüksek", primary: "row_lock", confidence: "high",
  sources: ["reservation-service"], affected: ["checkin-service"], impacted: ["checkin-service"], mechanisms: ["row_lock", "pool_saturation"], coverage: "17/18",
  expected: { has_primary: true, primary: "row_lock", primary_any: null, sources: ["reservation-service"], affected: ["checkin-service"], mechanisms: [], not_mechanisms: [], impacted: [], not_impacted: [], min_score: 50, max_score: null },
  ...over,
});
const runOf = (id: string, rows: EvalRow[]): EvalRun => ({ id, kind: "synthetic", started_at: "2026-12-03T15:00:00Z", duration_ms: 6000, started_by: "admin", total: rows.length, passed: rows.filter((r) => r.passed).length, rows });

afterEach(() => vi.unstubAllGlobals());

function setup(first: EvalRun | null, afterRun: EvalRun) {
  tokenStore.set("tok", new Date(Date.now() + 3_600_000).toISOString());
  let latest = first;
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input), "http://x");
    calls.push(`${init?.method ?? "GET"} ${u.pathname}`);
    let body: unknown;
    if (u.pathname.endsWith("/evaluations/run")) {
      latest = afterRun;
      body = afterRun;
    } else {
      const runs = latest ? [{ ...latest, rows: undefined, failed_cases: latest.rows.filter((r) => !r.passed).map((r) => r.case) }] : [];
      body = { available: true, runs, latest };
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/evaluation"]}>
        <EvaluationPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe("EvaluationPage", () => {
  it("ilk açılış boş; çalıştırınca karne ve senaryo satırları gelir", async () => {
    const normal = row({ case: "normal", primary: null, score: 0, band: "düşük", confidence: null, sources: [], mechanisms: [], expected: { ...row({}).expected, primary: null, sources: [], affected: [], min_score: null, max_score: 25 } });
    const calls = setup(null, runOf("eval-2", [row({}), normal]));
    expect(await screen.findByText("Henüz değerlendirme çalıştırılmadı")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Değerlendirmeyi çalıştır" }));
    expect(await screen.findByText("2 / 2")).toBeInTheDocument();
    expect(screen.getByText("%100 senaryo doğru")).toBeInTheDocument();
    expect(calls).toContain("POST /api/evaluations/run");
    const table = within(screen.getByRole("table", { name: "senaryo sonuçları" }));
    expect(table.getByText("sorun yok (problem bulunmamalı)")).toBeInTheDocument();
    expect(table.getByText("problem bulunmadı")).toBeInTheDocument();
    expect(table.getAllByText("✓ doğru")).toHaveLength(2);
    await userEvent.click(table.getByRole("button", { name: "row_lock" }));
    expect(await screen.findByText("Beklenen risk score")).toBeInTheDocument();
    expect(screen.getByText("en az 50")).toBeInTheDocument();
  });

  it("yanlış senaryo: sayaç, neden ve filtre", async () => {
    const bad = row({ case: "db_cpu", passed: false, primary: "app_vm_cpu", fails: ["primary app_vm_cpu != db_cpu"], expected: { ...row({}).expected, primary: "db_cpu" } });
    setup(runOf("eval-1", [row({}), bad]), runOf("eval-2", [row({})]));
    expect(await screen.findByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByText("%50 senaryo doğru")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Yanlış (1)" }));
    const table = within(screen.getByRole("table", { name: "senaryo sonuçları" }));
    expect(table.queryByRole("button", { name: "row_lock" })).not.toBeInTheDocument();
    await userEvent.click(table.getByRole("button", { name: "db_cpu" }));
    expect(await screen.findByText("primary app_vm_cpu != db_cpu")).toBeInTheDocument();
  });
});
