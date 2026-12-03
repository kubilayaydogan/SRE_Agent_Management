/* Agent Evaluation: doğru cevabı bilinen senaryolarda agent'ın isabeti. Çalıştırma çevrimdışıdır (MCP ve LLM yok). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { AppTag } from "@/components/badges";
import { TableWrap } from "@/components/table";
import { Button, Card, Segmented } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Notice, Page, PageHeader, TableSkeleton } from "@/components/ui/states";
import { errorToast } from "@/hooks/queries";
import { mechanismLabel } from "@/lib/steps";
import { cn, fmtDuration, fmtTime } from "@/lib/utils";
import { api } from "@/services/api";

export interface EvalRow {
  case: string;
  passed: boolean;
  fails: string[];
  duration_ms: number;
  score: number | null;
  band: string | null;
  primary: string | null;
  confidence: string | null;
  sources: string[];
  affected: string[];
  impacted: string[];
  mechanisms: string[];
  coverage: string | null;
  expected: {
    has_primary: boolean;
    primary: string | null;
    primary_any: string[] | null;
    sources: string[];
    affected: string[];
    mechanisms: string[];
    not_mechanisms: string[];
    impacted: string[];
    not_impacted: string[];
    min_score: number | null;
    max_score: number | null;
  };
}
export interface EvalRunSummary {
  id: string;
  kind: string;
  started_at: string;
  duration_ms: number;
  started_by: string | null;
  total: number;
  passed: number;
  failed_cases: string[];
}
export interface EvalRun extends Omit<EvalRunSummary, "failed_cases"> {
  rows: EvalRow[];
}
interface EvalList {
  available: boolean;
  runs: EvalRunSummary[];
  latest: EvalRun | null;
}

const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
const none = <span className="text-muted">—</span>;

function Apps({ list }: { list: string[] }) {
  if (!list.length) return none;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.map((a) => (
        <AppTag key={a} id={a} />
      ))}
    </span>
  );
}

/** Senaryoda agent'tan beklenen sonuç (etiket). */
function Expected({ e }: { e: EvalRow["expected"] }) {
  const main = e.has_primary
    ? e.primary
      ? mechanismLabel(e.primary)
      : "sorun yok (problem bulunmamalı)"
    : e.primary_any?.length
      ? e.primary_any.map(mechanismLabel).join(" ya da ")
      : e.mechanisms.length
        ? e.mechanisms.map(mechanismLabel).join(" + ")
        : e.not_mechanisms.length
          ? "yanlış alarm vermemeli"
          : "etki tespiti";
  return (
    <div>
      <div className="text-ink">{main}</div>
      {e.sources.length > 0 && <div className="mt-0.5"><Apps list={e.sources} /></div>}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Card className="px-3 py-2">
      <div className="text-2xs text-muted">{label}</div>
      <div className={cn("text-xl font-semibold tabular-nums text-ink", tone)}>{value}</div>
      {sub && <div className="text-2xs text-muted">{sub}</div>}
    </Card>
  );
}

export default function EvaluationPage() {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [only, setOnly] = useState<"all" | "failed">("all");
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["evaluations"], queryFn: () => api.get<EvalList>("/evaluations") });
  const one = useQuery({ queryKey: ["evaluation", picked], queryFn: () => api.get<EvalRun>(`/evaluations/${picked}`), enabled: !!picked });
  const run = useMutation({
    mutationFn: () => api.post<EvalRun>("/evaluations/run", {}),
    onSuccess: (r) => {
      setPicked(null);
      qc.invalidateQueries({ queryKey: ["evaluations"] });
      (r.passed === r.total ? toast.success : toast.warning)(`Değerlendirme bitti: ${r.passed}/${r.total} senaryo doğru`, { description: fmtDuration(r.duration_ms) });
    },
    onError: errorToast,
  });

  const cur = picked ? one.data : list.data?.latest;
  const rows = (cur?.rows ?? []).filter((r) => only === "all" || !r.passed);
  const failed = cur ? cur.total - cur.passed : 0;

  return (
    <Page>
      <PageHeader
        title="Agent Evaluation"
        description="Doğru cevabı bilinen senaryolarda agent'ın isabeti. Bir kural ya da eşik değiştiğinde yeniden çalıştırılır; isabet düşerse değişiklik geri alınır."
        actions={
          <Button variant="primary" loading={run.isPending} disabled={list.data ? !list.data.available : true} onClick={() => run.mutate()}>
            {run.isPending ? "Çalışıyor…" : "Değerlendirmeyi çalıştır"}
          </Button>
        }
      />
      <Notice tone="info" className="mb-3">
        Her senaryo agent'a yalnız telemetry verir; beklenen sonuç agent'a hiçbir aşamada verilmez, yalnız sonuç karşılaştırılırken okunur. Çalıştırma çevrimdışıdır: Dynatrace ve LLM çağrılmaz, çünkü risk
        score ve Root Cause hipotezini kurallar üretir. Analiz graph'ının tamamı (plan → collect → analyze → extra_evidence → explain → finalize) her senaryoda baştan sona çalışır.
      </Notice>
      {list.isLoading ? (
        <TableSkeleton rows={8} />
      ) : list.error ? (
        <ErrorState error={list.error} />
      ) : !cur ? (
        <EmptyState title="Henüz değerlendirme çalıştırılmadı" description={list.data?.available ? "Sağ üstteki düğmeyle ilk değerlendirmeyi başlatın; birkaç saniye sürer." : "Senaryo dosyaları bu kurulumda yok."} />
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Tile label="İsabet" value={`${cur.passed} / ${cur.total}`} sub={`%${pct(cur.passed, cur.total)} senaryo doğru`} tone={failed ? "text-st-warning-ink" : "text-st-good-ink"} />
            <Tile label="Yanlış sonuç" value={String(failed)} sub={failed ? "aşağıda ayrıntısı var" : "tüm senaryolar geçti"} tone={failed ? "text-st-critical-ink" : undefined} />
            <Tile label="Toplam süre" value={fmtDuration(cur.duration_ms)} sub={`senaryo başına ortalama ${fmtDuration(Math.round(cur.duration_ms / Math.max(cur.total, 1)))}`} />
            <Tile label="Çalıştırma" value={fmtTime(cur.started_at)} sub={cur.started_by ? `başlatan: ${cur.started_by}` : undefined} />
          </div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <Segmented
              label="senaryo filtresi"
              value={only}
              onChange={setOnly}
              options={[
                { value: "all", label: `Tümü (${cur.total})` },
                { value: "failed", label: `Yanlış (${failed})` },
              ]}
            />
            <span className="font-mono text-2xs text-muted">{cur.id}</span>
          </div>
          <TableWrap>
            <table className="w-full text-xs" aria-label="senaryo sonuçları">
              <thead>
                <tr className="text-left text-2xs text-muted">
                  <th className="px-3 py-2 font-normal">Senaryo</th>
                  <th className="px-3 py-2 font-normal">Beklenen</th>
                  <th className="px-3 py-2 font-normal">Agent'ın bulduğu</th>
                  <th className="px-3 py-2 font-normal">Risk score</th>
                  <th className="px-3 py-2 font-normal">Confidence</th>
                  <th className="px-3 py-2 font-normal">Süre</th>
                  <th className="px-3 py-2 font-normal">Sonuç</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.case}>
                    <tr className="cursor-pointer border-t border-line align-top hover:bg-surface-2" onClick={() => setOpen(open === r.case ? null : r.case)}>
                      <td className="px-3 py-2 font-mono text-ink">
                        <button type="button" className="text-left hover:underline" aria-expanded={open === r.case}>
                          {r.case}
                        </button>
                      </td>
                      <td className="px-3 py-2"><Expected e={r.expected} /></td>
                      <td className="px-3 py-2">
                        <div className="text-ink">{r.primary ? mechanismLabel(r.primary) : "problem bulunmadı"}</div>
                        {r.sources.length > 0 && <div className="mt-0.5"><Apps list={r.sources} /></div>}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-2">{r.score ?? "—"}{r.band ? ` · ${r.band}` : ""}</td>
                      <td className="px-3 py-2 text-ink-2">{r.confidence ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums text-ink-2">{fmtDuration(r.duration_ms)}</td>
                      <td className={cn("px-3 py-2 font-medium", r.passed ? "text-st-good-ink" : "text-st-critical-ink")}>{r.passed ? "doğru" : "yanlış"}</td>
                    </tr>
                    {open === r.case && (
                      <tr className="border-t border-line bg-surface-2">
                        <td colSpan={7} className="px-3 py-2">
                          {r.fails.length > 0 && (
                            <ul className="mb-2 list-disc pl-4 text-st-critical-ink">
                              {r.fails.map((f) => (
                                <li key={f}>{f}</li>
                              ))}
                            </ul>
                          )}
                          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-ink-2">
                            <dt className="text-muted">Bulunan tüm problemler</dt>
                            <dd>{r.mechanisms.length ? r.mechanisms.map(mechanismLabel).join(", ") : "—"}</dd>
                            <dt className="text-muted">Etkilenen uygulamalar</dt>
                            <dd><Apps list={r.impacted} /></dd>
                            {r.expected.affected.length > 0 && (<><dt className="text-muted">Etkilenmesi beklenen</dt><dd><Apps list={r.expected.affected} /></dd></>)}
                            {r.expected.not_mechanisms.length > 0 && (<><dt className="text-muted">Bulunmaması gereken</dt><dd>{r.expected.not_mechanisms.map(mechanismLabel).join(", ")}</dd></>)}
                            {r.expected.not_impacted.length > 0 && (<><dt className="text-muted">Etkilenmiş görünmemesi gereken</dt><dd><Apps list={r.expected.not_impacted} /></dd></>)}
                            {(r.expected.min_score != null || r.expected.max_score != null) && (
                              <><dt className="text-muted">Beklenen risk score</dt><dd>{r.expected.min_score != null ? `en az ${r.expected.min_score}` : `${r.expected.max_score} altı`}</dd></>
                            )}
                            <dt className="text-muted">Data coverage</dt>
                            <dd>{r.coverage ?? "—"} sinyal</dd>
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {rows.length === 0 && (
                  <tr className="border-t border-line">
                    <td colSpan={7} className="px-3 py-4 text-center text-muted">Yanlış sonuç veren senaryo yok.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </TableWrap>
          {(list.data?.runs.length ?? 0) > 1 && (
            <section className="mt-4" aria-label="önceki çalıştırmalar">
              <h3 className="mb-1 text-xs font-medium text-ink">Önceki çalıştırmalar</h3>
              <ul className="divide-y divide-line rounded-lg border border-line text-xs">
                {list.data!.runs.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => setPicked(x.id)} className={cn("flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-surface-2", cur.id === x.id && "bg-surface-2")}>
                      <span className="w-36 tabular-nums text-ink-2">{fmtTime(x.started_at)}</span>
                      <span className={cn("w-20 font-medium tabular-nums", x.passed === x.total ? "text-st-good-ink" : "text-st-critical-ink")}>{x.passed} / {x.total}</span>
                      <span className="w-16 tabular-nums text-muted">{fmtDuration(x.duration_ms)}</span>
                      <span className="text-muted">{x.started_by ?? ""}</span>
                      {x.failed_cases.length > 0 && <span className="truncate text-st-critical-ink">yanlış: {x.failed_cases.join(", ")}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  );
}
