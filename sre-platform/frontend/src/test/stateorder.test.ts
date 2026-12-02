import { describe, expect, it } from "vitest";
import { orderState } from "@/features/agenttrace/stateOrder";

const keys = (v: unknown) => Object.keys(v as object);

describe("orderState", () => {
  // JSONB'den gelen sıra: uzunluk, sonra alfabe
  const update = { scores: {}, status: "complete", quality: {}, attribution: {}, alternatives: [], step_summary: { risk: {}, status: "complete", components: {}, mechanisms: [], data_quality: {}, evidence_ids: [], failed_signals: [] }, extra_decision: {}, features_summary: { window: {}, baseline: {} } };

  it("Node Update: analyze node'unun alanları üretim sırasıyla (önce feature, sonra quality, score, mechanism)", () => {
    const o = orderState(update, "analyze", true) as Record<string, unknown>;
    expect(keys(o)).toEqual(["features_summary", "quality", "scores", "attribution", "alternatives", "status", "extra_decision", "step_summary"]);
    expect(keys(o.features_summary)).toEqual(["baseline", "window"]);
    expect(keys(o.step_summary)).toEqual(["data_quality", "risk", "components", "evidence_ids", "mechanisms", "status", "failed_signals"]);
  });

  it("State'in tamamı: girdiler, sonra node'ların akış sırası; bilinmeyen alan sonda kalır, değerler değişmez", () => {
    const state = { end: "e", zzz: 1, start: "s", errors: [], report: {}, run_id: "r", results: { edges: { dql: "q", key: "edges", status: "OK" } }, windows: [{ end: "e", name: "window", start: "s" }], ...update };
    const o = orderState(state, "analyze") as Record<string, unknown>;
    expect(keys(o)).toEqual(["run_id", "start", "end", "windows", "results", "features_summary", "quality", "scores", "attribution", "alternatives", "status", "extra_decision", "report", "errors", "step_summary", "zzz"]);
    expect(keys((o.windows as object[])[0])).toEqual(["name", "start", "end"]);
    expect(keys((o.results as Record<string, object>).edges)).toEqual(["key", "dql", "status"]);
    expect(o).toEqual(state);
  });

  it("danışma: route → investigate → respond sırası; nesne olmayan değer olduğu gibi döner", () => {
    const o = orderState({ focus: {}, route: { intent: "analyze", focus_apps: [] }, answer: "a", memory: null, question: "q", investigation: null });
    expect(keys(o)).toEqual(["question", "route", "focus", "investigation", "memory", "answer"]);
    expect(orderState(null)).toBeNull();
    expect(orderState([1, 2])).toEqual([1, 2]);
  });
});
