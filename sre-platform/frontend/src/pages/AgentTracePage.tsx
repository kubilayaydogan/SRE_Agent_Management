/* Agent Trace: bir agent run'ının LangGraph node / state / stream, LLM ve Pydantic olayları.
   Liste → /agent-trace ; detay → /agent-trace/:key (?ev=<event_id>&v=events&f=<kategori>). Payload'lar sunucuda maskelenmiştir.
   Tek akış: danışma turunun başlattığı analiz ayrı bir run olarak değil, `investigate` adımının içinde gösterilir. */
import { ConceptHelp } from "@/components/ConceptHelp";
import { ArrowRight, CornerDownRight, ExternalLink, Radio, X } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { JsonView, pathPrefixes } from "@/components/JsonView";
import { CallSummary, SchemaTable } from "@/features/agenttrace/CallSummary";
import { NodeGuardrails } from "@/features/agenttrace/NodeGuardrails";
import { RiskCalc } from "@/features/agenttrace/RiskCalc";
import { IdKindBadge, IdTag } from "@/components/IdTag";
import { RUN_SEARCH_TITLE } from "@/lib/ids";
import { StateTransfer } from "@/features/agenttrace/StateTransfer";
import { describeStateKey, stateValueHint } from "@/features/agenttrace/stateGlossary";
import { orderState } from "@/features/agenttrace/stateOrder";
import { FilterBar, TableWrap, useUrlFilters } from "@/components/table";
import { Tabs, TabPanel } from "@/components/ui/overlay";
import { Badge, buttonVariants, Card, CopyId, Input, Mono, Segmented, Select, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Notice, Page, PageHeader, Pagination, TableSkeleton } from "@/components/ui/states";
import { useAgentTrace, useAgentTraces, useNodeExec, useTraceCall, useTraceEvent } from "@/hooks/queries";
import { NODE_TR, useAgents } from "@/features/agentbuilder/api";
import { NODE_GUIDE } from "@/features/agentbuilder/guide";
import { streamRun } from "@/services/sse";
import { cn, danismaId, fmtDuration, fmtTime } from "@/lib/utils";
import type { NodeExec, Snapshot, TraceCapture, TraceChildRun, TraceDetail, TraceEventFull, TraceEventMeta, TraceEventType, TraceRelated, TraceSessionRun } from "@/types/api";

// ---------------------------------------------------------------- sözlük
export const EVENT_TR: Record<TraceEventType, string> = {
  run_start: "Run başladı",
  run_end: "Run bitti",
  node_start: "Node başladı · State In",
  node_end: "Node Update",
  state_out: "State Out",
  transition: "Geçiş",
  routing: "Routing kararı",
  stream: "Stream olayı",
  llm_request: "LLM Request",
  llm_provider_request: "Provider Request",
  llm_response: "LLM Response",
  parser_input: "Parser Input",
  parser_output: "Validated Output",
  validation_error: "Validation Error",
  fallback: "Fallback",
  fn_call: "Fonksiyon çağrısı",
  explain_report: "Rapor taslağı ve LLM payload",
  risk_calc: "Risk score girdileri",
};
type Cat = "all" | "node" | "fn" | "llm" | "pydantic" | "errors";
const CATS: Record<Exclude<Cat, "all" | "errors">, TraceEventType[]> = {
  node: ["node_start", "node_end", "state_out", "transition", "routing", "run_start", "run_end", "fallback", "explain_report", "risk_calc"],
  fn: ["fn_call"],
  llm: ["llm_request", "llm_provider_request", "llm_response"],
  pydantic: ["parser_input", "parser_output", "validation_error"],
};
const isError = (e: TraceEventMeta) => e.status === "error" || e.event_type === "validation_error" || !!e.summary?.capture_failed;
const inCat = (e: TraceEventMeta, c: Cat) => (c === "all" ? true : c === "errors" ? isError(e) : CATS[c].includes(e.event_type));

export const CAPTURE_TR: Record<TraceCapture, string> = {
  complete: "Tam kayıt",
  truncated: "Kırpılmış payload var",
  partial: "Kısmi kayıt",
  failed: "Kayıt başarısız",
  none: "Kaydedilmemiş",
};
const STATUS_TR: Record<string, string> = {
  running: "çalışıyor",
  completed: "tamamlandı",
  failed: "başarısız",
  interrupted: "yarıda kaldı",
  partial: "kısmi",
  cancelled: "iptal edildi",
  queued: "kuyrukta",
};
const KIND_TR = { analysis: "Analiz", chat_turn: "Soru", custom_agent: "Özel agent" } as const;
const TRIGGER_TR: Record<string, string> = { chat: "Danışma", manual: "Manuel inceleme", scheduled: "Periyodik inceleme", watch: "Sağlık kontrolü", incident: "Incident", test: "Test" };
const triggerLabel = (t: string | null | undefined) => (t ? (TRIGGER_TR[t.toLowerCase()] ?? t) : "—");
const NOT_RECORDED = "Bu run için trace verisi kaydedilmemiş";
const UNOBSERVED = "Gözlemlenemedi";

/** Gömülü graph'ların node'ları ne yapar (adım listesinde düz dille gösterilir). Özel agent node'larında açıklama yoktur. */
export const NODE_INFO: Record<string, string> = {
  route: "Soruyu yorumlar; ne istendiğini ve zaman aralığını belirler",
  investigate: "Analizi başlatır ve sonucunu danışmaya taşır",
  recall: "Geçmiş inceleme, incident, RCA ve runbook kayıtlarını getirir",
  respond: "Yanıtı yazar ve kullanıcıya stream eder",
  plan: "İncelenecek ve karşılaştırılacak zaman aralıklarını belirler",
  collect: "Dynatrace MCP üzerinden signal'ları toplar",
  analyze: "Risk score ve mechanism'leri hesaplar",
  extra_evidence: "Bulunan mechanism için ek evidence toplar",
  explain: "Bulguların açıklamasını yazar (LLM ya da deterministik)",
  finalize: "Raporu oluşturur ve kaydeder",
};

/** Özel agent run'ında node kimliği → tasarımdaki etiket ve tür (adım listesinde kimlik yerine gösterilir). */
type NodeMeta = Record<string, { label?: string | null; type?: string | null }>;
/** run_id → o run'ın Guardrails / Agent Memory / Agent Middleware kayıt sayıları. */
type RelatedMap = Record<string, TraceRelated | undefined>;
const TraceCtx = createContext<{ nodes: NodeMeta; custom: boolean; graph?: string | null; related?: RelatedMap }>({ nodes: {}, custom: false });
/** Adımın görünen adı, alt satırı (kimlik · tür) ve ne yaptığı. Gömülü agent'ta node adı ve sabit açıklama kullanılır. */
function nodeText(c: { nodes: NodeMeta; custom: boolean }, node: string): { title: string; sub: string | null; info: string | undefined } {
  if (!c.custom) return { title: node, sub: null, info: NODE_INFO[node] };
  const m = c.nodes[node];
  const title = m?.label || node;
  const type = m?.type ?? null;
  return { title, sub: [title !== node ? node : null, type ? (NODE_TR[type] ?? type) : null].filter(Boolean).join(" · ") || null, info: type ? NODE_GUIDE[type]?.what : undefined };
}

const fmtTok = (n: number) => n.toLocaleString("tr-TR");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
/** Akıştaki LLM yanıtlarının token toplamı (üst + alt run). */
export function tokenTotals(flow: TraceEventMeta[]): { input: number; output: number; calls: number } {
  const t = { input: 0, output: 0, calls: 0 };
  for (const e of flow)
    if (e.event_type === "llm_response" && e.summary && (e.summary.input_tokens != null || e.summary.output_tokens != null)) {
      t.input += num(e.summary.input_tokens);
      t.output += num(e.summary.output_tokens);
      t.calls += 1;
    }
  return t;
}

/** Bilinen koşullu kenarlar: kararın seçebileceği node'lar, akış sırasıyla. Karar sondakilerden birini seçtiyse öncekiler atlanmıştır. */
const ROUTE_CHAIN: Record<string, string[]> = { after_route: ["investigate", "recall", "respond"], needs_extra: ["extra_evidence", "explain"] };

function StatusDot({ status, label = true }: { status: string; label?: boolean }) {
  const tone =
    status === "completed" || status === "ok"
      ? "bg-st-good"
      : status === "running"
        ? "bg-st-warning animate-pulse"
        : status === "interrupted" || status === "partial"
          ? "bg-st-warning"
          : "bg-st-critical";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", tone)} />
      {label && (STATUS_TR[status] ?? status)}
    </span>
  );
}

// ---------------------------------------------------------------- tek akış (üst + alt run)
/** Akıştaki olay: hangi run'a ait olduğu (`runKey`, detay sorguları bununla yapılır) ve akış içindeki sırası. */
export interface FlowEvent extends TraceEventMeta {
  runKey: string;
  depth: number;
  idx: number;
  /** Alt run olayları için: üst akışta içinde çalıştığı node run'ı. */
  parentExec?: string | null;
}

/** Üst run'ın olaylarına alt run'ların olaylarını yerleştirir. Alt run'ın bloğu, başladığı anda
    üst akışta açık olan son `node_start`'ın (danışmada `investigate`) hemen arkasına, bölünmeden eklenir. */
export function mergeFlow(runKey: string, events: TraceEventMeta[], children: TraceChildRun[] = []): FlowEvent[] {
  const out: Omit<FlowEvent, "idx">[] = events.map((e) => ({ ...e, runKey, depth: 0 }));
  const kids = [...children].filter((c) => c.events?.length).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  for (const c of kids) {
    const t0 = Date.parse(c.events![0].ts);
    let at = -1;
    out.forEach((e, i) => {
      if (e.depth === 0 && e.event_type === "node_start" && Date.parse(e.ts) <= t0) at = i;
    });
    const block = c.events!.map((e) => ({ ...e, runKey: c.run_id, depth: 1, parentExec: at >= 0 ? out[at].node_exec_id : null }));
    if (at < 0) out.push(...block);
    else out.splice(at + 1, 0, ...block);
  }
  return out.map((e, i) => ({ ...e, idx: i + 1 }));
}

/** Kök hatalar: aynı hatanın zincirleme tekrarları (node'un içindeki hata → Node Update → Run bitti) tek sayılır. */
export function rootErrors(flow: FlowEvent[]): FlowEvent[] {
  const errs = flow.filter(isError);
  const k = (e: FlowEvent) => `${e.runKey}|${e.node_exec_id}`;
  const inner = new Set(errs.filter((e) => e.node_exec_id && e.event_type !== "node_end").map(k));
  const out = errs.filter((e) => !(e.event_type === "node_end" && inner.has(k(e))));
  const rest = out.filter((e) => e.event_type !== "run_end");
  return rest.length ? rest : out;
}

/** Node'un (ya da koşullu kenarın) çalıştırdığı Python fonksiyonu; kayıt sırasında graph tanımından alınır. */
export interface NodeFn {
  name: string;
  qualname?: string | null;
  module?: string | null;
  file?: string | null;
  line?: number | null;
  is_async?: boolean;
}
const asFn = (v: unknown): NodeFn | null => (v && typeof v === "object" && typeof (v as NodeFn).name === "string" ? (v as NodeFn) : null);
/** `collect()` ve `airlab_agent/graph.py:212` biçiminde gösterim. */
export const fnCall = (f: NodeFn) => `${f.name}()`;
export const fnWhere = (f: NodeFn) => (f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : (f.module ?? ""));

/** Bir node run'ı = akıştaki bir adım. */
export interface Step {
  exec: string;
  node: string;
  runKey: string;
  depth: number;
  first: FlowEvent;
  status: "ok" | "error" | "running" | "unknown";
  duration_ms: number | null;
  llm: FlowEvent[];
  errors: number;
  fallback: boolean;
  attempt: number | null;
  sub: Step[];
  subRun?: TraceChildRun;
  /** LLM çağrısı başına token (call_id → girdi / çıktı). */
  tok: Record<string, { input: number; output: number }>;
  /** Node'un çalıştırdığı fonksiyon (eski kayıtlarda yoktur). */
  fn?: NodeFn | null;
  /** Node'un içinde çağrılan fonksiyonlar: otomatik yakalanan çağrı yolları ve `@traced` çağrıları. */
  calls: FlowEvent[];
  /** LLM çağrısı başına süre ve sonuç (call_id → yanıt olayı). */
  done: Record<string, { duration_ms: number | null; error: boolean }>;
  /** Adımdan sonraki node'u seçen koşullu kenar kararı. */
  route?: { fn: string; to: string; event_id: string; ref: NodeFn | null };
  /** Bu adımdaki routing kararıyla atlanan node'lar. */
  skipped?: { nodes: string[]; fn: string; to: string; reason?: string };
}

/** Bir adımdaki fonksiyon çağrıları, gösterim için gruplanmış. */
export interface CallGroup {
  name: string;
  kind: string;
  depth: number;
  items: FlowEvent[];
  /** Gruptaki en uzun çağrı (paralel çağrılarda toplam yanıltıcı olur). */
  maxMs: number | null;
  errors: number;
  /** Çağrı sayısı: otomatik yakalanan satırda kaydedicinin saydığı, diğerlerinde olay sayısı. */
  count: number;
  /** Çağrı ağacındaki yol ("0003.0007"); eski kayıtlarda boş. */
  path: string;
  /** Otomatik yakalanan çağrı yolu (çağrı başına ayrı olay yok; sayı ve süre toplamdır). */
  auto: boolean;
  totalMs: number | null;
  /** Altında başka çağrı var. */
  parent: boolean;
}

/** Çağrıları çağrı ağacı sırasına dizer ve art arda gelen aynı çağrıları (ör. tek adımdaki 14 DQL) tek grupta toplar.
    Ağaç yolu olmayan eski kayıtlar başlangıç anına göre sıralanır (olay bitişte yazılır; iç çağrı önce biter). */
export function groupCalls(calls: FlowEvent[]): CallGroup[] {
  const at = (e: FlowEvent) => String(e.summary?.started_at ?? "");
  const depth = (e: FlowEvent) => num(e.summary?.depth) || 1;
  const path = (e: FlowEvent) => String(e.summary?.sort ?? "");
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  const sorted = [...calls].sort((a, b) => cmp(path(a), path(b)) || cmp(at(a), at(b)) || depth(a) - depth(b) || a.idx - b.idx);
  const out: CallGroup[] = [];
  for (const e of sorted) {
    const name = String(e.summary?.name ?? "fonksiyon");
    const g = out.at(-1);
    if (g && g.name === name && g.depth === depth(e) && g.path === path(e)) g.items.push(e);
    else out.push({ name, kind: String(e.summary?.kind ?? "fn"), depth: depth(e), items: [e], maxMs: null, errors: 0, count: 0, path: path(e), auto: e.summary?.auto === true, totalMs: null, parent: false });
  }
  out.forEach((g, i) => {
    const ms = g.items.map((e) => e.duration_ms).filter((v): v is number => v !== null);
    const own = g.items.map((e) => num(e.summary?.max_ms)).filter((v) => v > 0);
    g.maxMs = g.auto ? (own.length ? Math.max(...own) : 0) : ms.length ? Math.max(...ms) : null;
    g.totalMs = ms.length ? ms.reduce((x, y) => x + y, 0) : null;
    g.errors = g.items.reduce((n, e) => n + (g.auto ? num(e.summary?.failed) : e.status === "error" ? 1 : 0), 0);
    g.count = g.items.reduce((n, e) => n + (num(e.summary?.count) || 1), 0);
    g.parent = !!g.path && !!out[i + 1]?.path.startsWith(`${g.path}.`);
  });
  return out;
}

/** Olay akışından adım listesini çıkarır; alt run'ın adımları, içinde çalıştığı adımın `sub` alanına girer. */
export function buildSteps(flow: FlowEvent[], children: TraceChildRun[] = [], running = false): Step[] {
  const top: Step[] = [];
  const by = new Map<string, Step>();
  const roots = new Set(rootErrors(flow).map((e) => e.event_id));
  for (const e of flow) {
    if (!e.node_exec_id || !e.node) continue;
    const k = `${e.runKey}|${e.node_exec_id}`;
    let st = by.get(k);
    if (!st) {
      st = { exec: e.node_exec_id, node: e.node, runKey: e.runKey, depth: e.depth, first: e, status: running ? "running" : "unknown", duration_ms: null, llm: [], errors: 0, fallback: false, attempt: e.attempt, sub: [], tok: {}, done: {}, calls: [] };
      by.set(k, st);
      const host = e.depth > 0 && e.parentExec ? [...by.values()].find((s) => s.depth === 0 && s.exec === e.parentExec) : undefined;
      if (host) {
        host.sub.push(st);
        host.subRun ??= children.find((c) => c.run_id === e.runKey);
      } else top.push(st);
    }
    if (e.event_type === "node_start") {
      st.first = e;
      st.fn = asFn(e.summary?.node_function);
    }
    if (e.event_type === "node_end") {
      st.status = e.status === "error" ? "error" : "ok";
      st.duration_ms = e.duration_ms;
      if (st.skipped && typeof e.summary?.skip_reason === "string") st.skipped.reason = e.summary.skip_reason;
    }
    if (e.event_type === "llm_request") st.llm.push(e);
    if (e.event_type === "fn_call") st.calls.push(e);
    if (e.event_type === "llm_response" && e.call_id) st.done[e.call_id] = { duration_ms: e.duration_ms, error: e.status === "error" };
    if (e.event_type === "llm_response" && e.call_id && (e.summary?.input_tokens != null || e.summary?.output_tokens != null))
      st.tok[e.call_id] = { input: num(e.summary.input_tokens), output: num(e.summary.output_tokens) };
    if (e.event_type === "routing") {
      const fn = String(e.summary?.function ?? "");
      const res = e.summary?.result;
      const to = String(Array.isArray(res) ? (res[0] ?? "") : (res ?? ""));
      st.route = { fn, to, event_id: e.event_id, ref: asFn(e.summary?.function_ref) };
      const chain = ROUTE_CHAIN[fn];
      const nodes = chain ? chain.slice(0, Math.max(0, chain.indexOf(to))).filter((x) => x !== st!.node) : [];
      if (nodes.length) st.skipped = { nodes, fn, to };
    }
    if (e.event_type === "fallback") st.fallback = true;
    if (roots.has(e.event_id)) st.errors += 1;
  }
  for (const st of by.values())
    if (st.skipped && !st.skipped.reason) {
      const end = flow.find((e) => e.runKey === st.runKey && e.node_exec_id === st.exec && e.event_type === "node_end");
      if (typeof end?.summary?.skip_reason === "string") st.skipped.reason = end.summary.skip_reason;
    }
  return top;
}

// ---------------------------------------------------------------- liste
const FILTER_KEYS = ["kind", "status", "q", "recorded", "agent_id", "agent_version", "agent_mode"];

export default function AgentTracePage() {
  const { key } = useParams();
  // key: danışmadaki başka bir tura geçildiğinde canlı olay durumu sıfırlansın
  return key ? <TraceDetailView key={key} traceKey={key} /> : <TraceList />;
}

function TraceList() {
  const { get: g, set, clear } = useUrlFilters();
  const page = Number(g("page") || 1);
  const params = {
    kind: g("kind") || undefined,
    status: g("status") || undefined,
    q: g("q") || undefined,
    recorded: g("recorded") || undefined,
    agent_id: g("agent_id") || undefined,
    agent_version: g("agent_version") || undefined,
    agent_mode: g("agent_mode") || undefined,
    page,
    size: 50,
  };
  const agents = useAgents({ archived: true });
  const { data, isLoading, error, refetch, isFetching } = useAgentTraces(params);
  const active = FILTER_KEYS.filter((k) => g(k)).length;
  return (
    <Page>
      <PageHeader title="Agent Trace" description="Her run'ın adım adım kaydı: hangi adım çalıştı, ne girdi, ne çıktı (hassas veri maskelenir)" meta={<ConceptHelp k="trace" />} />
      <Card>
        <FilterBar active={active} onClear={() => clear(FILTER_KEYS)} right={data && <span className="text-xs text-muted tabular-nums">{data.total} run</span>}>
          <Input aria-label="soru, başlık ya da run_id ara" placeholder="Soru, başlık ya da herhangi bir kimlik" title={RUN_SEARCH_TITLE} value={g("q")} onChange={(e) => set("q", e.target.value)} className="w-64" />
          <Select aria-label="tür" value={g("kind")} onChange={(e) => set("kind", e.target.value)} className="w-36">
            <option value="">Tüm türler</option>
            <option value="analysis">Analiz</option>
            <option value="chat_turn">Soru</option>
            <option value="custom_agent">Özel agent</option>
          </Select>
          <Select aria-label="agent" value={g("agent_id")} onChange={(e) => set("agent_id", e.target.value)} className="w-44">
            <option value="">Tüm agent'lar</option>
            {(agents.data?.items ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Input aria-label="agent sürümü" placeholder="sürüm (v1, builtin)" value={g("agent_version")} onChange={(e) => set("agent_version", e.target.value.trim())} className="w-36" />
          <Select aria-label="agent modu" value={g("agent_mode")} onChange={(e) => set("agent_mode", e.target.value)} className="w-36">
            <option value="">Tüm modlar</option>
            <option value="chat">Soru-Cevap</option>
            <option value="scheduled">Zamanlanmış</option>
            <option value="test">Test</option>
            <option value="manual">Manuel</option>
          </Select>
          <Select aria-label="durum" value={g("status")} onChange={(e) => set("status", e.target.value)} className="w-36">
            <option value="">Tüm durumlar</option>
            {["running", "completed", "failed", "interrupted"].map((s) => (
              <option key={s} value={s}>
                {STATUS_TR[s]}
              </option>
            ))}
          </Select>
          <Select aria-label="kayıt" value={g("recorded")} onChange={(e) => set("recorded", e.target.value)} className="w-40">
            <option value="">Kayıtlı + kayıtsız</option>
            <option value="true">Trace kayıtlı</option>
            <option value="false">Kaydedilmemiş</option>
          </Select>
        </FilterBar>
        {isLoading ? (
          <TableSkeleton cols={7} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : !data?.items.length ? (
          <EmptyState title="Run bulunamadı" description={active ? "Filtreleri değiştirmeyi ya da temizlemeyi deneyin." : "Henüz agent run'ı yok."} />
        ) : (
          <>
            <TableWrap fetching={isFetching}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Tür</th>
                    <th>Kaynak</th>
                    <th className="num">Başlangıç</th>
                    <th>Durum</th>
                    <th className="num">Süre</th>
                    <th>Trace</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => {
                    const to = `/agent-trace/${encodeURIComponent(r.run_id)}`;
                    return (
                      <tr key={r.run_id}>
                        <td className="max-w-[28rem]">
                          <Link to={to} className="block truncate text-sm text-accent-text hover:underline" title={r.title ?? r.run_id}>
                            {r.title || <span className="font-mono text-xs">{r.run_id}</span>}
                          </Link>
                          {r.title && (
                            <div className="flex min-w-0 items-center gap-1.5">
                              <IdKindBadge id={r.run_id} kind={r.kind === "chat_turn" ? "chat_turn" : r.kind === "analysis" ? "analysis" : undefined} />
                              <span className="truncate font-mono text-2xs text-muted">{r.run_id}</span>
                            </div>
                          )}
                          {(r.session_count ?? 1) > 1 && (
                            <div className="mt-0.5 text-2xs text-ink-2" title="Aynı danışmadaki tüm sorular bu satırda toplanır; açınca sorular tek sayfada görünür">
                              <Badge>{r.session_count} soru</Badge>
                              {r.conversation_id && <span className="ml-1.5 font-mono text-muted">{danismaId(r.conversation_id)}</span>}
                              {r.session_last_at && <span className="ml-1.5 text-muted">son soru {fmtTime(r.session_last_at)}</span>}
                            </div>
                          )}
                        </td>
                        <td className="text-xs whitespace-nowrap">
                          {KIND_TR[r.kind]}
                          {(r.child_count ?? 0) > 0 && <Badge className="ml-1.5" title="Bu soru bir analiz çalıştırdı; analiz aynı akışın içinde gösterilir">analiz içerir</Badge>}
                          {r.parent_run_id && <span className="ml-1.5 text-2xs text-muted">danışmadan</span>}
                          {r.kind === "custom_agent" && r.agent_name && <span className="ml-1.5 text-xs text-ink-2">{r.agent_name}</span>}
                          {r.agent_version && r.agent_version !== "builtin" && <span className="ml-1.5 text-2xs text-muted">{r.agent_version}</span>}
                        </td>
                        <td className="text-xs">{triggerLabel(r.trigger)}</td>
                        <td className="num text-xs text-muted">{fmtTime(r.started_at)}</td>
                        <td>
                          <StatusDot status={r.status} />
                        </td>
                        <td className="num text-xs">{fmtDuration(r.duration_ms)}</td>
                        <td className="text-xs">
                          {r.recorded ? (
                            <span className="tabular-nums">
                              {r.event_count} olay
                              {r.problems > 0 && <span className="ml-1.5 text-st-warning-ink">kısmi</span>}
                              {r.truncated_count > 0 && <span className="ml-1.5 text-muted">kırpılmış {r.truncated_count}</span>}
                            </span>
                          ) : (
                            <span className="text-muted">kaydedilmemiş</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => set("page", String(p))} />
          </>
        )}
      </Card>
    </Page>
  );
}

// ---------------------------------------------------------------- detay
function useLiveEvents(key: string, d: TraceDetail | undefined) {
  const qc = useQueryClient();
  const [live, setLive] = useState<TraceEventMeta[]>([]);
  const [state, setState] = useState<"idle" | "open" | "reconnecting" | "closed">("idle");
  const running = d?.run.recorded && d.run.status === "running";
  const startSeq = useRef(0);
  startSeq.current = d?.events.at(-1)?.sequence ?? 0;
  useEffect(() => {
    if (!running) return;
    const ac = new AbortController();
    streamRun(`/api/agent-traces/${encodeURIComponent(key)}/stream?after=${startSeq.current}`, {
      signal: ac.signal,
      onStatus: (s) => setState(s === "connecting" ? "reconnecting" : s),
      onEvent: (e) => {
        const ev = e as unknown as TraceEventMeta & { type: string };
        if (ev.type === "trace_event") setLive((xs) => [...xs, ev]);
        if (ev.type === "done") {
          void qc.invalidateQueries({ queryKey: ["agent-trace", key] });
          void qc.invalidateQueries({ queryKey: ["agent-trace-exec"] });
          void qc.invalidateQueries({ queryKey: ["agent-trace-call"] });
        }
      },
    }).catch(() => setState("closed"));
    return () => ac.abort();
  }, [key, running, qc]);
  const events = useMemo(() => {
    const m = new Map<string, TraceEventMeta>();
    for (const e of [...(d?.events ?? []), ...live]) m.set(e.event_id, e); // event_id ile tekilleştirme
    return [...m.values()].sort((a, b) => a.sequence - b.sequence);
  }, [d?.events, live]);
  return { events, liveState: running ? state : "idle" };
}

type View = "steps" | "events";

function TraceDetailView({ traceKey }: { traceKey: string }) {
  const { data, isLoading, error, refetch } = useAgentTrace(traceKey);
  const { events, liveState } = useLiveEvents(traceKey, data);
  const [sp, setSp] = useSearchParams();
  const loc = useLocation();
  const flow = useMemo(() => mergeFlow(data?.run.run_id ?? traceKey, events, data?.children), [data?.run.run_id, data?.children, events, traceKey]);
  const steps = useMemo(() => buildSteps(flow, data?.children, data?.run.status === "running"), [flow, data?.children, data?.run.status]);
  // Tanınmayan filtre (ör. kaldırılan "stream" filtresine eski bağlantı) "Tümü" sayılır
  const f = sp.get("f") ?? "";
  const cat: Cat = f === "errors" || f in CATS ? (f as Cat) : "all";
  const view: View = sp.get("v") === "events" || sp.get("f") ? "events" : "steps";
  const sel = sp.get("ev");
  const setParams = (kv: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(kv)) {
      if (v) n.set(k, v);
      else n.delete(k);
    }
    setSp(n, { replace: true });
  };
  if (isLoading) return <Page><Skeleton className="h-64" /></Page>;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => refetch()} /></Page>;
  // Alt run adresi (ör. investigation'dan gelen bağlantı): üst run'ın tek akışına yönlenir
  if (data.parent) return <Navigate to={`/agent-trace/${encodeURIComponent(data.parent.run_id)}${loc.search}`} replace />;
  const run = data.run;
  // ?call=<call_id> (Context Windows bağlantısı): o LLM çağrısının istek olayı seçilir
  const callParam = sp.get("call");
  const selected =
    flow.find((e) => e.event_id === sel) ?? (callParam ? (flow.find((e) => e.call_id === callParam && e.event_type === "llm_request") ?? null) : null);
  const select = (id: string) => setParams({ ev: id, call: "" });
  const clear = () => setParams({ ev: "", call: "" });
  const inv = run.investigation_id ?? data.children.find((c) => c.investigation_id)?.investigation_id;
  // ↑ / ↓: önceki / sonraki adım (adım listesi odaktayken); Esc: seçimi kaldır
  const onStepKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && selected) return clear();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = flatSteps(steps);
    if (!all.length) return;
    e.preventDefault();
    const i = selected ? all.findIndex((x) => x.runKey === selected.runKey && x.exec === selected.node_exec_id) : -1;
    const next = all[Math.max(0, Math.min(all.length - 1, i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)))];
    select(next.first.event_id);
  };
  const related: RelatedMap = { [run.run_id]: run.related, ...Object.fromEntries(data.children.map((c) => [c.run_id, c.related])) };
  const ctx = { nodes: run.nodes ?? {}, custom: run.kind === "custom_agent", graph: run.graph, related };
  return (
    <TraceCtx.Provider value={ctx}>
    <Page wide>
      <PageHeader
        title="Agent Trace"
        crumbs={[{ label: "Agent Trace", to: "/agent-trace" }, { label: run.title || run.run_id }]}
        description={<IdTag id={run.run_id} kind={run.kind === "chat_turn" ? "chat_turn" : run.kind === "analysis" ? "analysis" : undefined} copy />}
        actions={
          <div className="flex gap-2">
            {inv && (
              <Link to={`/investigations/${inv}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                İnceleme
              </Link>
            )}
            {data.langsmith_url && (
              <a href={data.langsmith_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLink /> LangSmith
              </a>
            )}
          </div>
        }
      />
      {(data.session?.length ?? 0) > 1 && <SessionBar runs={data.session!} current={run.run_id} conversationId={run.conversation_id} />}
      <RunHeader d={data} liveState={liveState} steps={steps} flow={flow} />
      {!run.recorded ? (
        <Card className="mt-3">
          <EmptyState title={NOT_RECORDED} description="Agent Trace kaydı bu run'dan sonra devreye girdi; node, state ve LLM olayları saklanmadı." />
        </Card>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(20rem,26rem)_1fr]">
          <Card className="min-w-0">
            <div className="flex items-center justify-between gap-2 border-b border-line p-2">
              <Segmented<View>
                label="görünüm"
                size="xs"
                value={view}
                onChange={(v) => setParams({ v: v === "events" ? "events" : "", f: "" })}
                options={[
                  { value: "steps", label: "Adımlar", title: "Her node run'ı tek satır; analiz kendi adımının içinde" },
                  { value: "events", label: "Tüm olaylar", title: "Kaydedilen her olay, sırasıyla" },
                ]}
              />
              <span className="text-2xs text-muted tabular-nums">{view === "steps" ? `${countSteps(steps)} adım` : `${flow.length} olay`}</span>
            </div>
            {view === "steps" ? (
              <StepList steps={steps} total={run.duration_ms} selected={selected} onSelect={select} onKeyDown={onStepKey} />
            ) : (
              <Timeline events={flow} cat={cat} onCat={(c) => setParams({ f: c === "all" ? "" : c, v: "events" })} selected={sel} onSelect={select} />
            )}
          </Card>
          <Card className="min-w-0 p-3">
            {selected ? (
              <div className="relative" onKeyDown={(e) => e.key === "Escape" && clear()}>
                <button type="button" onClick={clear} title="Seçimi kaldır ve özete dön (Esc)" className="absolute top-0 right-0 inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-2xs text-ink-2 hover:bg-surface-2">
                  <X className="size-3" /> Özete dön
                </button>
                <EventPanel key={selected.event_id} ev={selected} live={liveState !== "idle"} onSelect={select} events={flow} />
              </div>
            ) : (
              <Overview steps={steps} flow={flow} total={run.duration_ms} onSelect={select} />
            )}
          </Card>
        </div>
      )}
    </Page>
    </TraceCtx.Provider>
  );
}

const flatSteps = (steps: Step[]): Step[] => steps.flatMap((s) => [s, ...s.sub]);
const countSteps = (steps: Step[]) => flatSteps(steps).length;

/** Aynı danışmadaki sorular: her soru bir sekme; seçilen sorunun trace'i aşağıda, aynı sayfada gösterilir. */
function SessionBar({ runs, current, conversationId }: { runs: TraceSessionRun[]; current: string; conversationId?: string | null }) {
  return (
    <Card className="mb-3 p-2">
      <div className="mb-1.5 px-1 text-2xs text-muted">Bu danışmadaki sorular ({runs.length}){conversationId && <span className="ml-2 font-mono">{danismaId(conversationId)}</span>}</div>
      <nav aria-label="danışmadaki sorular" className="flex gap-1.5 overflow-x-auto pb-0.5">
        {runs.map((r, i) => {
          const on = r.run_id === current;
          return (
            <Link
              key={r.run_id}
              to={`/agent-trace/${encodeURIComponent(r.run_id)}`}
              aria-current={on ? "page" : undefined}
              title={r.title ?? r.run_id}
              className={cn("max-w-[18rem] min-w-[11rem] shrink-0 rounded-md border px-2.5 py-1.5", on ? "border-accent/60 bg-surface-3" : "border-line hover:bg-surface-2")}
            >
              <div className="flex items-center gap-1.5 text-2xs whitespace-nowrap text-muted">
                <StatusDot status={r.status} label={false} />
                {i + 1}. {r.kind === "chat_turn" ? "Soru" : KIND_TR[r.kind]} · {fmtTime(r.started_at)} · {fmtDuration(r.duration_ms)}
              </div>
              <div className={cn("truncate text-xs", on ? "font-medium text-ink" : "text-ink-2")}>{r.title || r.run_id}</div>
            </Link>
          );
        })}
      </nav>
    </Card>
  );
}

function RunHeader({ d, liveState, steps, flow }: { d: TraceDetail; liveState: string; steps: Step[]; flow: FlowEvent[] }) {
  const r = d.run;
  const all = flatSteps(steps);
  const llm = all.reduce((n, s) => n + s.llm.length, 0);
  const errors = rootErrors(flow).length;
  const tok = tokenTotals(flow);
  const mw = (r.related?.middleware ?? 0) + d.children.reduce((n, c) => n + (c.related?.middleware ?? 0), 0);
  return (
    <Card className="p-3">
      {r.title && (
        <div className="mb-2 border-b border-line pb-2">
          <div className="text-2xs text-muted">{r.kind === "chat_turn" ? "Soru" : r.kind === "custom_agent" ? "Girdi" : "Başlık"}</div>
          <div className="text-sm text-ink">{r.title}</div>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-4">
        <Meta k="Tür">
          {KIND_TR[r.kind]}
          {d.children.length > 0 && " + analiz"}
        </Meta>
        <Meta k="Kaynak">{triggerLabel(r.trigger)}</Meta>
        <Meta k="Durum">
          <StatusDot status={r.status} />
          {liveState !== "idle" && (
            <span className="ml-2 inline-flex items-center gap-1 text-st-warning-ink">
              <Radio className="size-3" /> {liveState === "open" ? "canlı takip" : "yeniden bağlanıyor"}
            </span>
          )}
        </Meta>
        <Meta k="Süre">{fmtDuration(r.duration_ms)}</Meta>
        <Meta k="Başlangıç">{fmtTime(r.started_at)}</Meta>
        <Meta k="Adım / LLM çağrısı">
          {all.length} / {llm}
        </Meta>
        <Meta k="Hata">{errors ? <span className="text-st-critical-ink" title="Aynı hatanın zincirleme tekrarları tek sayılır">{errors}</span> : "yok"}</Meta>
        <Meta k="Kayıt">{CAPTURE_TR[r.capture]}</Meta>
        {r.kind === "custom_agent" && (
          <Meta k="Agent">
            {r.agent_id ? (
              <Link to={`/agent-builder/${r.agent_id}`} className="text-accent-text hover:underline">
                {r.agent_name || "Agent Builder'da aç"}
              </Link>
            ) : (
              (r.agent_name ?? "—")
            )}
            {r.agent_version && <span className="ml-1.5 text-muted">{r.agent_version}</span>}
          </Meta>
        )}
        <Meta k="Token (girdi / çıktı)">{tok.calls ? `${fmtTok(tok.input)} / ${fmtTok(tok.output)}` : "—"}</Meta>
        {mw > 0 && (
          <Meta k="Middleware kaydı">
            <Link to={`/agent-middleware?run_id=${encodeURIComponent(r.run_id)}`} className="text-accent-text hover:underline">
              {mw}
            </Link>
          </Meta>
        )}
        <Meta k="Bu run'ın kayıtları">
          <span className="flex flex-wrap gap-x-3 gap-y-0.5">
            {(
              [
                ["Context Windows", `/context-windows?run_id=${encodeURIComponent(r.run_id)}`, "Bu run'ın LLM çağrılarında context window'un nasıl dolduğu"],
                ["Guardrails", `/guardrails?tab=logs&run_id=${encodeURIComponent(r.run_id)}`, "Bu run'ın guardrail değerlendirmeleri"],
                ["Memory", `/agent-memory?tab=activity&run_id=${encodeURIComponent(r.run_id)}`, "Bu run'ın memory okuma / yazma olayları"],
                ...[r, ...d.children]
                  .filter((x) => x.kind === "analysis")
                  .slice(0, 1)
                  .map((x) => ["MCP Çağrıları", `/mcp-calls?run_id=${encodeURIComponent(x.run_id)}`, "Analizin Dynatrace MCP çağrıları"] as [string, string, string]),
              ] as [string, string, string][]
            ).map(([label, to, title]) => (
              <Link key={label} to={to} title={title} className="text-accent-text hover:underline">
                {label}
              </Link>
            ))}
          </span>
        </Meta>
      </dl>
      <details className="mt-2 border-t border-line pt-2 text-xs">
        <summary className="cursor-pointer text-muted">Teknik kimlikler</summary>
        <dl className="mt-1.5 grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-3">
          <Meta k="run_id">
            <CopyId value={r.run_id} />
          </Meta>
          <Meta k="thread_id">
            <CopyId value={r.thread_id} />
          </Meta>
          <Meta k="Girişim">{r.attempt ?? 1}</Meta>
          {d.children.map((c) => (
            <Meta key={c.run_id} k={`İçerdiği ${KIND_TR[c.kind].toLocaleLowerCase("tr")} (run_id)`}>
              <CopyId value={c.run_id} />
            </Meta>
          ))}
        </dl>
      </details>
      {r.recorded && r.capture !== "complete" && (
        <Notice tone={r.capture === "truncated" ? "info" : "warning"} className="mt-2">
          {r.capture === "truncated" && `${r.truncated_count} olayın payload'ı boyut sınırı nedeniyle kırpıldı (olayda işaretli).`}
          {r.capture === "partial" &&
            `Kısmi kayıt: ${r.lost_events ?? 0} olay depoya yazılamadı, ${r.capture_errors ?? 0} yakalama hatası${r.status === "interrupted" ? "; run yarıda kaldı" : ""}.`}
          {r.capture === "failed" && "Kayıt başarısız: olaylar depoya yazılamadı. Agent çalışması bundan etkilenmedi."}
        </Notice>
      )}
      {r.error && <div className="mt-2 font-mono text-2xs text-st-critical-ink">{r.error}</div>}
      {d.children
        .filter((c) => c.error)
        .map((c) => (
          <div key={c.run_id} className="mt-2 font-mono text-2xs text-st-critical-ink">
            Analiz: {c.error}
          </div>
        ))}
    </Card>
  );
}

const Meta = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-muted">{k}</dt>
    <dd className="truncate text-ink-2">{children}</dd>
  </div>
);

// ---------------------------------------------------------------- adım listesi
const STEP_STATUS_TR = { ok: "tamamlandı", error: "hata", running: "çalışıyor", unknown: "bitişi kaydedilmedi" } as const;

function DurationBar({ ms, total }: { ms: number | null; total: number | null | undefined }) {
  if (!ms || !total) return null;
  const pct = Math.max(2, Math.min(100, (ms / total) * 100));
  return (
    <span aria-hidden className="mt-1 block h-1 w-full rounded-full bg-surface-3">
      <span className="block h-1 rounded-full bg-accent/60" style={{ width: `${pct}%` }} />
    </span>
  );
}

function StepRow({ s, n, total, selected, onSelect }: { s: Step; n: string; total: number | null | undefined; selected: FlowEvent | null; onSelect: (id: string) => void }) {
  const current = !!selected && selected.runKey === s.runKey && selected.node_exec_id === s.exec;
  const tc = useContext(TraceCtx);
  const t = nodeText(tc, s.node);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        onClick={() => onSelect(s.first.event_id)}
        aria-current={current}
        aria-label={`Adım ${n}: ${s.node}`}
        className={cn("block w-full px-3 py-1.5 text-left hover:bg-surface-2", current && "bg-surface-3")}
      >
        <span className="flex items-baseline gap-2">
          <span className="w-6 shrink-0 text-right font-mono text-2xs text-muted tabular-nums">{n}</span>
          <StatusDot status={s.status === "unknown" ? "interrupted" : s.status} label={false} />
          <span className={cn("text-xs font-medium", !tc.custom && "font-mono", s.status === "error" ? "text-st-critical-ink" : "text-ink")}>{t.title}</span>
          {t.sub && <span className="truncate font-mono text-2xs text-muted">{t.sub}</span>}
          {s.attempt && s.attempt > 1 ? <span className="text-2xs text-muted">deneme #{s.attempt}</span> : null}
          <span className="ml-auto shrink-0 text-2xs text-ink-2 tabular-nums">{s.duration_ms !== null ? fmtDuration(s.duration_ms) : STEP_STATUS_TR[s.status]}</span>
        </span>
        <span className="block pl-8">
          {t.info && <span className="line-clamp-2 block text-2xs text-muted">{t.info}</span>}
          {s.fn && (
            <span className="block truncate font-mono text-2xs text-muted" title={`Bu node'un çalıştırdığı fonksiyon: ${s.fn.qualname ?? s.fn.name}${s.fn.is_async ? " (async)" : ""}`}>
              <span className="text-ink-2">{fnCall(s.fn)}</span>
              {fnWhere(s.fn) && <span className="ml-1.5">{fnWhere(s.fn)}</span>}
            </span>
          )}
          <DurationBar ms={s.duration_ms} total={total} />
        </span>
      </button>
      {s.calls.length > 0 && <CallRows calls={s.calls} onSelect={onSelect} />}
      <RelatedRow rel={tc.related?.[s.runKey]} node={s.node} runKey={s.runKey} />
      {(s.llm.length > 0 || s.errors > 0 || s.fallback) && (
        <div className="pb-1 pl-11 text-2xs">
          {s.llm.map((c) => {
            const tok = c.call_id ? s.tok[c.call_id] : undefined;
            const done = c.call_id ? s.done[c.call_id] : undefined;
            const model = typeof c.summary?.model === "string" ? c.summary.model : null;
            return (
              <button
                key={c.event_id}
                type="button"
                className="flex w-full items-baseline gap-x-2 pr-3 text-left hover:underline"
                onClick={() => onSelect(c.event_id)}
              >
                <span className={cn("shrink-0", done?.error ? "text-st-critical-ink" : "text-accent-text")}>
                  LLM: {String(c.summary?.task ?? "çağrı")}
                  {c.attempt && c.attempt > 1 ? ` #${c.attempt}` : ""}
                </span>
                {model && <span className="truncate font-mono text-muted" title="model">{model}</span>}
                {tok && (
                  <span className="shrink-0 text-muted tabular-nums" title="girdi / çıktı token">
                    {fmtTok(tok.input)} / {fmtTok(tok.output)} token
                  </span>
                )}
                <span className="ml-auto shrink-0 text-muted tabular-nums">{done ? (done.error ? "hata" : fmtDuration(done.duration_ms)) : "yanıt bekleniyor"}</span>
              </button>
            );
          })}
          {(s.fallback || s.errors > 0) && (
            <div className="flex gap-x-2">
              {s.fallback && <span className="text-st-warning-ink">fallback</span>}
              {s.errors > 0 && <span className="text-st-critical-ink">{s.errors} hata</span>}
            </div>
          )}
        </div>
      )}
      {s.route && (
        <button
          type="button"
          aria-label={`Routing kararı: ${s.route.fn} → ${s.route.to}`}
          title={s.route.ref ? `Kararı veren fonksiyon: ${fnWhere(s.route.ref)}` : "Sonraki node'u seçen koşullu kenar"}
          className="flex w-full items-baseline gap-1.5 pr-3 pb-1 pl-11 text-left text-2xs text-muted hover:underline"
          onClick={() => onSelect(s.route!.event_id)}
        >
          <ArrowRight className="size-3 shrink-0 self-center" />
          <span>karar:</span>
          <span className="font-mono text-ink-2">{s.route.fn}()</span>
          <span>→</span>
          <span className="font-mono text-ink-2">{s.route.to || "END"}</span>
        </button>
      )}
      {s.sub.length > 0 && (
        <div className="mb-1 ml-8 border-l-2 border-line-strong">
          <div className="flex flex-wrap items-baseline gap-x-2 px-3 py-1 text-2xs text-muted" role="note" aria-label="graph geçişi">
            <span className="font-medium text-ink-2">{s.subRun ? KIND_TR[s.subRun.kind] : "Alt akış"}</span>
            {s.subRun?.graph && (
              <span title={`${t.title} adımı bu graph'ı çalıştırır; bitince ${tc.graph ?? "üst graph"} kaldığı yerden sürer`}>
                graph geçişi <span className="font-mono text-ink-2">{tc.graph ?? "üst graph"}</span> → <span className="font-mono text-ink-2">{s.subRun.graph}</span>
              </span>
            )}
            {s.subRun && <StatusDot status={s.subRun.status} />}
            {s.subRun && <span className="ml-auto tabular-nums">{fmtDuration(s.subRun.duration_ms)}</span>}
          </div>
          <ol aria-label={`${s.node} içindeki adımlar`}>
            {s.sub.map((x, i) => (
              <StepRow key={x.exec} s={x} n={`${n}.${i + 1}`} total={total} selected={selected} onSelect={onSelect} />
            ))}
          </ol>
          {s.subRun?.graph && s.subRun.status !== "running" && (
            <div className="flex items-center gap-1.5 px-3 py-1 text-2xs text-muted">
              <CornerDownRight className="size-3 shrink-0 -scale-y-100" />
              dönüş → <span className="font-mono text-ink-2">{tc.graph ?? "üst graph"}</span>
              <span>· {t.title} adımı sürer</span>
            </div>
          )}
        </div>
      )}
      {s.skipped && (
        <div className="flex items-start gap-1.5 pb-1.5 pl-11 text-2xs text-muted" role="note" aria-label={`${s.skipped.nodes.join(", ")} atlandı`}>
          <CornerDownRight className="mt-0.5 size-3 shrink-0" />
          <span>
            <span className="font-mono">{s.skipped.nodes.join(", ")}</span> atlandı
            <span className="ml-1">
              — {s.skipped.reason ?? `${s.skipped.fn}() → ${s.skipped.to}`}
            </span>
          </span>
        </div>
      )}
    </li>
  );
}

/** Bu node'da üretilen guardrail değerlendirmeleri ve memory işlemleri; kayıtlar kendi sayfalarında açılır. */
function RelatedRow({ rel, node, runKey }: { rel: TraceRelated | undefined; node: string; runKey: string }) {
  const g = rel?.guardrail?.[node];
  const m = rel?.memory?.[node] ?? 0;
  const rid = rel?.retrieval?.[node];
  const run = encodeURIComponent(runKey);
  if (!g?.total && !m && !rid) return null;
  return (
    <div className="flex flex-wrap gap-x-3 pb-1 pl-11 text-2xs text-muted" role="note" aria-label={`${node} ilgili kayıtlar`}>
      {g && g.total > 0 && (
        <Link to={`/guardrails?tab=logs&run_id=${encodeURIComponent(runKey)}`} className="hover:underline" title="Bu run'ın guardrail değerlendirmeleri (Guardrails › Kayıtlar)">
          guardrail: {g.total} değerlendirme
          {g.stopped > 0 && <span className="ml-1 text-st-critical-ink">{g.stopped} durdurma</span>}
          {g.changed > 0 && <span className="ml-1 text-st-warning-ink">{g.changed} maskeleme</span>}
        </Link>
      )}
      {m > 0 && (
        <Link to={`/agent-memory?tab=activity&run_id=${run}`} className="hover:underline" title="Bu run'ın memory okuma / yazma işlemleri (Agent Memory › Memory Activity)">
          memory: {m} işlem
        </Link>
      )}
      {rid && (
        <Link
          to={`/agent-memory?tab=retrieval&run_id=${run}&retrieval=${encodeURIComponent(rid)}`}
          className="text-accent-text hover:underline"
          title="Bu node'un memory'den neyi aradığı, hangi kayıtları seçtiği ve similarity değerleri (Agent Memory › Memory Retrieval)"
        >
          Memory Retrieval kaydını aç
        </Link>
      )}
    </div>
  );
}

/** Adımın içinde çağrılan fonksiyonlar. Tek çağrı tıklanınca olayı açar; gruplanmış çağrılar (×N) açılıp kapanır. */
function CallRows({ calls, onSelect }: { calls: FlowEvent[]; onSelect: (id: string) => void }) {
  const groups = useMemo(() => groupCalls(calls), [calls]);
  const [open, setOpen] = useState<number | null>(null);
  // Kapalı dallar. null = varsayılan: bütün dallar kapalı, yalnız node'un doğrudan çağırdıkları görünür.
  const [shut, setShut] = useState<Set<string> | null>(null);
  const parents = groups.filter((g) => g.parent);
  const isShut = (g: CallGroup) => g.parent && (shut ? shut.has(g.path) : true);
  const toggle = (g: CallGroup) => {
    const next = new Set(shut ?? parents.map((x) => x.path));
    if (next.has(g.path)) next.delete(g.path);
    else next.add(g.path);
    setShut(next);
  };
  const rows: [CallGroup, number][] = [];
  let hide: string | null = null;
  groups.forEach((g, i) => {
    if (hide !== null && g.path.startsWith(`${hide}.`)) return;
    hide = isShut(g) ? g.path : null;
    rows.push([g, i]);
  });
  const allOpen = shut !== null && shut.size === 0;
  return (
    <div className="pb-1 pl-11 text-2xs">
      {parents.length > 0 && (
        <div className="flex gap-x-2 pr-3 text-muted">
          <span>
            {groups.length} fonksiyon satırı{rows.length < groups.length ? `, ${rows.length} görünüyor` : ""}
          </span>
          <button type="button" className="ml-auto hover:underline" onClick={() => setShut(allOpen ? null : new Set())}>
            {allOpen ? "tümünü kapat" : "tümünü aç"}
          </button>
        </div>
      )}
      <ul aria-label="fonksiyon çağrıları">
        {rows.map(([g, i]) => {
          const many = g.items.length > 1;
          const fn = asFn(g.items[0].summary?.fn);
          const dur = many ? g.maxMs : g.auto ? g.totalMs : g.items[0].duration_ms;
          return (
            <li key={i} style={{ paddingLeft: `${Math.min(g.depth - 1, 12) * 0.75}rem` }}>
              <div className="flex items-baseline">
                {g.parent ? (
                  <button
                    type="button"
                    className="mr-1.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center self-center rounded-sm border border-line font-mono leading-none text-ink-2 hover:border-ink-2 hover:text-ink"
                    aria-expanded={!isShut(g)}
                    aria-label={`${g.name} alt çağrıları`}
                    title={isShut(g) ? "Alt çağrıları göster" : "Alt çağrıları gizle"}
                    onClick={() => toggle(g)}
                  >
                    {isShut(g) ? "+" : "−"}
                  </button>
                ) : (
                  <span className="mr-1.5 w-3.5 shrink-0" />
                )}
                <button
                  type="button"
                  aria-expanded={many ? open === i : undefined}
                  title={fn ? fnWhere(fn) : undefined}
                  className="flex min-w-0 flex-1 items-baseline gap-x-2 pr-3 text-left hover:underline"
                  onClick={() => (many ? setOpen(open === i ? null : i) : onSelect(g.items[0].event_id))}
                >
                  <span className="shrink-0 text-muted">{g.kind === "tool" ? "MCP" : "fn"}</span>
                  <span className={cn("truncate font-mono", g.errors ? "text-st-critical-ink" : "text-ink-2")}>{g.name}()</span>
                  {g.count > 1 && <span className="shrink-0 text-muted tabular-nums">×{g.count}</span>}
                  {g.errors > 0 && <span className="shrink-0 text-st-critical-ink">{g.count > 1 ? `${g.errors} hata` : "hata"}</span>}
                  <span className="ml-auto shrink-0 text-muted tabular-nums" title={many ? "en uzun çağrı" : g.auto && g.count > 1 ? `toplam; en uzun ${fmtDuration(Math.round(g.maxMs ?? 0))}` : undefined}>
                    {many ? "en uzun " : ""}
                    {g.auto && !dur ? "<1 ms" : fmtDuration(dur)}
                  </span>
                </button>
              </div>
              {many && open === i && (
                <ul className="mb-0.5 ml-3 border-l border-line pl-2">
                  {g.items.map((e) => (
                    <li key={e.event_id}>
                      <button type="button" className="flex w-full items-baseline gap-x-2 pr-3 text-left hover:underline" onClick={() => onSelect(e.event_id)}>
                        <span className={cn("truncate font-mono", e.status === "error" ? "text-st-critical-ink" : "text-ink-2")}>{String(e.summary?.arg_key ?? g.name)}</span>
                        <span className="ml-auto shrink-0 text-muted tabular-nums">{e.status === "error" ? "hata" : fmtDuration(e.duration_ms)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function StepList({ steps, total, selected, onSelect, onKeyDown }: { steps: Step[]; total: number | null | undefined; selected: FlowEvent | null; onSelect: (id: string) => void; onKeyDown?: (e: KeyboardEvent) => void }) {
  if (!steps.length) return <div className="p-3 text-xs text-muted">Henüz çalışan adım yok.</div>;
  return (
    <ol className="max-h-[calc(100vh-18rem)] overflow-auto py-1" aria-label="adım akışı" onKeyDown={onKeyDown} title="↑ / ↓: önceki / sonraki adım · Esc: özete dön">
      {steps.map((s, i) => (
        <StepRow key={`${s.runKey}|${s.exec}`} s={s} n={String(i + 1)} total={total} selected={selected} onSelect={onSelect} />
      ))}
    </ol>
  );
}

/** Hiçbir olay seçili değilken: run'ın özeti ve en uzun süren adımlar. */
function Overview({ steps, flow, total, onSelect }: { steps: Step[]; flow: FlowEvent[]; total: number | null | undefined; onSelect: (id: string) => void }) {
  const all = flatSteps(steps);
  // İçinde alt akış çalışan adımın süresi alt adımların toplamını da kapsar; sıralamada alt adımlar ayrı ayrı görünür
  const slow = all.filter((s) => s.duration_ms !== null && !s.sub.length).sort((a, b) => (b.duration_ms ?? 0) - (a.duration_ms ?? 0)).slice(0, 5);
  const errs = rootErrors(flow);
  const tc = useContext(TraceCtx);
  return (
    <div>
      <PanelTitle>Özet</PanelTitle>
      <p className="mb-3 text-xs text-muted">Soldaki akıştan bir adım seçerek o adıma giren ve çıkan state'i, LLM çağrılarını ve hataları görebilirsiniz.</p>
      {errs.length > 0 && (
        <div className="mb-3">
          <div className="mb-1 text-xs font-medium text-st-critical-ink">Hatalar ({errs.length})</div>
          <ul className="space-y-0.5 text-xs">
            {errs.slice(0, 8).map((e) => (
              <li key={e.event_id}>
                <button type="button" className="text-accent-text hover:underline" onClick={() => onSelect(e.event_id)}>
                  {EVENT_TR[e.event_type] ?? e.event_type}
                  {e.node && <span className="ml-1.5 font-mono">{nodeText(tc, e.node).title}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {slow.length > 0 && (
        <>
          <div className="mb-1 text-xs font-medium text-ink-2">En uzun süren adımlar</div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Adım</th>
                <th>Ne yapar</th>
                <th className="num">Süre</th>
                <th className="num">Payı</th>
              </tr>
            </thead>
            <tbody>
              {slow.map((s) => (
                <tr key={`${s.runKey}|${s.exec}`}>
                  <td>
                    <button type="button" className={cn("text-xs text-accent-text hover:underline", !tc.custom && "font-mono")} onClick={() => onSelect(s.first.event_id)}>
                      {nodeText(tc, s.node).title}
                    </button>
                  </td>
                  <td className="text-xs text-muted">{nodeText(tc, s.node).info ?? "—"}</td>
                  <td className="num text-xs">{fmtDuration(s.duration_ms)}</td>
                  <td className="num text-xs text-muted">{total && s.duration_ms ? `%${Math.round((s.duration_ms / total) * 100)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <LlmCallTable flow={flow} total={total} onSelect={onSelect} />
    </div>
  );
}

/** Run'daki tüm LLM çağrıları (üst + alt run): görev, model, süre, token ve sonuç. Satır çağrının detayını açar. */
function LlmCallTable({ flow, total, onSelect }: { flow: FlowEvent[]; total: number | null | undefined; onSelect: (id: string) => void }) {
  const tc = useContext(TraceCtx);
  const reqs = flow.filter((e) => e.event_type === "llm_request" && e.call_id);
  if (!reqs.length) return null;
  const resp = new Map(flow.filter((e) => e.event_type === "llm_response" && e.call_id).map((e) => [`${e.runKey}|${e.call_id}`, e]));
  const sum = (k: "input_tokens" | "output_tokens") => [...resp.values()].reduce((a, e) => a + num(e.summary?.[k]), 0);
  const dur = [...resp.values()].reduce((a, e) => a + (e.duration_ms ?? 0), 0);
  return (
    <section className="mt-4" aria-label="LLM çağrıları">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-3 text-xs">
        <span className="font-medium text-ink-2">LLM çağrıları ({reqs.length})</span>
        <span className="text-muted">
          toplam {fmtDuration(dur)}
          {total && dur ? ` (run süresinin %${Math.round((dur / total) * 100)}'i)` : ""} · {fmtTok(sum("input_tokens"))} girdi / {fmtTok(sum("output_tokens"))} çıktı token
        </span>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Görev</th>
            <th>Adım</th>
            <th>Model</th>
            <th className="num">Süre</th>
            <th className="num">Girdi / çıktı token</th>
            <th>Sonuç</th>
          </tr>
        </thead>
        <tbody>
          {reqs.map((q) => {
            const r = resp.get(`${q.runKey}|${q.call_id}`);
            const rs = (r?.summary ?? {}) as Record<string, unknown>;
            return (
              <tr key={`${q.runKey}|${q.event_id}`}>
                <td>
                  <button type="button" className="font-mono text-xs text-accent-text hover:underline" onClick={() => onSelect(q.event_id)}>
                    {String(q.summary?.task ?? "llm")}
                    {(q.attempt ?? 1) > 1 && ` #${q.attempt}`}
                  </button>
                </td>
                <td className="text-xs text-ink-2">{q.node ? nodeText(tc, q.node).title : "—"}</td>
                <td className="font-mono text-xs text-ink-2">{String(q.summary?.model ?? "—")}</td>
                <td className="num text-xs">{r?.duration_ms != null ? fmtDuration(r.duration_ms) : "—"}</td>
                <td className="num text-xs">{rs.input_tokens != null || rs.output_tokens != null ? `${fmtTok(num(rs.input_tokens))} / ${fmtTok(num(rs.output_tokens))}` : "—"}</td>
                <td className={cn("text-xs", r?.status === "error" && "text-st-critical-ink")}>
                  {!r ? "sürüyor" : r.status === "error" ? `hata${rs.error_type ? ` (${String(rs.error_type)})` : ""}` : String(rs.finish_reason ?? "tamamlandı")}
                  {r && rs.streamed === true && <span className="text-muted"> · streaming</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ---------------------------------------------------------------- zaman çizelgesi (tüm olaylar)
function summaryText(e: TraceEventMeta): string {
  const s = (e.summary ?? {}) as Record<string, unknown>;
  const j = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
  switch (e.event_type) {
    case "transition":
      return `${j(s.from)} → ${j(s.to) || "END"}`;
    case "routing":
      return `${s.function}() → ${j(s.result)}`;
    case "llm_request":
    case "llm_response":
      return [s.task, s.model, s.finish_reason, s.streamed ? "streaming" : ""].filter(Boolean).join(" · ");
    case "validation_error":
      return `${s.errors ?? 0} alan hatası`;
    case "parser_output":
      return String(s.model ?? "");
    case "stream":
      return [s.mode, s.type].filter(Boolean).join(" / ");
    case "state_out":
      return s.combined ? `birleşik: ${j(s.nodes)}` : j(s.nodes);
    case "fallback":
      return `${s.from ?? ""} → ${s.to ?? ""}`;
    case "fn_call":
      return [`${s.name ?? "fonksiyon"}()`, s.kind === "tool" ? "MCP" : "", num(s.count) > 1 ? `×${num(s.count)}` : "", s.arg_key, s.node_error].filter(Boolean).join(" · ");
    case "node_end":
      return s.node_error ? String(s.node_error) : "";
    default:
      return "";
  }
}

function Timeline({ events, cat, onCat, selected, onSelect }: { events: FlowEvent[]; cat: Cat; onCat: (c: Cat) => void; selected: string | null; onSelect: (id: string) => void }) {
  // Stream olayları gösterilmez: graph motorunun ham yayınıdır, içerikleri State In / Node Update / State Out olaylarında durur
  const shown = events.filter((e) => inCat(e, cat) && e.event_type !== "stream");
  // LangGraph'ın -1 (girdi) ve 0 (döngü başı) adımları tek "Graph başlangıcı" grubunda toplanır
  const norm = (st: number | null) => (st !== null && st <= 0 ? 0 : st);
  const groups: { step: number | null; runKey: string; depth: number; items: FlowEvent[] }[] = [];
  for (const e of shown) {
    const g = groups.at(-1);
    // adımı olmayan olay (ör. updates stream'i, Run bitti) bulunduğu grupta kalır; başlık yinelenmez
    if (g && g.runKey === e.runKey && (e.step === null || g.step === norm(e.step))) g.items.push(e);
    else groups.push({ step: norm(e.step), runKey: e.runKey, depth: e.depth, items: [e] });
  }
  const parallel = (runKey: string, step: number | null) =>
    step === null ? [] : [...new Set(events.filter((e) => e.runKey === runKey && e.step === step && e.event_type === "node_start").map((e) => e.node))];
  return (
    <div>
      <div className="border-b border-line p-2">
        <Segmented<Cat>
          label="olay filtresi"
          size="xs"
          value={cat}
          onChange={onCat}
          options={[
            { value: "all", label: "Tümü" },
            { value: "node", label: "Node" },
            { value: "fn", label: "Fonksiyon" },
            { value: "llm", label: "LLM" },
            { value: "pydantic", label: "Pydantic" },
            { value: "errors", label: `Hatalar (${events.filter(isError).length})` },
          ]}
        />
      </div>
      <ol className="max-h-[calc(100vh-21rem)] overflow-auto py-1" aria-label="olay zaman çizelgesi">
        {!shown.length && <li className="p-3 text-xs text-muted">Bu filtrede olay yok.</li>}
        {groups.map((g, gi) => {
          const nodes = parallel(g.runKey, g.step);
          return (
            <li key={gi} className={cn(g.depth > 0 && "ml-4 border-l-2 border-line-strong")}>
              {g.step !== null && (
                <div className="sticky top-0 z-[1] bg-surface-2 px-3 py-1 text-2xs font-medium text-muted">
                  {g.step === 0 ? (g.depth > 0 ? "Analiz · graph başlangıcı" : "Graph başlangıcı") : `${g.depth > 0 ? "Analiz · graph adımı" : "Graph adımı"} ${g.step}`}
                  {nodes.length > 1 && <span className="ml-1.5 text-st-warning-ink">paralel: {nodes.join(", ")}</span>}
                </div>
              )}
              <ul>
                {g.items.map((e) => (
                  <li key={e.event_id}>
                    <button
                      type="button"
                      onClick={() => onSelect(e.event_id)}
                      aria-current={selected === e.event_id}
                      className={cn("flex w-full items-start gap-2 px-3 py-1 text-left text-xs hover:bg-surface-2", selected === e.event_id && "bg-surface-3")}
                    >
                      <span className="w-7 shrink-0 text-right font-mono text-2xs text-muted tabular-nums">{e.idx}</span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("font-medium", isError(e) ? "text-st-critical-ink" : "text-ink")}>{EVENT_TR[e.event_type] ?? e.event_type}</span>
                        {e.node && <span className="ml-1.5 font-mono text-ink-2">{e.node}</span>}
                        {e.attempt && e.attempt > 1 && <span className="ml-1 text-2xs text-muted">#{e.attempt}</span>}
                        {e.truncated && <Badge className="ml-1.5">kırpıldı</Badge>}
                        <span className="block truncate text-2xs text-muted">{summaryText(e)}</span>
                      </span>
                      {e.duration_ms !== null && <span className="shrink-0 text-2xs text-muted tabular-nums">{fmtDuration(e.duration_ms)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------- olay paneli
const NODE_TYPES: TraceEventType[] = ["node_start", "node_end"];
const CALL_TYPES: TraceEventType[] = ["llm_request", "llm_provider_request", "llm_response", "parser_input", "parser_output", "validation_error"];

function EventPanel({ ev, live, onSelect, events }: { ev: FlowEvent; live: boolean; onSelect: (id: string) => void; events: FlowEvent[] }) {
  const traceKey = ev.runKey; // olayın ait olduğu run (alt run olayları kendi run'ından okunur)
  if (NODE_TYPES.includes(ev.event_type) && ev.node_exec_id) return <NodeExecPanel traceKey={traceKey} exec={ev.node_exec_id} live={live} onSelect={onSelect} events={events} />;
  if (CALL_TYPES.includes(ev.event_type) && (ev.related_call_id || ev.call_id))
    return <CallPanel traceKey={traceKey} call={ev.related_call_id ?? ev.call_id!} live={live} onSelect={onSelect} events={events} />;
  return <GenericEvent traceKey={traceKey} ev={ev} events={events} onSelect={onSelect} />;
}

function PanelTitle({ children, meta }: { children: ReactNode; meta?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 pr-24">
      <h2 className="text-sm font-semibold text-ink">{children}</h2>
      {meta && <span className="text-xs text-muted">{meta}</span>}
    </div>
  );
}

/** State kutusu. Alanlar akış sırasıyla yazılır (bkz. stateOrder); order.lead: node'un döndürdükleri başta. */
function SnapshotView({ title, s, note, order, bold, legend }: { title: string; s: Snapshot | undefined; note?: ReactNode; order?: { node?: string | null; lead?: boolean }; bold?: Set<string>; legend?: ReactNode }) {
  if (!s || !s.captured)
    return (
      <div className="rounded-md border border-dashed border-line p-3 text-xs text-muted">
        <div className="font-medium text-ink-2">{title}</div>
        {UNOBSERVED}
      </div>
    );
  return (
    <div className="min-w-0">
      {note && <div className="mb-1 text-2xs text-muted">{note}</div>}
      <JsonView title={s.truncated ? `${title} (kırpıldı)` : title} value={orderState(s.value, order?.node, order?.lead)} open={1} bold={bold} describe={describeStateKey} valueHint={stateValueHint} />
      {legend && <div className="mt-1 text-2xs text-muted">{legend}</div>}
    </div>
  );
}

/** State In'de kalın yazılacak alanlar: node'un adıyla okuduğu üst düzey alanlar. */
export function readBold(n: NodeExec): Set<string> {
  return new Set(n.reads?.keys ?? []);
}

/** State Out'ta kalın yazılacak alanlar: node'un döndürdüğü üst düzey alanlar + değeri eklenen / değişen alt alanların yolu.
 *  Birleşik state'te (paralel node'lar) diff diğer node'ların değişikliklerini de içerir; yalnız node'un döndürdükleri alınır. */
export function writeBold(n: NodeExec): Set<string> {
  const upd = n.update.value;
  const own = new Set(upd && typeof upd === "object" && !Array.isArray(upd) ? Object.keys(upd as object) : []);
  const out = new Set(own);
  if (n.diff.available)
    for (const c of n.diff.changes) {
      if (c.change === "removed") continue;
      const pre = pathPrefixes(c.path);
      if (n.after.combined && !own.has(pre[0])) continue;
      pre.forEach((p) => out.add(p));
    }
  return out;
}

const fmtVal = (v: unknown) => (v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));

export function DiffTable({ changes }: { changes: NodeExec["diff"]["changes"] }) {
  if (!changes.length) return <div className="text-xs text-muted">State değişmedi.</div>;
  const tone = { added: "text-st-good-ink", removed: "text-st-critical-ink", changed: "text-st-warning-ink" } as const;
  const tr = { added: "eklendi", removed: "silindi", changed: "değişti" } as const;
  return (
    <div className="max-h-[60vh] overflow-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>JSON path</th>
            <th>Değişiklik</th>
            <th>Eski değer</th>
            <th>Yeni değer</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => (
            <tr key={c.path}>
              <td className="font-mono text-2xs break-all">{c.path}</td>
              <td className={cn("text-xs", tone[c.change])}>{tr[c.change]}</td>
              <td className="max-w-64 font-mono text-2xs break-all text-ink-2">{fmtVal(c.old)}</td>
              <td className="max-w-64 font-mono text-2xs break-all text-ink-2">{fmtVal(c.new)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NodeExecPanel({ traceKey, exec, live, onSelect, events }: { traceKey: string; exec: string; live: boolean; onSelect: (id: string) => void; events: TraceEventMeta[] }) {
  const { data: n, isLoading, error } = useNodeExec(traceKey, exec, live);
  const [tab, setTab] = useState("ba");
  const tc = useContext(TraceCtx);
  if (isLoading) return <Skeleton className="h-64" />;
  if (error || !n) return <ErrorState error={error} />;
  const execStart = (id: string) => events.find((e) => e.node_exec_id === id && e.event_type === "node_start");
  const jump = (id: string) => {
    const e = execStart(id);
    if (e) onSelect(e.event_id);
  };
  const nodeFn = asFn(execStart(exec)?.summary?.node_function);
  const calls = [...new Map(events.filter((e) => e.node_exec_id === exec && e.event_type === "llm_request").map((e) => [e.call_id, e])).values()];
  // Sohbet turunun investigate node'u: içinde çalışan analizin ilk (plan) ve son (finalize) adımı
  const inner = (events as FlowEvent[]).filter((e) => e.parentExec === exec && e.event_type === "node_start");
  const planEv = n.node === "investigate" ? inner.find((e) => e.node === "plan") : undefined;
  const finEv = inner.filter((e) => e.node === "finalize").pop();
  const upd = n.update.value as { scores?: { apps?: unknown } } | null | undefined;
  const scoresOut = upd && typeof upd === "object" && upd.scores?.apps ? upd.scores : null;
  const tabs = [
    { value: "ba", label: "Before / After" },
    { value: "update", label: "Node Update" },
    { value: "diff", label: `Diff${n.diff.available ? ` (${n.diff.changes.length})` : ""}` },
    // yalnız explain node'unda: hazırlanan rapor ve modele gönderilen payload
    // analyze node'u: risk score'un nasıl hesaplandığı
    ...(scoresOut ? [{ value: "risk", label: "Risk score" }] : []),
    // model çağrılmadıysa payload gösterilmez; sekme yalnız raporu taşır
    ...(n.explain_report || n.node === "explain" ? [{ value: "report", label: n.explain_report?.sent_to_llm === false ? "Rapor" : "Rapor ve payload" }] : []),
    // guardrail'in bu node'da yaptıkları; alanı dönmeyen eski backend'de sekme çıkmaz
    ...(planEv ? [{ value: "transfer", label: "State aktarımı" }] : []),
    ...(n.guardrails !== undefined ? [{ value: "guardrails", label: `Guardrails${n.guardrails ? ` (${n.guardrails.checks})` : ""}` }] : []),
  ];
  return (
    <div>
      <PanelTitle meta={`graph adımı ${n.step} · deneme #${n.attempt} · ${fmtDuration(n.duration_ms)}`}>
        Node <Mono>{n.node}</Mono>
        {tc.custom && nodeText(tc, n.node).title !== n.node && <span className="ml-2 font-normal text-ink-2">{nodeText(tc, n.node).title}</span>}
        {n.status === "error" && <span className="ml-2 text-st-critical-ink">hata</span>}
      </PanelTitle>
      {nodeFn && (
        <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="text-muted">Fonksiyon:</span>
          <span className="font-mono text-ink">{fnCall(nodeFn)}</span>
          {fnWhere(nodeFn) && <span className="font-mono text-ink-2">{fnWhere(nodeFn)}</span>}
          {nodeFn.qualname && nodeFn.qualname !== nodeFn.name && <span className="font-mono text-2xs text-muted">{nodeFn.qualname}</span>}
          {nodeFn.is_async && <span className="text-2xs text-muted">async</span>}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
        <span className="text-muted">Geçiş:</span>
        {n.transition_in ? (
          n.transition_in.from_exec_ids.length ? (
            n.transition_in.from.map((f, i) => (
              <button key={f} type="button" className="font-mono text-accent-text hover:underline" onClick={() => jump(n.transition_in!.from_exec_ids[i])}>
                {f}
              </button>
            ))
          ) : (
            <span className="font-mono">{n.transition_in.from.join(", ")}</span>
          )
        ) : (
          <span className="text-muted">{UNOBSERVED}</span>
        )}
        <ArrowRight className="size-3 text-muted" />
        <span className="font-mono font-medium text-ink">{n.node}</span>
        <ArrowRight className="size-3 text-muted" />
        {n.transition_out ? (
          n.transition_out.to.length ? (
            n.transition_out.to.map((t) => {
              const id = n.transition_out!.to_exec_ids.find((x) => execStart(x)?.node === t);
              return id ? (
                <button key={t} type="button" className="font-mono text-accent-text hover:underline" onClick={() => jump(id)}>
                  {t}
                </button>
              ) : (
                <span key={t} className="font-mono">
                  {t}
                </span>
              );
            })
          ) : (
            <span className="font-mono">END</span>
          )
        ) : (
          <span className="text-muted">{UNOBSERVED}</span>
        )}
        {n.transition_out?.routing &&
          Object.values(n.transition_out.routing)
            .flat()
            .map((r, i) => (
              <span key={i} className="ml-2 text-2xs text-muted">
                routing: {r.function}() → {fmtVal(r.result)}
              </span>
            ))}
      </div>
      {calls.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          <span className="text-muted">LLM çağrıları:</span>
          {calls.map((c) => (
            <button key={c.event_id} type="button" className="text-accent-text hover:underline" onClick={() => onSelect(c.event_id)}>
              {String(c.summary?.task ?? "llm")} #{c.attempt}
            </button>
          ))}
        </div>
      )}
      {/* Seçili sekme bu node'da yoksa (ör. explain'den collect'e geçiş) ilk sekme gösterilir; panel boş kalmaz */}
      <Tabs value={tabs.some((t) => t.value === tab) ? tab : "ba"} onValueChange={setTab} tabs={tabs}>
        <TabPanel value="ba">
          <div className="grid gap-3 xl:grid-cols-2">
            <SnapshotView
              title="Before · State In"
              s={n.before}
              note="Node'a verilen state (graph adımı başı)"
              bold={readBold(n)}
              legend={
                n.reads ? (
                  <>
                    <b className="text-ink">Kalın</b>: node'un adıyla okuduğu alanlar ({n.reads.keys.length}).
                    {n.reads.keys.length === 0 && " Bu node state'ten adıyla alan okumadı."} State'in tamamının başka bir fonksiyona aktarılması tek tek okuma sayılmaz.
                  </>
                ) : (
                  "Okunan alan kaydı yok: bu run, okuma kaydı eklenmeden önce çalıştı ya da node izlenmiyor."
                )
              }
            />
            <SnapshotView
              title={n.after.combined ? "Bu adımın birleşik state'i" : "After · State Out"}
              bold={writeBold(n)}
              legend={
                <>
                  <b className="text-ink">Kalın</b>: node'un eklediği ya da güncellediği alanlar (döndürdüğü alanlar ve değeri değişen alt alanlar).
                </>
              }
              s={n.after}
              order={{ node: n.after.combined ? null : n.node }}
              note={n.after.combined ? `Paralel node'ların reducer'larla birleşmiş state'i (${n.after.step_node_exec_ids.length} node)` : "Reducer'lar uygulandıktan sonra (graph adımı sonu)"}
            />
          </div>
        </TabPanel>
        <TabPanel value="update">
          {n.update.error && (
            <Notice tone="critical" className="mb-2">
              {n.update.error.error_type}: {n.update.error.message}
            </Notice>
          )}
          <SnapshotView title="Node Update (node'un döndürdüğü değer)" s={n.update} order={{ node: n.node, lead: true }} />
        </TabPanel>
        {scoresOut && (
          <TabPanel value="risk">
            <RiskCalc scores={scoresOut} calc={n.risk_calc} />
          </TabPanel>
        )}
        {planEv && (
          <TabPanel value="transfer">
            <StateTransfer inv={n} childKey={planEv.runKey} planExec={planEv.node_exec_id!} finalizeExec={finEv?.node_exec_id} live={live} />
          </TabPanel>
        )}
        <TabPanel value="guardrails">
          <NodeGuardrails g={n.guardrails} node={n.node} />
        </TabPanel>
        <TabPanel value="report">
          {n.explain_report ? (
            <>
              <div className="mb-2 text-xs text-muted">
                {n.explain_report.sent_to_llm === false ? (
                  <>
                    Node state'teki bulgulardan taslak raporu kurdu.{" "}
                    <span className="text-st-warning-ink">Bu çalıştırmada model çağrılmadı; açıklamayı kurallar yazdı, modele veri gönderilmedi.</span>
                  </>
                ) : (
                  "Node önce state'teki bulgulardan taslak raporu kurar, sonra bu rapordan seçtiği alanları modele gönderir. Model skoru ve Root Cause hipotezini değiştiremez; yalnız bu veriyi anlatır."
                )}
              </div>
              <div className={cn("grid gap-3", n.explain_report.sent_to_llm !== false && "xl:grid-cols-2")}>
                <JsonView title="Hazırlanan rapor (taslak)" value={n.explain_report.report} open={1} describe={describeStateKey} valueHint={stateValueHint} />
                {n.explain_report.sent_to_llm !== false && (
                  <JsonView title="LLM payload (modele gönderilen veri)" value={n.explain_report.llm_payload} open={1} describe={describeStateKey} valueHint={stateValueHint} />
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-muted">Rapor ve payload kaydı yok: bu run, kayıt eklenmeden önce çalıştı.</div>
          )}
        </TabPanel>
        <TabPanel value="diff">
          {n.diff.available ? <DiffTable changes={n.diff.changes} /> : <div className="text-xs text-muted">Diff hesaplanamadı: {n.diff.reason}</div>}
          {n.after.combined && <div className="mt-2 text-2xs text-muted">After birleşik state olduğu için diff paralel node'ların değişikliklerini de içerir; bu node'un kendi katkısı Node Update sekmesindedir.</div>}
        </TabPanel>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------- LLM / Pydantic
function SourceBadge({ source }: { source: "framework" | "provider" }) {
  return <Badge title={source === "framework" ? "LangChain'in modele verdiği / modelden aldığı veri" : "Sağlayıcı API'sine giden / gelen JSON"}>{source === "framework" ? "Framework payload" : "Provider payload"}</Badge>;
}

function NotCaptured({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-line p-3 text-xs text-muted">Kaydedilemedi — {children}</div>;
}

const ROLE_TR: Record<string, string> = { system: "System", human: "Kullanıcı", user: "Kullanıcı", ai: "Assistant", assistant: "Assistant", tool: "Tool" };
/** Mesaj içeriğini düz metne çevirir (metin blokları birleştirilir; diğer bloklar JSON olarak eklenir). */
export function msgText(content: unknown): string {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((b) => (typeof b === "string" ? b : b && typeof b === "object" && (b as { type?: string }).type === "text" ? String((b as { text?: unknown }).text ?? "") : JSON.stringify(b, null, 2)))
      .join("\n\n");
  return JSON.stringify(content, null, 2);
}

/** Modele giden mesajlar: rol başlığıyla düz metin (prompt'u JSON ağacında aramadan okumak için). */
function MessagesView({ messages }: { messages: unknown }) {
  if (!Array.isArray(messages) || !messages.length) return <NotCaptured>mesaj listesi bu çağrıda kaydedilmedi.</NotCaptured>;
  return (
    <ol className="space-y-2" aria-label="mesajlar">
      {messages.map((m, i) => {
        const o = (m ?? {}) as Record<string, unknown>;
        const role = String(o.role ?? o.type ?? "mesaj");
        const text = msgText(o.content);
        return (
          <li key={i} className="rounded-md border border-line">
            <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-2 py-1 text-2xs">
              <span className="font-medium text-ink-2">{ROLE_TR[role] ?? role}</span>
              <span className="text-muted tabular-nums">{fmtTok(text.length)} karakter</span>
            </div>
            <pre className="max-h-96 overflow-auto p-2 font-mono text-2xs break-words whitespace-pre-wrap text-ink">{text}</pre>
          </li>
        );
      })}
    </ol>
  );
}

function CallPanel({ traceKey, call, live, onSelect, events }: { traceKey: string; call: string; live: boolean; onSelect: (id: string) => void; events: TraceEventMeta[] }) {
  const { data, isLoading, error } = useTraceCall(traceKey, call, live);
  const [tab, setTab] = useState<string | null>(null);
  const [reqView, setReqView] = useState<"messages" | "schema" | "json">("messages");
  if (isLoading) return <Skeleton className="h-64" />;
  if (error || !data) return <ErrorState error={error} />;
  const by = (t: TraceEventType) => data.events.find((e) => e.event_type === t);
  const req = by("llm_request");
  const preq = by("llm_provider_request");
  const resp = by("llm_response");
  const pin = by("parser_input");
  const pout = by("parser_output");
  const verr = by("validation_error");
  const rp = (resp?.payload ?? {}) as Record<string, unknown>;
  const tabs = [
    { value: "summary", label: "Özet" },
    req && { value: "req", label: "LLM Request" },
    { value: "preq", label: "Provider Request" },
    resp && { value: "resp", label: "LLM Response" },
    (pin || pout || verr) && { value: "parser", label: verr ? "Pydantic · Validation Error" : "Pydantic" },
  ].filter(Boolean) as { value: string; label: string }[];
  const active = tab ?? (tabs.find((t) => t.value === "parser" && verr) ?? tabs[0]).value;
  const head = req ?? resp ?? pin;
  const usage = (rp.usage ?? null) as Record<string, unknown> | null;
  const model = req?.payload.model ?? rp.model;
  // Yanıt içeriği bloklara ayrılır: düşünme (thinking) blokları yanıt metninden ayrı gösterilir
  const content = rp.content ?? (rp.message as Record<string, unknown> | undefined)?.content;
  const blocks = (Array.isArray(content) ? content : []) as unknown[];
  const isThinking = (b: unknown) => !!b && typeof b === "object" && ["thinking", "redacted_thinking"].includes(String((b as { type?: unknown }).type));
  const thinking = blocks.filter(isThinking).map((b) => String((b as { thinking?: unknown }).thinking ?? "")).filter(Boolean).join("\n\n");
  const answer = typeof content === "string" ? content : msgText(blocks.filter((b) => !isThinking(b)));
  const toolCalls = Array.isArray(rp.tool_calls) ? (rp.tool_calls as unknown[]) : [];
  const schema = (req?.payload.structured_output as Record<string, unknown> | null | undefined)?.schema ?? req?.payload.structured_output;
  return (
    <div>
      <PanelTitle meta={`${head?.node ? `node ${head.node} · ` : ""}deneme #${head?.attempt ?? 1}${resp?.duration_ms ? ` · ${fmtDuration(resp.duration_ms)}` : ""}`}>
        LLM çağrısı <Mono>{String(req?.payload.task ?? resp?.payload.task ?? "")}</Mono>
      </PanelTitle>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted" aria-label="çağrı özeti">
        {model ? (
          <span>
            model <span className="font-mono text-ink-2">{String(model)}</span>
          </span>
        ) : null}
        {usage && (usage.input_tokens != null || usage.output_tokens != null) && (
          <span>
            token <span className="text-ink-2 tabular-nums">{fmtTok(num(usage.input_tokens))} girdi / {fmtTok(num(usage.output_tokens))} çıktı</span>
          </span>
        )}
        {rp.finish_reason ? (
          <span>
            finish_reason <span className="font-mono text-ink-2">{String(rp.finish_reason)}</span>
          </span>
        ) : null}
        <span className="font-mono">call_id {data.call_id}</span>
      </div>
      <Tabs value={active} onValueChange={setTab} tabs={tabs}>
        <TabPanel value="summary">
          <CallSummary events={data.events} cw={data.context_window} />
        </TabPanel>
        {req && (
          <TabPanel value="req">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <SourceBadge source="framework" />
              <Segmented<"messages" | "schema" | "json">
                label="istek görünümü"
                size="xs"
                value={reqView}
                onChange={setReqView}
                options={[
                  { value: "messages", label: "Mesajlar", title: "Modele giden system / kullanıcı mesajları, düz metin" },
                  ...(schema ? [{ value: "schema" as const, label: "Çıktı şeması", title: "Modelden istenen yapılandırılmış çıktının alanları" }] : []),
                  { value: "json", label: "JSON", title: "İsteğin tamamı: parametreler, şema, mesajlar" },
                ]}
              />
            </div>
            {reqView === "messages" ? (
              <MessagesView messages={req.payload.messages} />
            ) : reqView === "schema" && schema ? (
              <SchemaTable schema={schema} />
            ) : (
              <JsonView title="LLM Request" value={req.payload} open={2} />
            )}
          </TabPanel>
        )}
        <TabPanel value="preq">
          <div className="mb-1.5">
            <SourceBadge source="provider" />
          </div>
          {preq ? <JsonView title="Provider Request" value={preq.payload.payload} open={1} /> : <NotCaptured>sağlayıcı adaptörü bu çağrıda request JSON'unu üretmedi (sahte model ya da sağlayıcı dışı çağrı).</NotCaptured>}
        </TabPanel>
        {resp && (
          <TabPanel value="resp">
            <div className="mb-1.5 flex flex-wrap gap-2 text-xs text-muted">
              <SourceBadge source="framework" />
              {rp.finish_reason ? <span>finish_reason {String(rp.finish_reason)}</span> : null}
              {resp.status === "error" && <span className="text-st-critical-ink">hata</span>}
            </div>
            {thinking && (
              <details className="mb-3 rounded-md border border-line" aria-label="düşünme">
                <summary className="flex cursor-pointer items-center justify-between gap-2 bg-surface-2 px-2 py-1 text-2xs">
                  <span className="font-medium text-ink-2">Düşünme (model yanıttan önce)</span>
                  <span className="text-muted tabular-nums">{fmtTok(thinking.length)} karakter</span>
                </summary>
                <pre className="max-h-96 overflow-auto border-t border-line p-2 font-mono text-2xs break-words whitespace-pre-wrap text-ink-2">{thinking}</pre>
              </details>
            )}
            {toolCalls.length > 0 && <JsonView className="mb-3" title={`Tool çağrıları (${toolCalls.length})`} value={toolCalls} open={2} />}
            {answer && (
              <div className="mb-3 rounded-md border border-line" aria-label="yanıt metni">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-2 py-1 text-2xs">
                  <span className="font-medium text-ink-2">Yanıt</span>
                  <span className="text-muted tabular-nums">{fmtTok(answer.length)} karakter</span>
                </div>
                <pre className="max-h-96 overflow-auto p-2 font-mono text-2xs break-words whitespace-pre-wrap text-ink">{answer}</pre>
              </div>
            )}
            <JsonView title="LLM Response (framework)" value={{ message: rp.message, usage: rp.usage, error: rp.error, llm_output: rp.llm_output }} open={2} />
            <div className="mt-3 mb-1.5">
              <SourceBadge source="provider" />
            </div>
            {rp.provider_response_status === "captured" ? (
              <JsonView title="Provider Response" value={rp.provider_response} open={1} />
            ) : rp.provider_response_status === "not_capturable_streaming" ? (
              <NotCaptured>streaming çağrısında sağlayıcı yanıtı tek JSON olarak oluşmaz; sıralı chunk'lar aşağıda.</NotCaptured>
            ) : (
              <NotCaptured>sağlayıcı yanıtı bu çağrıda adaptörden geçmedi.</NotCaptured>
            )}
            {Array.isArray(rp.chunks) && rp.chunks.length > 0 && (
              <div className="mt-3">
                <div className="mb-1 text-xs text-muted">
                  Streaming chunk'ları ({(rp.chunks as unknown[]).length} kayıtlı; sınır {String(rp.chunk_limit)}
                  {Number(rp.chunks_dropped) > 0 && `, ${String(rp.chunks_dropped)} chunk sınır nedeniyle kaydedilmedi`})
                </div>
                <JsonView title="Chunk'lar (sıralı)" value={rp.chunks} open={0} />
              </div>
            )}
          </TabPanel>
        )}
        {(pin || pout || verr) && (
          <TabPanel value="parser">
            <div className="grid gap-3 xl:grid-cols-2">
              <div className="min-w-0">
                {pin ? <JsonView title="Parser Input" value={{ text: pin.payload.text, json: pin.payload.json }} open={2} /> : <NotCaptured>parser girdisi callback'te görünmedi.</NotCaptured>}
              </div>
              <div className="min-w-0">
                {pout && (
                  <>
                    <div className="mb-1 text-xs text-muted">
                      Doğrulanan model <Mono>{String(pout.payload.model)}</Mono>
                    </div>
                    <JsonView title="Validated Output" value={pout.payload.validated} open={2} />
                  </>
                )}
                {verr && <ValidationErrorView e={verr} onSelect={onSelect} events={events} />}
              </div>
            </div>
          </TabPanel>
        )}
      </Tabs>
    </div>
  );
}

function ValidationErrorView({ e, onSelect, events }: { e: TraceEventFull; onSelect: (id: string) => void; events: TraceEventMeta[] }) {
  const p = e.payload as { error_type?: string; model?: string | null; errors?: { path: string; type: string; message: string }[]; message?: string };
  const f = e.followup;
  const retry = f?.kind === "retry" ? events.find((x) => x.call_id === f.call_id && x.event_type === "llm_request") : undefined;
  return (
    <div className="rounded-md border border-st-critical/40 p-2">
      <div className="mb-1 text-xs font-medium text-st-critical-ink">
        Validation Error {p.model && <span className="font-mono">({p.model})</span>}
      </div>
      {p.errors?.length ? (
        <table className="data-table">
          <thead>
            <tr>
              <th>Alan yolu</th>
              <th>Tür</th>
              <th>Mesaj (maskeli)</th>
            </tr>
          </thead>
          <tbody>
            {p.errors.map((x, i) => (
              <tr key={i}>
                <td className="font-mono text-2xs">{x.path || "(kök)"}</td>
                <td className="font-mono text-2xs">{x.type}</td>
                <td className="text-xs">{x.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="font-mono text-2xs">
          {p.error_type}: {p.message}
        </div>
      )}
      <div className="mt-2 text-xs">
        {f?.kind === "retry" ? (
          retry ? (
            <button type="button" className="text-accent-text hover:underline" onClick={() => onSelect(retry.event_id)}>
              Retry: deneme #{f.attempt} →
            </button>
          ) : (
            <span>Retry: deneme #{f.attempt}</span>
          )
        ) : f?.kind === "fallback" ? (
          <span>Fallback: {f.to}</span>
        ) : (
          <span className="text-muted">Bu hatadan sonra retry yok.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- diğer olaylar
function GenericEvent({ traceKey, ev, events, onSelect }: { traceKey: string; ev: TraceEventMeta; events: TraceEventMeta[]; onSelect: (id: string) => void }) {
  const { data, isLoading, error } = useTraceEvent(traceKey, ev.event_id);
  if (isLoading) return <Skeleton className="h-48" />;
  if (error || !data) return <ErrorState error={error} />;
  const p = data.payload as Record<string, unknown>;
  const isState = ev.event_type === "state_out";
  const nodeLinks = isState ? ((p.node_exec_ids as string[]) ?? []).map((id) => events.find((e) => e.node_exec_id === id && e.event_type === "node_start")).filter(Boolean) : [];
  const title = isState ? (p.combined ? "Bu adımın birleşik state'i" : `State Out · graph adımı ${ev.step}`) : EVENT_TR[ev.event_type] ?? ev.event_type;
  return (
    <div>
      <PanelTitle meta={`#${ev.sequence} · ${fmtTime(ev.ts)}${ev.truncated ? " · kırpıldı" : ""}`}>{title}</PanelTitle>
      {nodeLinks.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 text-xs">
          <span className="text-muted">Bu adımda çalışan node'lar:</span>
          {nodeLinks.map((e) => (
            <button key={e!.event_id} type="button" className="font-mono text-accent-text hover:underline" onClick={() => onSelect(e!.event_id)}>
              {e!.node}
            </button>
          ))}
        </div>
      )}
      {p._capture_failed ? <NotCaptured>olay verisi maskelenemediği için yazılmadı ({String(p.error_type)}).</NotCaptured> : <JsonView title="Olay verisi" describe={isState ? describeStateKey : undefined} valueHint={isState ? stateValueHint : undefined} value={isState ? orderState(p.values) : p} open={isState ? 1 : 2} />}
      {isState && (
        <div className="mt-2 text-xs text-muted">
          Sonraki: <span className="font-mono">{((p.next as string[]) ?? []).join(", ") || "END"}</span>
        </div>
      )}
    </div>
  );
}
