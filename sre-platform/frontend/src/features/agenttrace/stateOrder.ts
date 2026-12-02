/* Agent Trace'te state JSON'unun alan sırası.
   Kayıtlar PostgreSQL'de JSONB olarak durur; JSONB anahtar sırasını korumaz (uzunluğa, sonra alfabeye göre dizer).
   Bu yüzden sıra gösterim sırasında yeniden kurulur: alanlar node'un onları ürettiği sırayla, akış sırasında yazılır.
   Sıra kodla elle eşlenmiştir (analiz: sre-agent/src/airlab_agent/graph.py, danışma: backend/sre_platform/agent/chat.py);
   node'un işlem sırası değişirse buradaki liste de güncellenmelidir. Listede olmayan alanlar sonda, geldikleri sırayla kalır. */

/** Node'un döndürdüğü alanlar, node içindeki üretim sırasıyla. */
const NODE_KEYS: Record<string, string[]> = {
  // analiz graph'i
  plan: ["windows", "iterations", "status", "extra", "errors", "step_summary"],
  collect: ["results", "evidence", "errors", "mcp_failure", "budget", "step_summary"],
  analyze: ["features_summary", "quality", "scores", "attribution", "alternatives", "status", "extra_decision", "step_summary"],
  extra_evidence: ["extra", "evidence", "errors", "mcp_failure", "iterations", "budget", "extra_decision", "step_summary"],
  explain: ["explanation", "explanation_source", "errors", "step_summary"],
  finalize: ["budget", "report", "report_paths", "step_summary"],
  // danışma graph'i
  route: ["route", "focus", "investigation", "memory"],
  investigate: ["investigation", "last_investigation_id", "focus"],
  recall: ["memory"],
  respond: ["answer", "answer_source", "suggestions", "messages", "digests"],
};

/** State'in tamamı: girdiler, sonra node'ların akış sırasıyla ürettikleri. */
const FLOW: string[] = [
  // danışma: soru → route → investigate → recall → respond
  "question", "messages", "digests", "route", "focus", "investigation", "last_investigation_id", "memory", "answer", "answer_source", "suggestions",
  // analiz girdileri
  "run_id", "mode", "window_source", "generated_at", "start", "end", "baseline_start", "baseline_end", "use_llm", "fixture", "notes", "started_monotonic",
  // plan → collect → analyze → extra_evidence → explain → finalize
  "windows", "iterations",
  "results", "evidence", "mcp_failure",
  "features_summary", "quality", "scores", "attribution", "alternatives", "status", "extra_decision",
  "extra",
  "explanation", "explanation_source",
  "budget", "report", "report_paths",
  "errors", "step_summary",
];

/** Node'un adım özeti (step_summary), node içindeki hesap sırasıyla. */
const STEP_SUMMARY: Record<string, string[]> = {
  plan: ["analysis_window", "baseline_window", "window_source", "baseline_source"],
  collect: ["signals_requested", "signals", "outcomes", "mcp_failure", "queries_used"],
  analyze: ["data_quality", "risk", "components", "evidence_ids", "mechanisms", "status", "failed_signals"],
  extra_evidence: ["iteration", "decision", "reason", "keys", "outcomes", "evidence_ids", "next", "next_reason"],
  explain: ["llm_called", "model", "outcome", "source", "duration_ms", "input_tokens", "output_tokens", "structured_output"],
  finalize: ["report_id", "status", "partial_reasons", "explanation_source", "elapsed_s", "queries_used", "llm_calls"],
};

/** İç nesneler: üst alanın adına göre. "x.*": x sözlüğünün her değeri; dizilerde öğeler üst alanın sırasını kullanır. */
const NESTED: Record<string, string[]> = {
  windows: ["name", "start", "end"],
  "results.*": ["key", "dql", "status", "records", "query_id", "error", "elapsed_ms", "evidence_id", "notifications"],
  evidence: ["id", "signal", "status", "records", "dynatrace_query_id", "dql", "error"],
  features_summary: ["baseline", "window"],
  attribution: ["mechanisms", "impacted", "unexplained_impacted"],
  extra_decision: ["decision", "reason", "next", "iteration"],
  "extra.*": ["evidence_id", "status", "records"],
  route: ["intent", "minutes", "start_utc", "end_utc", "focus_apps"],
  report: [
    "id", "kind", "generated_at", "status", "question", "windows", "notes", "risk", "data_coverage", "causality", "impacted", "mechanisms", "alternatives",
    "unexplained_impacted", "data_gaps", "true_zero_signals", "human_review", "evidence", "extra_evidence", "explanation", "explanation_source", "errors", "budget",
    "features_summary", "fixture",
  ],
};

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function sortKeys(o: Record<string, unknown>, order: string[] | undefined): [string, unknown][] {
  const entries = Object.entries(o);
  if (!order) return entries;
  const rank = new Map(order.map((k, i) => [k, i]));
  // Array.prototype.sort kararlıdır: listede olmayan alanlar kendi aralarındaki sırayı korur
  return entries.sort(([a], [b]) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length));
}

function nested(v: unknown, name: string, node: string | undefined): unknown {
  if (Array.isArray(v)) return v.map((x) => nested(x, name, node));
  if (!isObj(v)) return v;
  const order = name === "step_summary" ? (node ? STEP_SUMMARY[node] : undefined) : NESTED[name];
  return Object.fromEntries(sortKeys(v, order).map(([k, x]) => [k, nested(x, `${name}.*` in NESTED ? `${name}.*` : k, node)]));
}

/** State'i (ya da node update'ini) akış sırasına dizer. node: step_summary'nin sırası için; lead: node'un döndürdüğü
 *  alanlar üretim sırasıyla başa gelir (Node Update görünümü). */
export function orderState(value: unknown, node?: string | null, lead = false): unknown {
  if (!isObj(value)) return value;
  const n = node ?? undefined;
  const own = (lead && n && NODE_KEYS[n]) || [];
  const order = [...own, ...FLOW.filter((k) => !own.includes(k))];
  return Object.fromEntries(sortKeys(value, order).map(([k, x]) => [k, nested(x, k, n)]));
}
