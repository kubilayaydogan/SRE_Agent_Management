/* LLM çağrısının özeti: kayıtlı olaylardan (llm_request / llm_provider_request / llm_response) ve varsa aynı çağrının
   Context Windows kaydından türetilir. Kayıtta olmayan değer hesaplanmaz, "—" yazılır. */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { MetricStrip, StatTile } from "@/components/StatTile";
import { Mono } from "@/components/ui/primitives";
import { Notice } from "@/components/ui/states";
import type { CwCallDetail } from "@/features/contextwindows/api";
import { cn, fmtDuration, fmtNum } from "@/lib/utils";
import type { TraceEventFull } from "@/types/api";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

const FINISH_TR: Record<string, string> = {
  end_turn: "model yanıtı kendisi bitirdi",
  max_tokens: "çıktı sınırına ulaşıldı; yanıt yarıda kesildi",
  stop_sequence: "tanımlı durdurma dizisi üretildi",
  tool_use: "model tool çağrısı istedi",
  refusal: "model yanıt vermeyi reddetti",
  pause_turn: "uzun işlem duraklatıldı; devam ettirilebilir",
  model_context_window_exceeded: "context window doldu",
};

export interface RoleShare {
  role: string;
  count: number;
  chars: number;
}

export interface CallFacts {
  task: string | null;
  node: string | null;
  attempt: number | null;
  provider: string | null;
  model: string | null;
  servedModel: string | null;
  /** Sağlayıcı isteği başka bir modelle yanıtladı (sunucu tarafı fallback). */
  fallback: boolean;
  messageId: string | null;
  requestId: string | null;
  httpStatus: number | null;
  status: "ok" | "error" | "running";
  streamed: boolean;
  durationMs: number | null;
  firstTokenMs: number | null;
  /** İlk token'dan sonraki üretim süresi (streaming) ya da toplam süre. */
  generationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  thinkingTokens: number | null;
  cacheRead: number | null;
  cacheCreation: number | null;
  tokensPerSec: number | null;
  maxTokens: number | null;
  /** Çıktının max_tokens sınırına oranı (0–1). */
  maxTokensUse: number | null;
  finishReason: string | null;
  finishText: string | null;
  effort: string | null;
  temperature: number | null;
  topP: number | null;
  topK: number | null;
  timeoutS: number | null;
  maxRetries: number | null;
  fallbacks: string | null;
  betas: string[];
  schemaName: string | null;
  serviceTier: string | null;
  inferenceGeo: string | null;
  speed: string | null;
  chunks: number | null;
  chunksDropped: number;
  roles: RoleShare[];
  error: { type: string | null; message: string | null; code: number | null; requestId: string | null } | null;
}

function textLen(content: unknown): number {
  if (typeof content === "string") return content.length;
  if (Array.isArray(content)) return content.reduce((a: number, b) => a + (typeof b === "string" ? b.length : textLen(obj(b).text ?? obj(b).thinking ?? "")), 0);
  return 0;
}

/** Kayıtlı olaylardan çağrının ölçülebilir özelliklerini çıkarır. */
export function callFacts(events: TraceEventFull[], cw?: CwCallDetail | null): CallFacts {
  const by = (t: string) => events.find((e) => e.event_type === t);
  const req = by("llm_request");
  const preq = by("llm_provider_request");
  const resp = by("llm_response");
  const rq = obj(req?.payload);
  const params = obj(rq.params);
  const pp = obj(obj(preq?.payload).payload);
  const rp = obj(resp?.payload);
  const usage = obj(rp.usage);
  const prov = obj(rp.provider_response);
  const start = obj(obj(rp.stream_envelope).message_start);
  const meta = obj(obj(rp.message).response_metadata);
  const provUsage = { ...obj(meta.usage), ...obj(start.usage), ...obj(prov.usage) };
  const timing = obj(rp.stream_timing);
  const chunkList = Array.isArray(rp.chunks) ? (rp.chunks as Obj[]) : [];

  const model = str(rq.model) ?? str(pp.model) ?? cw?.model ?? null;
  const servedModel = str(prov.model) ?? str(start.model) ?? str(meta.model) ?? str(meta.model_name) ?? cw?.served_model ?? null;
  const durationMs = n(resp?.duration_ms) ?? cw?.duration_ms ?? null;
  const streamed = rp.streamed === true || obj(preq?.payload).streaming === true || !!cw?.streaming;
  const firstTokenMs =
    n(timing.first_token_ms) ?? n(chunkList.find((c) => typeof c.text === "string" && c.text !== "")?.t_ms) ?? n(timing.first_chunk_ms) ?? (streamed ? n(cw?.stream?.first_chunk_ms) : null);
  const outputTokens = n(usage.output_tokens) ?? cw?.output_tokens ?? null;
  const generationMs = durationMs === null ? null : firstTokenMs !== null ? Math.max(durationMs - firstTokenMs, 0) : durationMs;
  const outCfg = { ...obj(params.output_config), ...obj(pp.output_config) };
  const maxTokens = n(pp.max_tokens) ?? n(params.max_tokens) ?? cw?.reserved_output ?? null;
  const so = obj(rq.structured_output);
  const schema = obj(so.schema ?? obj(outCfg.format).schema);
  const finishReason = str(rp.finish_reason) ?? str(prov.stop_reason) ?? str(obj(obj(obj(rp.stream_envelope).message_delta).delta).stop_reason) ?? cw?.stop_reason ?? null;

  const roles = new Map<string, RoleShare>();
  for (const m of Array.isArray(rq.messages) ? (rq.messages as unknown[]) : []) {
    const o = obj(m);
    const role = String(o.role ?? o.type ?? "mesaj");
    const r = roles.get(role) ?? { role, count: 0, chars: 0 };
    r.count++;
    r.chars += textLen(o.content);
    roles.set(role, r);
  }

  const err = obj(rp.error);
  const errMsg = str(err.message) ?? cw?.error_message ?? null;
  const failed = resp?.status === "error" || !!str(err.error_type);
  return {
    task: str(rq.task) ?? str(rp.task) ?? cw?.task ?? null,
    node: req?.node ?? resp?.node ?? cw?.node ?? null,
    attempt: req?.attempt ?? resp?.attempt ?? null,
    provider: str(rq.provider) ?? str(meta.model_provider) ?? cw?.provider ?? null,
    model,
    servedModel,
    fallback: !!model && !!servedModel && model !== servedModel,
    messageId: str(prov.id) ?? str(start.id) ?? str(meta.id),
    requestId: cw?.request_id ?? (errMsg?.match(/req_[A-Za-z0-9]+/)?.[0] ?? null),
    httpStatus: cw?.http_status ?? null,
    status: !resp ? "running" : failed ? "error" : "ok",
    streamed,
    durationMs,
    firstTokenMs,
    generationMs,
    inputTokens: n(usage.input_tokens) ?? cw?.input_tokens ?? null,
    outputTokens,
    thinkingTokens: n(obj(usage.output_token_details).reasoning) ?? n(obj(provUsage.output_tokens_details).thinking_tokens) ?? cw?.reasoning_tokens ?? null,
    cacheRead: n(obj(usage.input_token_details).cache_read) ?? n(provUsage.cache_read_input_tokens) ?? cw?.cache_read_tokens ?? null,
    cacheCreation: n(obj(usage.input_token_details).cache_creation) ?? n(provUsage.cache_creation_input_tokens) ?? cw?.cache_creation_tokens ?? null,
    tokensPerSec: outputTokens && generationMs && generationMs > 0 ? outputTokens / (generationMs / 1000) : null,
    maxTokens,
    maxTokensUse: outputTokens !== null && maxTokens ? outputTokens / maxTokens : null,
    finishReason,
    finishText: finishReason ? (FINISH_TR[finishReason] ?? null) : null,
    effort: str(outCfg.effort),
    temperature: n(pp.temperature) ?? n(params.temperature),
    topP: n(pp.top_p) ?? n(params.top_p),
    topK: n(pp.top_k) ?? n(params.top_k),
    timeoutS: n(params.default_request_timeout),
    maxRetries: n(params.max_retries),
    fallbacks: str(pp.fallbacks) ?? str(obj(params.model_kwargs).fallbacks),
    betas: Array.isArray(pp.betas) ? (pp.betas as unknown[]).map(String) : [],
    schemaName: str(schema.title),
    serviceTier: str(provUsage.service_tier),
    inferenceGeo: str(provUsage.inference_geo),
    speed: str(provUsage.speed),
    chunks: n(timing.chunks) ?? (chunkList.length ? chunkList.length + (n(rp.chunks_dropped) ?? 0) : null),
    chunksDropped: n(rp.chunks_dropped) ?? 0,
    roles: [...roles.values()],
    error: failed
      ? { type: str(err.error_type) ?? cw?.error_code ?? null, message: errMsg, code: n(Number(errMsg?.match(/Error code: (\d{3})/)?.[1])) ?? cw?.http_status ?? null, requestId: errMsg?.match(/req_[A-Za-z0-9]+/)?.[0] ?? cw?.request_id ?? null }
      : null,
  };
}

const ROLE_TR: Record<string, string> = { system: "System", human: "Kullanıcı", user: "Kullanıcı", ai: "Assistant", assistant: "Assistant", tool: "Tool" };
const tok = (v: number | null) => (v === null ? "—" : v.toLocaleString("tr-TR"));
const pct = (v: number | null | undefined) => (v == null ? "—" : `%${fmtNum(v * 100, v < 0.1 ? 1 : 0)}`);

function KV({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <section className="min-w-0 rounded-md border border-line" aria-label={title}>
      <h3 className="border-b border-line bg-surface-2 px-2 py-1 text-2xs font-medium text-ink-2">{title}</h3>
      <dl className="grid grid-cols-[9rem_1fr] gap-x-2 gap-y-0.5 p-2 text-xs">
        {shown.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Bar({ parts, label }: { parts: { key: string; value: number; cls: string; text: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return null;
  return (
    <div role="img" aria-label={label}>
      <div className="flex h-2.5 overflow-hidden rounded-sm bg-surface-3">
        {parts.map((p) => (
          <div key={p.key} className={p.cls} style={{ width: `${(p.value / total) * 100}%` }} title={p.text} />
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-2xs text-muted">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1">
            <span className={cn("inline-block size-2 rounded-sm", p.cls)} />
            {p.text}
          </span>
        ))}
      </div>
    </div>
  );
}

const CW_STATUS_TR: Record<string, string> = { ok: "başarılı", error: "hata", retried: "retry edildi", context_limit: "context limiti", cancelled: "iptal" };

export function CallSummary({ events, cw }: { events: TraceEventFull[]; cw?: CwCallDetail | null }) {
  const f = callFacts(events, cw);
  const visibleOut = f.outputTokens !== null && f.thinkingTokens !== null ? Math.max(f.outputTokens - f.thinkingTokens, 0) : null;
  const totalChars = f.roles.reduce((a, r) => a + r.chars, 0);
  const comps = (cw?.components ?? []).filter((c) => c.tokens);
  const compTotal = comps.reduce((a, c) => a + (c.tokens ?? 0), 0);
  const nearLimit = f.maxTokensUse !== null && f.maxTokensUse >= 0.9;
  return (
    <div className="space-y-3">
      {f.error && (
        <Notice tone="critical">
          <div className="min-w-0">
            <span className="font-medium">{f.error.type ?? "Hata"}</span>
            {f.error.code ? ` · HTTP ${f.error.code}` : ""}
            {f.error.requestId ? (
              <>
                {" · "}
                <Mono>{f.error.requestId}</Mono>
              </>
            ) : null}
            {f.error.message && <div className="mt-1 break-words">{f.error.message}</div>}
          </div>
        </Notice>
      )}
      {f.fallback && (
        <Notice tone="warning">
          <div>
            İstenen model <Mono>{f.model}</Mono>, yanıtlayan model <Mono>{f.servedModel}</Mono>: sağlayıcı isteği başka bir modelle yanıtladı (fallback).
          </div>
        </Notice>
      )}
      {f.finishReason === "max_tokens" && <Notice tone="warning">Yanıt çıktı sınırına (max_tokens) takıldı ve yarıda kesildi.</Notice>}
      <MetricStrip className="grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile label="Süre" value={f.durationMs === null ? "—" : fmtDuration(f.durationMs)} missing={f.durationMs === null} sub={f.status === "running" ? "çağrı sürüyor" : f.streamed ? "streaming" : "tek yanıt"} />
        <StatTile
          label="İlk token"
          value={f.firstTokenMs === null ? "—" : fmtDuration(f.firstTokenMs)}
          missing={f.firstTokenMs === null}
          sub={f.firstTokenMs === null ? (f.streamed ? "kaydedilmedi" : "streaming değil; ölçülmez") : f.durationMs ? `sürenin ${pct(f.firstTokenMs / f.durationMs)}'i beklemede` : undefined}
        />
        <StatTile label="Girdi token" value={tok(f.inputTokens)} missing={f.inputTokens === null} sub={f.cacheRead || f.cacheCreation ? `cache okuma ${tok(f.cacheRead)} · yazma ${tok(f.cacheCreation)}` : "cache kullanılmadı"} />
        <StatTile label="Çıktı token" value={tok(f.outputTokens)} missing={f.outputTokens === null} sub={f.thinkingTokens !== null ? `düşünme ${tok(f.thinkingTokens)} · yanıt ${tok(visibleOut)}` : undefined} />
        <StatTile label="Çıktı hızı" value={f.tokensPerSec === null ? "—" : fmtNum(f.tokensPerSec, 1)} unit="token/sn" missing={f.tokensPerSec === null} sub={f.firstTokenMs !== null ? "ilk token'dan sonra" : "toplam süreye göre"} />
        <StatTile
          label="Context doluluğu"
          value={pct(cw?.actual_fill ?? cw?.planned_fill)}
          missing={(cw?.actual_fill ?? cw?.planned_fill) == null}
          sub={cw?.capacity ? `kapasite ${tok(cw.capacity)} token` : "Context Windows kaydı yok"}
        />
      </MetricStrip>

      {f.firstTokenMs !== null && f.durationMs !== null && (
        <Bar
          label="çağrı süresinin dağılımı"
          parts={[
            { key: "wait", value: f.firstTokenMs, cls: "bg-st-warning/60", text: `ilk token'a kadar bekleme ${fmtDuration(f.firstTokenMs)}` },
            { key: "gen", value: Math.max(f.durationMs - f.firstTokenMs, 0), cls: "bg-accent/70", text: `yanıt üretimi ${fmtDuration(Math.max(f.durationMs - f.firstTokenMs, 0))}` },
          ]}
        />
      )}
      {f.outputTokens !== null && f.thinkingTokens !== null && f.outputTokens > 0 && (
        <Bar
          label="çıktı token dağılımı"
          parts={[
            { key: "think", value: f.thinkingTokens, cls: "bg-st-warning/60", text: `düşünme ${tok(f.thinkingTokens)} token (${pct(f.thinkingTokens / f.outputTokens)})` },
            { key: "ans", value: visibleOut ?? 0, cls: "bg-st-good/60", text: `yanıt ${tok(visibleOut)} token` },
          ]}
        />
      )}

      <div className="grid gap-3 xl:grid-cols-2">
        <KV
          title="Çağrı"
          rows={[
            ["Görev", f.task && <Mono>{f.task}</Mono>],
            ["Node", f.node && <Mono>{f.node}</Mono>],
            ["Deneme", f.attempt !== null ? `#${f.attempt}` : null],
            ["Sağlayıcı", f.provider],
            ["İstenen model", f.model && <Mono>{f.model}</Mono>],
            ["Yanıtlayan model", f.servedModel ? <Mono>{f.servedModel}</Mono> : "kaydedilmedi"],
            ["Yanıt biçimi", f.streamed ? `streaming${f.chunks !== null ? ` · ${tok(f.chunks)} chunk` : ""}` : "tek yanıt"],
            ["Bitiş nedeni", f.finishReason && (
              <>
                <Mono>{f.finishReason}</Mono>
                {f.finishText && <span className="text-muted"> — {f.finishText}</span>}
              </>
            )],
            ["HTTP durumu", f.httpStatus !== null ? String(f.httpStatus) : null],
            ["Message id", f.messageId && <Mono>{f.messageId}</Mono>],
            ["Request id", f.requestId && <Mono>{f.requestId}</Mono>],
            ["Service tier", [f.serviceTier, f.inferenceGeo, f.speed].filter(Boolean).join(" · ") || null],
          ]}
        />
        <KV
          title="Parametreler"
          rows={[
            ["max_tokens", f.maxTokens !== null && (
              <span className={cn(nearLimit && "text-st-warning-ink")}>
                {tok(f.maxTokens)}
                {f.maxTokensUse !== null && <span className="text-muted"> — çıktı sınırın {pct(f.maxTokensUse)}'ini kullandı</span>}
              </span>
            )],
            ["effort", f.effort],
            ["temperature", f.temperature !== null ? String(f.temperature) : "gönderilmedi (sağlayıcı varsayılanı)"],
            ["top_p / top_k", f.topP !== null || f.topK !== null ? `${f.topP ?? "—"} / ${f.topK ?? "—"}` : null],
            ["Timeout", f.timeoutS !== null ? `${fmtNum(f.timeoutS)} sn` : null],
            ["SDK retry", f.maxRetries !== null ? `en çok ${f.maxRetries}` : null],
            ["Fallback", f.fallbacks],
            ["Beta başlıkları", f.betas.length ? f.betas.join(", ") : null],
            ["Yapılandırılmış çıktı", f.schemaName ? <Mono>{f.schemaName}</Mono> : "yok (serbest metin)"],
          ]}
        />
      </div>

      {comps.length > 0 ? (
        <section aria-label="istek bileşimi">
          <h3 className="mb-1 text-xs font-medium text-ink-2">İstek neyle doldu (token)</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Bileşen</th>
                <th className="num">Token</th>
                <th className="num">Payı</th>
                <th>Ölçüm</th>
              </tr>
            </thead>
            <tbody>
              {comps.map((c) => (
                <tr key={c.key}>
                  <td className="text-xs">{c.label}</td>
                  <td className="num text-xs">{tok(c.tokens)}</td>
                  <td className="num text-xs text-muted">{compTotal ? pct((c.tokens ?? 0) / compTotal) : "—"}</td>
                  <td className="text-xs text-muted">{c.method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        f.roles.length > 0 && (
          <section aria-label="istek bileşimi">
            <h3 className="mb-1 text-xs font-medium text-ink-2">İstek neyle doldu (karakter)</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rol</th>
                  <th className="num">Mesaj</th>
                  <th className="num">Karakter</th>
                  <th className="num">Payı</th>
                </tr>
              </thead>
              <tbody>
                {f.roles.map((r) => (
                  <tr key={r.role}>
                    <td className="text-xs">{ROLE_TR[r.role] ?? r.role}</td>
                    <td className="num text-xs">{r.count}</td>
                    <td className="num text-xs">{tok(r.chars)}</td>
                    <td className="num text-xs text-muted">{totalChars ? pct(r.chars / totalChars) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )
      )}

      {cw && cw.attempts.length > 1 && (
        <section aria-label="HTTP denemeleri">
          <h3 className="mb-1 text-xs font-medium text-ink-2">Sağlayıcıya giden HTTP denemeleri ({cw.attempts.length})</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Deneme</th>
                <th>Sonuç</th>
                <th>Hata kodu</th>
                <th className="num">Süre</th>
                <th className="num">Girdi / çıktı token</th>
              </tr>
            </thead>
            <tbody>
              {cw.attempts.map((a) => (
                <tr key={a.call_id}>
                  <td className="text-xs">#{a.attempt_no + 1}</td>
                  <td className={cn("text-xs", a.status !== "ok" && "text-st-critical-ink")}>{CW_STATUS_TR[a.status] ?? a.status}</td>
                  <td className="text-xs">{a.error_code ?? "—"}</td>
                  <td className="num text-xs">{a.duration_ms === null ? "—" : fmtDuration(a.duration_ms)}</td>
                  <td className="num text-xs">{a.input_tokens === null && a.output_tokens === null ? "—" : `${tok(a.input_tokens)} / ${tok(a.output_tokens)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {cw && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span className="text-muted">İlgili kayıtlar:</span>
          <Link className="text-accent-text hover:underline" to={`/context-windows?call=${encodeURIComponent(cw.call_id)}`}>
            Context Windows kaydı
          </Link>
          {cw.links.middleware_timeline && (
            <Link className="text-accent-text hover:underline" to={cw.links.middleware_timeline}>
              Middleware zaman çizelgesi
            </Link>
          )}
          {cw.match === "time" && <span className="text-muted">(Context Windows kaydı çağrı kimliğiyle değil, zaman aralığıyla eşlendi)</span>}
        </div>
      )}
    </div>
  );
}

/** Yapılandırılmış çıktı şemasının alanları: ad, tip, zorunluluk, açıklama. */
export function SchemaTable({ schema }: { schema: unknown }) {
  const s = obj(schema);
  const props = obj(s.properties);
  const required = new Set(Array.isArray(s.required) ? (s.required as unknown[]).map(String) : []);
  const keys = Object.keys(props);
  if (!keys.length) return <div className="text-xs text-muted">Şemada alan tanımı yok.</div>;
  const typeOf = (p: Obj): string => {
    if (Array.isArray(p.enum)) return `enum (${p.enum.length})`;
    if (Array.isArray(p.anyOf)) return (p.anyOf as unknown[]).map((x) => typeOf(obj(x))).join(" | ");
    if (p.type === "array") return `${typeOf(obj(p.items))}[]`;
    return str(p.type) ?? (str(p.$ref)?.split("/").pop() ?? "—");
  };
  return (
    <table className="data-table" aria-label="şema alanları">
      <thead>
        <tr>
          <th>Alan</th>
          <th>Tip</th>
          <th>Zorunlu</th>
          <th>Açıklama</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => {
          const p = obj(props[k]);
          const en = Array.isArray(p.enum) ? (p.enum as unknown[]) : (obj((Array.isArray(p.anyOf) ? (p.anyOf as unknown[]) : []).find((x) => Array.isArray(obj(x).enum))).enum as unknown[] | undefined);
          return (
            <tr key={k}>
              <td className="font-mono text-xs">{k}</td>
              <td className="text-xs">{typeOf(p)}</td>
              <td className="text-xs">{required.has(k) ? "evet" : "hayır"}</td>
              <td className="text-xs text-ink-2">
                {str(p.description) ?? "—"}
                {en && <div className="mt-0.5 font-mono text-2xs text-muted">{en.map(String).join(" · ")}</div>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
