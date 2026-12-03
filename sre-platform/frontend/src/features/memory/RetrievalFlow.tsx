import type { ReactNode } from "react";
import { Link } from "react-router";
import type { RetrievalDetail } from "@/features/memory/api";
import { cn, fmtDuration, fmtNum } from "@/lib/utils";

/**
 * Bir retrieval kaydının adım adım akışı. Yalnız kayıtta bulunan değerler gösterilir; kayıtta olmayan bir adım
 * "kayıt yok" diye yazılır. Node'un kendi adımları (başlangıç ve bitiş) Agent Trace'te tutulur; burada bağlantı verilir.
 */
type St = "ok" | "skipped" | "error" | "pending" | "none";
const ST: Record<St, { label: string; cls: string }> = {
  ok: { label: "çalıştı", cls: "border-st-good text-st-good-ink" },
  skipped: { label: "atlandı", cls: "border-line-strong text-muted" },
  error: { label: "hata", cls: "border-st-critical text-st-critical" },
  pending: { label: "bekliyor", cls: "border-line-strong text-muted" },
  none: { label: "kayıt yok", cls: "border-line-strong text-muted" },
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown): string => (v == null || v === "" ? "—" : Array.isArray(v) ? (v.length ? v.join(", ") : "—") : String(v));

const SOURCE: Record<string, string> = {
  investigations: "İncelemeler", episodes: "Episode'lar", incidents: "Incident'lar", rca: "RCA raporları", runbooks: "Runbook'lar",
  known_issues: "Bilinen sorunlar", conversations: "Konuşma mesajları", semantic: "Semantic kayıtlar",
};

function Step({ n, title, st, dur, children }: { n: number; title: string; st: St; dur?: number | null; children?: ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0">
      <span aria-hidden className="absolute left-3 top-6 h-full w-px bg-line last:hidden" />
      <span className={cn("z-10 grid size-6 shrink-0 place-items-center rounded-full border bg-surface text-2xs tabular-nums", st === "ok" ? "border-line-strong text-ink" : ST[st].cls)}>{n}</span>
      <div className={cn("min-w-0 flex-1", (st === "skipped" || st === "none") && "opacity-70")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-ink">{title}</span>
          <span className={cn("rounded-sm border px-1 text-2xs", ST[st].cls)}>{ST[st].label}</span>
          {dur != null && <span className="text-2xs text-muted tabular-nums">{fmtDuration(dur)}</span>}
        </div>
        {children && <div className="mt-1 space-y-1 text-xs text-ink-2">{children}</div>}
      </div>
    </li>
  );
}

function Pair({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="w-36 shrink-0 text-muted">{k}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function RetrievalFlow({ d }: { d: RetrievalDetail }) {
  const stage = (name: string) => (d.stages ?? []).find((s) => s.stage === name);
  const st = (name: string): St => {
    const s = stage(name);
    return s ? ((s.status as St | undefined) ?? "ok") : "none";
  };
  const out = (name: string) => obj(stage(name)?.output);
  const q = { ...obj(d.query), ...out("query") };
  const ns = stage("namespace_filter");
  const requested = arr(obj(ns?.input).requested);
  const scope = arr(out("namespace_filter").scope);
  const removed = arr(out("namespace_filter").removed);
  const rules = arr(out("metadata_filter").rules).map(String);
  const threshold = Number(rules.map((r) => /≥\s*([\d.]+)/.exec(r)?.[1]).find(Boolean) ?? NaN);
  const search = stage("search");
  const searchSt = st("search");
  const counts = Object.entries(obj(out("search").counts)).filter(([, v]) => typeof v === "number") as [string, number][];
  const sql = arr(out("search").sql) as { sql: string; duration_ms?: number; rows?: number }[];
  const methods = Object.entries(obj(out("ranking").method));
  const sims = (arr(out("ranking").similarity) as { ref?: string; similarity?: number }[]).filter((x) => typeof x.similarity === "number");
  const excluded = (d.excluded ?? []) as Obj[];
  const selected = (d.selected ?? []) as Obj[];
  const bySource = selected.reduce<Record<string, Obj[]>>((m, r) => ((m[String(r.source ?? "diğer")] ??= []).push(r), m), {});
  const inj = obj(d.injection);
  const injSt: St = inj.status === "injected" ? "ok" : inj.status === "skipped" ? "skipped" : inj.status ? "pending" : st("context_injection") === "none" ? "none" : "pending";
  const gr = d.guardrail;
  const downstream: St = searchSt === "skipped" ? "skipped" : searchSt === "error" ? "skipped" : "ok";
  const isNode = d.node === "recall";
  const trace = d.run_id ? `/agent-trace/${encodeURIComponent(d.run_id)}` : null;
  let n = 0;

  return (
    <ol aria-label="adım adım akış" className="rounded-md border border-line p-3">
      {isNode && (
        <Step n={++n} title="recall node'u başlar" st="ok">
          <p>Kullanıcıya “geçmiş kayıtlar aranıyor” bilgisi gider; arama parametreleri state'ten kurulur.</p>
          {trace && <Link to={trace} className="text-accent-text hover:underline">Node'un giriş ve çıkış state'i: Agent Trace</Link>}
        </Step>
      )}
      <Step n={++n} title="Arama parametreleri" st={st("query") === "none" ? "ok" : st("query")}>
        {q.question != null && <Pair k="Soru">{txt(q.question)}</Pair>}
        <Pair k="Uygulamalar">{txt(q.apps)}</Pair>
        <Pair k="Mechanism">{txt(q.mechanism)}</Pair>
        <Pair k="Arama kelimeleri">{txt(q.terms)}</Pair>
        <Pair k="Zaman sınırı">{q.since_days ? `son ${txt(q.since_days)} gün` : "—"}</Pair>
        {q.exclude != null && <Pair k="Hariç tutulan">{txt(q.exclude)} (güncel inceleme)</Pair>}
        <Pair k="Top K">{txt(d.top_k)}</Pair>
      </Step>
      <Step n={++n} title="Namespace filter: Settings kapsamı daraltır" st={st("namespace_filter")}>
        <Pair k="İstenen">{requested.length ? requested.map((k) => SOURCE[String(k)] ?? String(k)).join(", ") : txt(d.namespaces)}</Pair>
        <Pair k="İzin verilen">{scope.length ? scope.map((k) => SOURCE[String(k)] ?? String(k)).join(", ") : ns ? "hiçbiri" : "—"}</Pair>
        {removed.length > 0 && (
          <Pair k="Çıkarılan">
            <span className="text-st-critical">{removed.map((k) => SOURCE[String(k)] ?? String(k)).join(", ")}</span> — {txt(out("namespace_filter").reason)}
          </Pair>
        )}
        <Pair k="Memory türleri">{txt(d.memory_types)}</Pair>
      </Step>
      <Step n={++n} title="Metadata filter: sabit kurallar" st={st("metadata_filter")}>
        {rules.length > 0 && (
          <ul className="list-disc pl-4">
            {rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </Step>
      <Step n={++n} title="Search: kaynaklar sırayla aranır" st={searchSt} dur={search?.duration_ms}>
        {searchSt === "skipped" && <p>{txt(out("search").reason)}. Arama yapılmadı; sonraki adımlar çalışmadı.</p>}
        {searchSt === "error" && <p className="text-st-critical">Veritabanı araması hata verdi: {txt(out("search").error)}</p>}
        {counts.length > 0 && (
          <table className="w-full max-w-md text-left">
            <tbody>
              {counts.map(([k, v]) => (
                <tr key={k} className="border-t border-line first:border-0">
                  <td className="py-0.5 pr-3">{SOURCE[k] ?? k}</td>
                  <td className="py-0.5 text-right tabular-nums">{v} kayıt</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {searchSt === "ok" && counts.every(([, v]) => !v) && <p>Hiçbir kaynakta eşleşen kayıt bulunamadı.</p>}
        {sql.length > 0 && (
          <details>
            <summary className="cursor-pointer text-accent-text hover:underline">
              Gönderilen {sql.length} SQL komutu ({fmtDuration(sql.reduce((t, x) => t + (x.duration_ms ?? 0), 0))})
            </summary>
            <ol className="mt-1 space-y-1">
              {sql.map((x, i) => (
                <li key={i} className="rounded border border-line">
                  <div className="flex gap-3 border-b border-line px-2 py-0.5 text-2xs text-muted">
                    <span>#{i + 1}</span>
                    {x.duration_ms != null && <span>{fmtDuration(x.duration_ms)}</span>}
                    {x.rows != null && <span>{x.rows} satır</span>}
                  </div>
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words px-2 py-1 font-mono text-2xs">{x.sql}</pre>
                </li>
              ))}
            </ol>
          </details>
        )}
      </Step>
      <Step n={++n} title="Ranking: sıralama" st={st("ranking") === "none" ? (downstream === "ok" ? "none" : "skipped") : st("ranking")}>
        {methods.map(([k, v]) => (
          <Pair key={k} k={SOURCE[k] ?? k}>{String(v)}</Pair>
        ))}
        {sims.length > 0 && (
          <div className="max-w-md space-y-0.5 pt-1" aria-label="episode benzerlik skorları">
            {sims.map((x) => (
              <div key={x.ref} className="flex items-center gap-2">
                <span className="w-28 shrink-0 truncate font-mono text-2xs" title={x.ref}>{x.ref}</span>
                <span className="relative h-2 flex-1 rounded-sm bg-surface-3">
                  <span className="absolute inset-y-0 left-0 rounded-sm bg-accent" style={{ width: `${Math.min(100, (x.similarity ?? 0) * 100)}%` }} />
                  {Number.isFinite(threshold) && <span className="absolute inset-y-[-2px] w-px bg-ink" style={{ left: `${threshold * 100}%` }} title={`eşik ${threshold}`} />}
                </span>
                <span className="w-10 text-right tabular-nums">{fmtNum(x.similarity, 2)}</span>
              </div>
            ))}
            {Number.isFinite(threshold) && <p className="text-2xs text-muted">Dikey çizgi: similarity eşiği ({threshold}). Altında kalan episode dönmez.</p>}
          </div>
        )}
        {stage("ranking") && <Pair k="Reranking">{txt(out("ranking").reranking)}</Pair>}
      </Step>
      <Step n={++n} title="Validation: dışlanan kayıtlar" st={st("validation") === "none" ? (downstream === "ok" ? "none" : "skipped") : st("validation")}>
        {stage("validation") && excluded.length === 0 && <p>Dışlanan kayıt yok.</p>}
        {excluded.map((x, i) => (
          <Pair key={i} k={txt(x.ref)}>
            {x.title ? `${txt(x.title)} — ` : ""}
            <span className="text-st-critical">{txt(x.reason)}</span>
          </Pair>
        ))}
      </Step>
      <Step n={++n} title="Guardrails: memory_read" st={downstream !== "ok" ? "skipped" : gr && gr.evaluations > 0 ? (gr.violations.length ? "error" : "ok") : "none"}>
        {gr && gr.evaluations > 0 ? (
          <>
            <Pair k="Değerlendirme">
              {gr.evaluations} ({Object.entries(gr.by_decision).map(([k, v]) => `${k} ${v}`).join(", ")})
            </Pair>
            <Pair k="Policy'ler">{txt(gr.policies)}</Pair>
            {gr.violations.map((v, i) => (
              <Pair key={i} k={v.policy_key}>
                <span className="text-st-critical">{v.decision}</span> · {v.count} kez{v.reason ? ` — ${v.reason}` : ""}
              </Pair>
            ))}
            {d.run_id && <Link to={`/guardrails?tab=logs&run_id=${encodeURIComponent(d.run_id)}`} className="text-accent-text hover:underline">Guardrails kaydını aç</Link>}
          </>
        ) : (
          downstream === "ok" && <p>Bu run için memory_read değerlendirmesi kaydedilmemiş.</p>
        )}
      </Step>
      <Step n={++n} title={`Seçilen kayıtlar: ${selected.length}`} st={downstream !== "ok" ? "skipped" : "ok"}>
        {downstream === "ok" && selected.length === 0 && <p>Bağlama aktarılacak kayıt yok; yanıt geçmiş kayıt olmadan yazılır.</p>}
        {Object.entries(bySource).map(([k, rows]) => (
          <details key={k}>
            <summary className="cursor-pointer">
              {SOURCE[k] ?? k}: {rows.length}
            </summary>
            <ul className="mt-0.5 space-y-0.5 pl-4">
              {rows.map((r, i) => (
                <li key={i} className="break-words">
                  <span className="font-mono text-2xs text-muted">{txt(r.ref)}</span> {txt(r.title)}
                  {typeof r.similarity === "number" && <span className="text-muted"> · similarity {fmtNum(r.similarity, 2)}</span>}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </Step>
      <Step n={++n} title="Context injection: kayıtlar prompt'a girer" st={downstream !== "ok" ? "skipped" : injSt}>
        {injSt === "pending" && <p>Model isteği henüz hazırlanmadı ya da bu run model çağırmadı.</p>}
        {inj.status != null && (
          <>
            <Pair k="Durum">{txt(inj.status)}{inj.reason ? ` — ${txt(inj.reason)}` : ""}</Pair>
            <Pair k="Aktarılan kayıt">{arr(inj.injected_refs).length}</Pair>
            <Pair k="Token (tahmini)">{txt(inj.token_estimate)}</Pair>
            {arr(inj.truncated).length > 0 && <Pair k="Bütçe nedeniyle kırpılan">{arr(inj.truncated).length} kayıt</Pair>}
            <Pair k="Model / görev">{txt(inj.model)} · {txt(inj.llm_task)}</Pair>
            <Pair k="Prompt bölümü">{txt(inj.section)} — {txt(inj.prompt_part)}</Pair>
            {d.run_id && <Link to={`/context-windows?run_id=${encodeURIComponent(d.run_id)}`} className="text-accent-text hover:underline">Modele giden context'i aç</Link>}
          </>
        )}
      </Step>
      {isNode && (
        <Step n={++n} title="recall node'u biter" st="ok" dur={d.duration_ms}>
          <p>Sonuç state'in memory alanına yazılır, kullanıcıya kayıt sayıları gider ve akış respond node'una geçer.</p>
          {trace && <Link to={trace} className="text-accent-text hover:underline">Sonraki node: Agent Trace</Link>}
        </Step>
      )}
    </ol>
  );
}
