// Backend API sözleşmesi (sre_platform/api/schemas.py ile eşleşir)

export type Role = "admin" | "sre" | "viewer";
export type InvestigationStatus = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";
export type Severity = "low" | "medium" | "high" | "critical" | "unknown";
export type Confidence = "high" | "medium" | "low";
export type Trigger = "chat" | "manual" | "scheduled" | "watch" | "import";
export type IncidentStatus = "OPEN" | "INVESTIGATING" | "MITIGATED" | "RESOLVED";
export type Verdict = "CORRECT" | "PARTIALLY_CORRECT" | "INCORRECT";
export type HealthStatus = "healthy" | "degraded" | "down" | "unknown";
export type RangeKey = "15m" | "1h" | "6h" | "24h";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

export interface ApiErrorBody {
  error: string;
  message: string;
  correlation_id: string;
  details?: unknown;
}

export interface User {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface TokenOut {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  user: User;
}

export interface Application {
  id: string;
  name: string;
  description: string | null;
  kind: "business" | "tooling";
  host: string | null;
  db_role: string | null;
}

export interface SeriesPoint {
  t: string;
  rpm: number | null;
  error_rate: number | null;
  mean_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  pool_ratio: number | null;
}

export interface PoolInfo {
  max_ratio: number | null;
  last_ratio: number | null;
  pending_max: number | null;
}

export interface AppHealth {
  status: HealthStatus;
  reasons: string[];
  throughput_rpm: number | null;
  error_rate: number | null;
  mean_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  span_samples: number;
  pool: PoolInfo;
  series: SeriesPoint[];
}

export interface Overall {
  throughput_rpm?: number | null;
  error_rate?: number | null;
  mean_ms?: number | null;
  p95_ms_worst?: number | null;
  p99_ms_worst?: number | null;
  db_connection_ratio?: number | null;
  db_connection_ratio_max?: number | null;
}

export interface DashboardSummary {
  range: RangeKey;
  start: string;
  end: string;
  available: boolean;
  error: string | null;
  sources: Record<string, string> | null;
  interval_minutes: number | null;
  monitored_applications: number;
  status_counts: Partial<Record<HealthStatus, number>>;
  active_incidents: number;
  open_investigations: number;
  overall: Overall;
  db: { status: string; last_ratio: number | null; max_ratio: number | null; used: number | null; slots: number | null } | null;
  db_series: { t: string; ratio: number | null }[];
  applications: Record<string, AppHealth>;
  recent_investigations: Investigation[];
  recent_incidents: Incident[];
  incident_counts: Partial<Record<IncidentStatus, number>>;
  investigation_stats_7d: { by_status: Record<string, number>; open: number; total: number };
}

export interface Conversation {
  id: string;
  title: string;
  thread_id: string;
  application_id: string | null;
  archived: boolean;
  agent_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationFocus {
  apps?: string[];
  mechanism?: string | null;
  window?: { start: string; end: string };
  investigation?: string | null;
  intent?: string;
  turn?: number;
  updated_at?: string;
}

export interface TurnDigest {
  turn: number;
  at: string;
  question: string;
  intent: string | null;
  apps: string[];
  investigation: string | null;
  mechanism: string | null;
  answer_head: string;
}

export interface WorkingMemory {
  focus: ConversationFocus | null;
  digests: TurnDigest[];
  messages_in_state: number;
  max_messages: number;
  max_digests: number;
  pending: string[];
}

export interface ConversationDetail extends Conversation {
  active_run_id: string | null;
  resumable: boolean;
  pending_steps: string[];
}

export interface InvestigationSummary {
  investigation_id: string;
  run_id: string;
  status: InvestigationStatus;
  severity: Severity;
  risk_score: number | null;
  data_coverage: number | null;
  mechanism: string | null;
  confidence: Confidence | null;
  source_apps: string[];
  affected_apps: string[];
  window: [string, string];
  data_gaps: string[];
  impacted: string[];
  duration_ms: number | null;
  error: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  metadata: {
    intent?: string;
    /** Router kararı (yalnız asistan mesajında). */
    route?: { focus_apps?: string[] | null };
    /** Kullanıcı mesajı kaydedilirken gizli / kişisel değer maskelendi. */
    redacted?: boolean;
    suggestions?: string[];
    investigation?: InvestigationSummary | null;
    answer_source?: string;
    memory_counts?: Record<string, number> | null;
    run_id?: string;
    llm?: { chat?: EffectiveModel; rca?: EffectiveModel };
  };
  investigation_id: string | null;
  created_at: string;
}

export interface RunOut {
  run_id: string;
  kind: "chat" | "investigate";
  stream_url: string;
  conversation_id?: string | null;
  investigation_id?: string | null;
}

export interface Investigation {
  id: string;
  run_id: string;
  trigger: Trigger;
  title: string;
  description: string | null;
  status: InvestigationStatus;
  severity: Severity;
  risk_score: string | number | null;
  data_coverage: string | number | null;
  confidence: Confidence | null;
  primary_mechanism: string | null;
  source_apps: string[];
  affected_apps: string[];
  application_id: string | null;
  conversation_id: string | null;
  user_id: string | null;
  window_start: string;
  window_end: string;
  baseline_start: string | null;
  baseline_end: string | null;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  root_cause_hypothesis: string | null;
  error: string | null;
  created_at: string;
}

export interface LockChainNode {
  app: string;
  level: number;
  n: number;
  waits_on: { app: string; n: number }[];
}

export interface Mechanism {
  id: string;
  title: string;
  mechanism?: string;
  source_apps?: string[];
  affected_apps?: string[];
  evidence_ids?: string[];
  secondary_to?: string | null;
  confidence?: Confidence;
  signals?: string[];
  chain_path?: string;
  chain_depth?: number;
  lock_chain?: LockChainNode[];
  edges_total?: number;
  [k: string]: unknown;
}

/** Rapordaki risk bloğu (airlab_agent/scoring.py score_all çıktısı). */
export interface ReportRiskApp {
  score: number | null;
  band: string | null;
  coverage: number;
  missing: string[];
  components: Record<string, number | string | null>;
}

/** Rapordaki DQL kanıt özeti (ham kayıtlar evidence tablosundadır). */
export interface ReportEvidence {
  id: string;
  signal: string;
  status: string;
  records: number | null;
  dql?: string | null;
  error?: string | null;
  dynatrace_query_id?: string | null;
}

export type FeatureBlock = Record<string, number | null>;
export interface FeatureWindow {
  apps?: Record<string, FeatureBlock>;
  db?: FeatureBlock;
  hosts?: Record<string, FeatureBlock>;
}

export interface Report {
  id?: string;
  kind?: string;
  status?: "complete" | "partial";
  generated_at?: string;
  risk?: { overall?: { score: number | null; band: string | null; coverage?: number; scored_apps?: number; total_apps?: number }; apps?: Record<string, ReportRiskApp> };
  data_coverage?: { ratio?: number; signals_ok?: number; signals_total?: number; gaps?: Record<string, string> };
  causality?: { primary_mechanism?: string | null; confidence?: Confidence | null; source_apps?: string[]; affected_apps?: string[] };
  mechanisms?: Mechanism[];
  data_gaps?: string[];
  human_review?: string[];
  alternatives?: string[];
  impacted?: Record<string, { reasons?: string[]; latency_ratio?: number; latency_source?: string }>;
  unexplained_impacted?: string[];
  windows?: { name: string; start: string; end: string }[];
  evidence?: ReportEvidence[];
  true_zero_signals?: string[];
  features_summary?: { window?: FeatureWindow; baseline?: FeatureWindow };
  errors?: unknown[];
  notes?: string[];
  budget?: { elapsed_s?: number; llm_calls?: number; queries_used?: number; input_tokens?: number; output_tokens?: number };
  [k: string]: unknown;
}

export interface ConfigSnapshot {
  hash: string;
  trigger: string;
  revisions: Record<string, number>;
  agent: Record<string, unknown>;
  connector: Record<string, unknown>;
  llm: {
    enabled: boolean;
    chat: Record<string, unknown> | null;
    rca: Record<string, unknown> | null;
    model_override: string | null;
    /** Bu kosuda gorev basina gecerli model + secim kaynagi (eski kayitlarda yok). */
    effective?: { chat?: EffectiveModel; rca?: EffectiveModel };
    run?: LlmRunInfo;
    model_override_ignored?: string;
  };
  tracing: { langsmith: boolean; sampling_rate: number };
}

export interface EffectiveModel {
  model: string | null;
  source: "override" | "profile" | "env" | "none" | string;
  profile?: string | null;
  reason?: string;
}

export interface LlmRunInfo {
  stage: "explain" | "answer";
  used?: boolean;
  planned?: boolean;
  model: string | null;
  source?: string;
  reason?: string;
}

export interface InvestigationDetail extends Investigation {
  explanation: string | null;
  explanation_source: string | null;
  report: Report | null;
  /** Run başında dondurulan Settings (secret içermez). Settings modülünden önceki kayıtlarda yok. */
  config_snapshot?: ConfigSnapshot | null;
}

export interface Evidence {
  id: string;
  evidence_key: string;
  evidence_type: string;
  source: string;
  signal: string | null;
  data_status: string | null;
  application_id: string | null;
  entity_id: string | null;
  trace_id: string | null;
  span_id: string | null;
  metric_name: string | null;
  query_reference: string | null;
  dynatrace_query_id: string | null;
  timestamp: string | null;
  content: string | null;
  metadata: Record<string, unknown>;
}

export interface ToolExecution {
  id: string;
  step: string | null;
  tool_name: string;
  signal: string | null;
  tool_arguments: Record<string, unknown>;
  execution_status: "STARTED" | "SUCCEEDED" | "FAILED" | "SKIPPED";
  result_status: string | null;
  record_count: number | null;
  dynatrace_query_id: string | null;
  evidence_key: string | null;
  started_at: string | null;
  duration_ms: number | null;
  error_message: string | null;
  created_at: string;
  outcome?: string | null;
  connector?: string | null;
  request_preview?: Record<string, unknown>;
}

// ---------------------------------------------------------------- MCP çağrıları
export type McpOutcome = "success" | "empty" | "timeout" | "permission_denied" | "tool_error" | "unavailable" | "cancelled";

export interface McpCallRow {
  id: string;
  started_at: string | null;
  connector: string | null;
  tool: string;
  step: string | null;
  query_key: string | null;
  outcome: McpOutcome | null;
  failed: boolean;
  duration_ms: number | null;
  record_count: number | null;
  attempts: number;
  investigation_id: string;
  run_id: string;
}

export interface McpCallDetail extends McpCallRow {
  request: {
    method: string;
    connector: string | null;
    tool: string;
    query_key: string | null;
    params: Record<string, unknown>;
    query_start: string | null;
    query_end: string | null;
    limit: number | null;
    omitted_params: string[];
    legacy?: boolean | null;
  };
  query: { query_key: string | null; dql_template: string; dql_chars: number; dql_sha256: string; window: "incident" | "baseline" | "custom" | null } | null;
  response: {
    outcome: McpOutcome | null;
    failed: boolean;
    result_status: string | null;
    duration_ms: number | null;
    http_status: number | null;
    record_count: number | null;
    error_summary: string | null;
    evidence_key: string | null;
    dynatrace_query_id: string | null;
  };
  attempts_log: { attempt: number; elapsed_ms: number | null; outcome: string; http_status: number | null; error_type: string | null }[];
  related: { mcp_call_id: string; run_id: string; investigation_id: string; step: string | null; trigger: string | null; langsmith_span_url: string | null };
}

export interface McpFacets {
  connectors: string[];
  tools: string[];
  statuses: McpOutcome[];
}

export interface Incident {
  id: string;
  investigation_id: string | null;
  application_id: string | null;
  title: string;
  description: string | null;
  severity: Severity;
  status: IncidentStatus;
  source: string;
  conditions: string[];
  detected_at: string;
  acknowledged_at: string | null;
  mitigated_at: string | null;
  resolved_at: string | null;
  root_cause: string | null;
  recommended_actions: string[];
  created_at: string;
  updated_at: string;
}

export interface IncidentEvent {
  id: string;
  at: string;
  kind: string;
  from_status: string | null;
  to_status: string | null;
  user_id: string | null;
  message: string | null;
}

export interface Rca {
  id: string;
  investigation_id: string;
  incident_id: string | null;
  application_id: string | null;
  title: string;
  summary: string;
  confidence: Confidence | null;
  generated_by: string;
  generated_at: string;
}

export interface IncidentDetail extends Incident {
  timeline: IncidentEvent[];
  investigations: (Investigation & { relation: string })[];
  rca_reports: Rca[];
  allowed_transitions: IncidentStatus[];
}

export interface RcaDetail extends Rca {
  problem_description: string | null;
  timeline: { at: string | null; event: string }[];
  impact_analysis: string | null;
  suspected_root_cause: string | null;
  supporting_evidence: {
    key: string;
    mechanism: string | null;
    type: string | null;
    signal: string | null;
    summary: string | null;
    dynatrace_query_id?: string | null;
    trace_id?: string;
  }[];
  contributing_factors: string[];
  recommended_actions: string[];
  alternatives: string[];
  data_gaps: string[];
  uncertainty: string | null;
  markdown: string;
}

export interface Feedback {
  id: string;
  investigation_id: string;
  rca_id: string | null;
  user_id: string;
  verdict: Verdict;
  is_correct: boolean;
  rating: number | null;
  comment: string | null;
  created_at: string;
  updated_at: string;
}

export interface KnownIssue {
  id: string;
  application_id: string | null;
  mechanism: string | null;
  title: string;
  description: string | null;
  symptoms: string | null;
  root_cause: string | null;
  resolution: string | null;
  tags: string[];
  verified: boolean;
  origin: string;
  created_at: string;
  updated_at: string;
}

export interface KnownIssueDetail extends KnownIssue {
  related_incidents: Incident[];
  related_investigations: Investigation[];
}

export interface Runbook {
  id: string;
  application_id: string | null;
  mechanism: string | null;
  title: string;
  description: string | null;
  procedure: string;
  risk_level: "low" | "medium" | "high";
  requires_approval: boolean;
  tags: string[];
  origin: string;
  created_at: string;
  updated_at: string;
}

export interface Approval {
  id: string;
  action_type: string;
  target: string;
  justification: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CANCELLED";
  investigation_id: string | null;
  incident_id: string | null;
  runbook_id: string | null;
  requested_by: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface LlmModelState {
  enabled: boolean;
  model: string | null;
  rca_model: string | null;
  options: { id: string; label: string }[];
  changed_by: string | null;
  changed_at: string | null;
  /** Ust bardaki kayitli secim (yoksa null: gorev profili / ortam gecerli). */
  selected?: string | null;
  effective?: { chat: EffectiveModel; rca: EffectiveModel };
}

export interface SystemInfo {
  environment: string;
  llm_enabled: boolean;
  llm_model: string | null;
  mcp_configured: boolean;
  dynatrace_environment: string | null;
  langsmith_tracing: boolean;
  limits: Record<string, number>;
  active_runs: number;
  /** Son LLM çağrısının sonucu; LLM kapalıysa ya da son 24 saatte çağrı yoksa null. */
  llm_health?: {
    ok: boolean;
    at: string | null;
    since?: string | null;
    failed_calls?: number;
    error_code?: string | null;
    http_status?: number | null;
    message?: string | null;
    model?: string | null;
  } | null;
}

// ---------------------------------------------------------------- SSE
export type AgentEventType =
  | "investigation_started"
  | "tool_started"
  | "tool_completed"
  | "tool_failed"
  | "agent_thinking"
  | "token"
  | "answer_replaced"
  | "evidence_found"
  | "investigation_completed"
  | "error"
  | "message_saved"
  | "memory_recalled"
  | "suggestions"
  | "agent_node"
  | "agent_result"
  | "done";

export interface AgentEvent<T = Record<string, unknown>> {
  type: AgentEventType;
  ts: string;
  seq: number;
  data: T;
}

export interface Job {
  id: string;
  name: string;
  job_type: string;
  interval_seconds: number;
  enabled: boolean;
  next_run_at: string;
  last_run_at: string | null;
  locked_by: string | null;
  locked_until: string | null;
}

export interface JobRun {
  id: string;
  job_id: string;
  worker_id: string;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  started_at: string;
  finished_at: string | null;
  result: Record<string, unknown>;
  error: string | null;
}

// ---------------------------------------------------------------- LLM izleme (LangSmith senkronu)
export type LlmRange = "24h" | "7d" | "30d";

export interface LlmAgg {
  calls: number;
  errors: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  p50_ms: number | null;
  p95_ms: number | null;
}

export interface LlmTrace {
  id: string;
  name: string;
  trigger: string | null;
  model: string | null;
  status: "success" | "error" | "pending";
  error: string | null;
  start_time: string;
  latency_ms: number | null;
  investigation_id: string | null;
  conversation_id: string | null;
  cost_usd: number;
  tokens: number;
  llm_calls: number;
  url: string | null;
}

export interface LlmCallError {
  id: string;
  trace_id: string;
  name: string;
  model: string | null;
  error: string | null;
  start_time: string;
  latency_ms: number | null;
  investigation_id: string | null;
  url: string | null;
}

export interface LlmObservability {
  range: LlmRange;
  start: string;
  end: string;
  bucket: string;
  sync: { last_ok_at: string | null; last_error: string | null; last_error_at: string | null; project: string | null };
  totals: LlmAgg & { p95_first_token_ms: number | null; traces: number; trace_errors: number; error_rate: number | null };
  by_model: (LlmAgg & { model: string })[];
  by_call: (LlmAgg & { name: string })[];
  by_trigger: { trigger: string; traces: number; errors: number; cost_usd: number; p95_ms: number | null }[];
  series: (LlmAgg & { t: string })[];
  top_cost: LlmTrace[];
  slowest: LlmTrace[];
  errors: LlmTrace[];
  llm_errors: LlmCallError[];
}

// ---------------------------------------------------------------- Agent Trace
export type TraceKind = "analysis" | "chat_turn" | "custom_agent";
export type TraceCapture = "complete" | "truncated" | "partial" | "failed" | "none";
export type TraceEventType =
  | "run_start" | "run_end" | "node_start" | "node_end" | "state_out" | "transition" | "routing" | "stream"
  | "llm_request" | "llm_provider_request" | "llm_response" | "parser_input" | "parser_output" | "validation_error"
  | "fallback" | "fn_call" | "explain_report" | "risk_calc";

export interface TraceRunRow {
  trace_id: string | null;
  run_id: string;
  kind: TraceKind;
  trigger: string | null;
  status: string;
  started_at: string;
  duration_ms: number | null;
  event_count: number;
  investigation_id: string | null;
  thread_id: string | null;
  parent_run_id: string | null;
  recorded: boolean;
  problems: number;
  truncated_count: number;
  /** Okunabilir başlık: danışma turunda soru, analizde investigation başlığı (maskeli). */
  title?: string | null;
  /** Bu run'ın içinde çalışan alt run'lar (danışma turunun analizi); listede ayrı satır olmazlar. */
  child_count?: number;
  child_run_ids?: string[];
  agent_id?: string | null;
  agent_version?: string | null;
  agent_mode?: string | null;
  /** Özel agent run'ında agent'ın adı (gömülü agent'ta boş). */
  agent_name?: string | null;
  /** Aynı danışmadaki (conversation) üst düzey run sayısı; listede oturum tek satırdır (ilk tur). */
  session_count?: number;
  /** Oturumdaki son run'ın başlangıcı. */
  session_last_at?: string | null;
  /** Çalıştırmanın ait olduğu danışma (Danışma ID bundan üretilir); danışma dışı run'larda boş. */
  conversation_id?: string | null;
}

/** Aynı danışmadaki bir tur (detay sayfasındaki oturum şeridi). */
export interface TraceSessionRun {
  trace_id: string;
  run_id: string;
  kind: TraceKind;
  trigger: string | null;
  status: string;
  started_at: string;
  duration_ms: number | null;
  title: string | null;
}

export interface TraceRun {
  trace_id: string | null;
  run_id: string;
  kind: TraceKind;
  graph?: string | null;
  trigger: string | null;
  status: string;
  recorded: boolean;
  investigation_id: string | null;
  conversation_id?: string | null;
  thread_id: string | null;
  parent_run_id?: string | null;
  platform_run_id?: string | null;
  attempt?: number;
  started_at: string;
  finished_at?: string | null;
  duration_ms: number | null;
  event_count?: number;
  truncated_count?: number;
  capture_errors?: number;
  lost_events?: number;
  error?: string | null;
  capture: TraceCapture;
  title?: string | null;
  agent_id?: string | null;
  agent_version?: string | null;
  agent_mode?: string | null;
  agent_name?: string | null;
  /** Özel agent: node kimliği → tasarımdaki etiket ve tür. */
  nodes?: Record<string, { label?: string | null; type?: string | null }>;
  /** Bu run'ın diğer gözlem sayfalarındaki kayıt sayıları; node anahtarı "" = node'a bağlı olmayan kayıt. */
  related?: TraceRelated;
}

export interface TraceRelated {
  guardrail: Record<string, { total: number; stopped: number; changed: number }>;
  memory: Record<string, number>;
  middleware: number;
  /** Node'un son memory retrieval kaydının kimliği. */
  retrieval?: Record<string, string>;
}

/** Alt run: olayları üst run'ın akışına yerleştirilir. */
export interface TraceChildRun extends TraceRun {
  events?: TraceEventMeta[];
}

export interface TraceEventMeta {
  event_id: string;
  sequence: number;
  ts: string;
  event_type: TraceEventType;
  node: string | null;
  node_exec_id: string | null;
  step: number | null;
  attempt: number | null;
  call_id: string | null;
  related_call_id: string | null;
  status: string | null;
  duration_ms: number | null;
  truncated: boolean;
  size_bytes: number;
  summary?: Record<string, unknown> | null;
}

export interface TraceEventFull extends Omit<TraceEventMeta, "summary"> {
  payload: Record<string, unknown>;
  followup?: { kind: "retry" | "fallback" | "none"; call_id?: string; attempt?: number; to?: string; event_id?: string; label?: string };
}

export interface TraceDetail {
  run: TraceRun;
  events: TraceEventMeta[];
  children: TraceChildRun[];
  parent: TraceRun | null;
  langsmith_url: string | null;
  /** Aynı danışmadaki tüm turlar, başlangıç sırasıyla (bu run dahil). */
  session?: TraceSessionRun[];
}

export interface Snapshot {
  captured: boolean;
  truncated: boolean;
  value: unknown;
  event_id: string | null;
}

export interface DiffChange {
  path: string;
  change: "added" | "removed" | "changed";
  old: unknown;
  new: unknown;
}

export interface NodeExec {
  node: string;
  node_exec_id: string;
  step: number;
  attempt: number;
  status: string;
  duration_ms: number | null;
  before: Snapshot;
  /** Analyze node'u: risk score'un girdileri ve o koşudaki ayarlar. Kayıt yoksa null. */
  risk_calc?: RiskCalcRecord | null;
  /** Guardrail'in bu node'da yaptıkları. Okunamadıysa null. */
  guardrails?: NodeGuardrails | null;
  /** Explain node'unun hazırladığı taslak rapor ve modele gönderilen payload. Kayıt yoksa null. */
  explain_report?: { report: unknown; llm_payload: unknown; sent_to_llm: boolean | null; event_id: string } | null;
  /** Node'un adıyla okuduğu üst düzey state alanları. Özellikten önceki run'larda null. */
  reads?: { keys: string[]; bulk: boolean } | null;
  update: Snapshot & { error?: { error_type: string; message: string } | null };
  after: Snapshot & { combined: boolean; step_node_exec_ids: string[] };
  diff: { available: boolean; changes: DiffChange[]; reason: string | null };
  transition_in: { from: string[]; from_exec_ids: string[]; routing: Record<string, unknown> | null; event_id: string } | null;
  transition_out: { to: string[]; routing: Record<string, { function: string; result: unknown }[]> | null; to_exec_ids: string[]; event_id: string } | null;
  events: Omit<TraceEventFull, "payload">[];
}

export interface TraceCall {
  call_id: string;
  events: TraceEventFull[];
  /** Aynı çağrının Context Windows kaydı (HTTP denemeleri, kapasite, bileşenler); yoksa null. */
  context_window?: import("@/features/contextwindows/api").CwCallDetail | null;
}

/** Bir node'daki tek guardrail değerlendirmesi (geçenler policy + aşama başına toplanmış satırdır). */
export interface NodeGuardrailRow {
  id: string;
  run_id: string | null;
  stage: string;
  phase: "before" | "during" | "after";
  policy_key: string;
  policy_name: string;
  category: string;
  decision: string;
  enforced: boolean;
  severity: string | null;
  reason: string | null;
  error: string | null;
  count: number;
  duration_ms: number | null;
  tool: string | null;
  model: string | null;
  matched?: unknown[];
  thresholds?: Record<string, unknown>;
  changed_fields?: string[];
  snapshot?: { before?: unknown; after?: unknown } | null;
}

export interface NodeGuardrails {
  items: NodeGuardrailRow[];
  checks: number;
  passed: number;
  changed: number;
  stopped: number;
  other: number;
}

/** Risk score hesabının girdileri (uygulama başına ölçülen değerler) ve koşuda geçerli ağırlık / eşik ayarları. */
export interface RiskCalcRecord {
  apps: Record<string, {
    latency_ratio: number | null; latency_source: string | null; latency_delta_ms: number | null; requests: number | null;
    error_rate: number | null; pool_ratio: number | null; db_conn_ratio: number | null; pool_timeouts: number | null;
    pool_pending_max: number | null; lock_waiters_avg: number | null; app_host_cpu: number | null;
  }> | null;
  config: {
    weights: Record<string, number>;
    bands: { low: number; medium: number; high: number };
    thresholds: Record<string, [number, number]>;
    min_score_coverage: number;
    latency_min_delta_ms: number;
  } | null;
  event_id: string;
}
