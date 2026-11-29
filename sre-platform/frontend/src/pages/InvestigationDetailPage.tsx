import { ExternalLink, FileText, GitCompare, ListChecks, Network, Plug, Siren } from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AppTag, ConfidenceBadge, InvestigationStatusBadge, SeverityBadge } from "@/components/badges";
import { EvidenceTable, ToolTable } from "@/components/RecordTables";
import { RiskBar, RiskValue } from "@/components/risk";
import { RunConfigCard } from "@/components/RunConfigCard";
import { Button, buttonVariants, Card, Field, Skeleton } from "@/components/ui/primitives";
import { TabPanel, Tabs } from "@/components/ui/overlay";
import { EmptyState, ErrorState, Notice, Page, PageHeader } from "@/components/ui/states";
import { FeedbackBar } from "@/features/chat/FeedbackBar";
import { Analysis, SECTIONS } from "@/features/investigation/Analysis";
import { useEvidence, useGenerateRca, useIncidentMutations, useInvestigation, useRcas, useSimilar, useTools, useTraceUrl } from "@/hooks/queries";
import { useAuth } from "@/services/auth";
import { toNum } from "@/lib/risk";
import { mechanismLabel } from "@/lib/steps";
import { danismaId, fmtDuration, fmtPct, fmtRelative, fmtTime, incelemeId, KAYNAK_TR, shortId } from "@/lib/utils";
import type { InvestigationDetail } from "@/types/api";

const FAILED_SIGNAL = new Set(["ERROR", "PERMISSION", "UNAVAILABLE", "TIMEOUT", "SKIPPED_BUDGET"]);

const TRIGGER_LABEL: Record<string, string> = KAYNAK_TR;

function Facts({ inv, canSettings }: { inv: InvestigationDetail; canSettings: boolean }) {
  const score = toNum(inv.risk_score);
  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="text-xs text-muted">Risk score</div>
        <div className="mt-0.5 flex items-baseline gap-1.5">
          <RiskValue score={score} showBand className="text-2xl font-semibold" />
          {score != null && <span className="text-xs text-muted">/ 100</span>}
        </div>
        <RiskBar score={score} className="mt-2" />
        <dl className="mt-3 divide-y divide-line border-t border-line">
          <Field label="Önem">
            <SeverityBadge severity={inv.severity} />
          </Field>
          <Field label="Güven">
            <ConfidenceBadge confidence={inv.confidence} />
          </Field>
          <Field label="Data coverage">{fmtPct(toNum(inv.data_coverage), 0)}</Field>
          <Field label="Problem">{mechanismLabel(inv.primary_mechanism)}</Field>
          {!!inv.source_apps.length && (
            <Field label="Problemi başlatan">
              <span className="inline-flex flex-wrap justify-end gap-2">
                {inv.source_apps.map((a) => (
                  <AppTag key={a} id={a} />
                ))}
              </span>
            </Field>
          )}
          <Field label="İncelenen aralık">
            <span className="tabular-nums">
              {fmtTime(inv.window_start, false)}–{fmtTime(inv.window_end, false)}
            </span>
          </Field>
          {inv.baseline_start && (
            <Field label="Önceki dönem">
              <span className="tabular-nums">
                {fmtTime(inv.baseline_start, false)}–{fmtTime(inv.baseline_end, false)}
              </span>
            </Field>
          )}
          <Field label="Süre">{fmtDuration(inv.duration_ms)}</Field>
          <Field label="Kaynak">
            {TRIGGER_LABEL[inv.trigger] ?? inv.trigger}
            {incelemeId(inv.trigger, inv.id) && <span className="ml-1.5 font-mono text-2xs text-muted">{incelemeId(inv.trigger, inv.id)}</span>}
          </Field>
          <Field label="Run">
            <span className="font-mono text-2xs" title={inv.run_id}>
              {inv.run_id}
            </span>
          </Field>
        </dl>
      </Card>
      <RunConfigCard inv={inv} canOpenSettings={canSettings} />
      <nav aria-label="bölümler" className="hidden px-1 lg:block">
        <div className="mb-1 text-xs font-medium text-muted">Bölümler</div>
        <ul className="space-y-px text-xs">
          {SECTIONS.map(([id, label]) => (
            <li key={id}>
              <a href={`#sec-${id}`} className="block rounded-sm px-1.5 py-0.5 text-ink-2 hover:bg-surface-2 hover:text-ink">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/** Geçmişle karşılaştırma: aynı mechanism / servis kümesindeki önceki investigation'lar. */
function Similar({ inv }: { inv: InvestigationDetail }) {
  const sim = useSimilar(inv.id);
  if (sim.isLoading) return <Skeleton className="m-3 h-32" />;
  if (sim.error) return <ErrorState error={sim.error} />;
  if (!sim.data?.length) return <EmptyState icon={<GitCompare />} title="Benzer geçmiş kayıt yok" description="Bu problem / servis kombinasyonu ilk kez görülüyor." />;
  const rows = [{ ...inv, _self: true }, ...sim.data.map((s) => ({ ...s, _self: false }))];
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>İnceleme</th>
            <th>Problem</th>
            <th className="num">Risk</th>
            <th>Önem</th>
            <th className="num">Zaman</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className={s._self ? "[&>td]:bg-accent/6" : undefined}>
              <td className="primary">
                {s._self ? (
                  <span className="text-xs text-muted">bu inceleme</span>
                ) : (
                  <Link to={`/investigations/${s.id}`} className="hover:underline">
                    {s.title}
                  </Link>
                )}
              </td>
              <td className="text-xs">{mechanismLabel(s.primary_mechanism)}</td>
              <td className="num">
                <RiskValue score={toNum(s.risk_score)} />
              </td>
              <td>
                <SeverityBadge severity={s.severity} />
              </td>
              <td className="num text-xs text-muted">{fmtRelative(s.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function InvestigationDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") ?? "analysis";
  const evKey = sp.get("ev");
  const setTab = (t: string, extra?: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    if (t === "analysis") n.delete("tab");
    else n.set("tab", t);
    n.delete("ev");
    for (const [k, v] of Object.entries(extra ?? {})) n.set(k, v);
    setSp(n, { replace: true });
  };
  const inv = useInvestigation(id);
  const ev = useEvidence(tab === "evidence" ? id : undefined);
  const tools = useTools(tab === "tools" || tab === "evidence" ? id : undefined);
  const trace = useTraceUrl(inv.data && ["COMPLETED", "PARTIAL", "FAILED"].includes(inv.data.status) ? id : undefined);
  const rcas = useRcas({ investigation_id: id, size: 20 });
  const gen = useGenerateRca();
  const { create } = useIncidentMutations();

  useEffect(() => {
    if (tab === "evidence" && evKey && ev.data) document.getElementById(`evidence-${evKey}`)?.scrollIntoView?.({ block: "center" });
  }, [tab, evKey, ev.data]);

  if (inv.error) return <ErrorState className="mt-10" error={inv.error} onRetry={() => inv.refetch()} />;
  const d = inv.data;
  const done = d && (d.status === "COMPLETED" || d.status === "PARTIAL");
  // Yanıt vermeyen query'ler (EMPTY / STALE yanıt alınmış sonuçtur; burada sayılmaz)
  const failedSignals = (d?.report?.evidence ?? []).filter((e) => FAILED_SIGNAL.has(e.status)).map((e) => e.signal);
  const nEv = ev.data?.length ?? d?.report?.evidence?.length; // kayıtlı evidence (detay kayıtları dahil) yüklüyse onu say

  // evidence → onu üreten MCP çağrısı (tool execution kaydı = MCP çağrı kaydı)
  const callHref = (evidenceKey: string) => {
    const t = (Array.isArray(tools.data) ? tools.data : []).find((x) => x.evidence_key === evidenceKey && x.tool_name === "execute-dql");
    return t && d ? `/mcp-calls?run_id=${encodeURIComponent(d.run_id)}&call=${t.id}` : null;
  };

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: "İncelemeler", to: "/investigations" }, { label: d ? shortId(d.id) : "…" }]}
        title={d ? d.title : <Skeleton className="h-6 w-80" />}
        meta={
          d && (
            <>
              <InvestigationStatusBadge status={d.status} />
              <span className="tabular-nums">{fmtTime(d.created_at)}</span>
              {d.conversation_id && (
                <Link className="hover:text-ink" to={`/investigate/${d.conversation_id}`}>
                  danışma {danismaId(d.conversation_id)} →
                </Link>
              )}
            </>
          )
        }
        actions={
          d && (
            <>
              {done && <FeedbackBar investigationId={d.id} />}
              {trace.data?.url && (
                <a
                  href={trace.data.url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  title={`platform run_id ${trace.data.platform_run_id ?? "—"} · LangSmith trace_id ${trace.data.links?.at(-1)?.langsmith_trace_id ?? "—"}`}
                >
                  <ExternalLink /> LangSmith'te aç
                </a>
              )}
              <Button size="sm" variant="outline" onClick={() => nav(`/activity/${d.id}`)}>
                <ListChecks /> Adımlar
              </Button>
              {can("sre") && (
                <Link to={`/mcp-calls?run_id=${encodeURIComponent(d.run_id)}`} className={buttonVariants({ variant: "outline", size: "sm" })} title={`run_id ${d.run_id}`}>
                  <Plug /> MCP çağrıları
                </Link>
              )}
              {can("sre") && (
                <Link to={`/agent-trace/${encodeURIComponent(d.run_id)}`} className={buttonVariants({ variant: "outline", size: "sm" })} title={`run_id ${d.run_id}`}>
                  <Network /> Agent Trace
                </Link>
              )}
              {can("sre") && done && (
                <Button size="sm" variant="outline" loading={gen.isPending} onClick={() => gen.mutate({ investigationId: d.id }, { onSuccess: (r) => nav(`/rca/${r.id}`) })}>
                  <FileText /> RCA üret
                </Button>
              )}
              {can("sre") && done && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={create.isPending}
                  onClick={() =>
                    create.mutate(
                      { title: d.title.slice(0, 300), severity: d.severity, application_id: d.application_id ?? d.affected_apps[0] ?? d.source_apps[0] ?? null, investigation_id: d.id },
                      { onSuccess: (x) => nav(`/incidents/${x.id}`) },
                    )
                  }
                >
                  <Siren /> Incident aç
                </Button>
              )}
            </>
          )
        }
      />
      {d?.status === "PARTIAL" && (
        <Notice tone="warning" className="mb-3">
          Kısmi veri: {failedSignals.length > 0 ? `${failedSignals.length} Dynatrace query'si yanıt vermedi (${failedSignals.slice(0, 4).join(", ")}${failedSignals.length > 4 ? ` +${failedSignals.length - 4}` : ""}).` : "Dynatrace verisinin bir bölümü okunamadı."}{" "}
          Okunamayan veri 0 sayılmaz: risk score kalan veriyle hesaplandı, coverage buna göre düştü. Ayrıntı Data Quality bölümünde.
        </Notice>
      )}
      {d?.error &&
        (done ? (
          <Notice tone="warning" className="mb-3">
            Run tamamlandı, ancak bir adım beklendiği gibi çalışmadı. Sonuç eldeki veriyle üretildi.
            <details className="mt-1">
              <summary className="cursor-pointer text-xs">Teknik ayrıntı</summary>
              <p className="mt-1 font-mono text-xs break-words">{d.error}</p>
            </details>
          </Notice>
        ) : (
          <Notice tone="critical" className="mb-3">
            {d.status === "CANCELLED" ? "Run iptal edildi; sonuç üretilmedi." : "Run tamamlanamadı; sonuç üretilmedi. Yeniden çalıştırabilirsiniz."}
            <details className="mt-1">
              <summary className="cursor-pointer text-xs">Teknik ayrıntı</summary>
              <p className="mt-1 font-mono text-xs break-words">{d.error}</p>
            </details>
          </Notice>
        ))}
      <Tabs
        value={tab}
        onValueChange={(t) => setTab(t)}
        tabs={[
          { value: "analysis", label: "Analiz" },
          { value: "evidence", label: `Evidence${nEv ? ` (${nEv})` : ""}` },
          { value: "tools", label: "Tool executions" },
          { value: "similar", label: "Benzer olaylar" },
          { value: "rca", label: `RCA raporları${rcas.data?.total ? ` (${rcas.data.total})` : ""}` },
        ]}
      >
        <TabPanel value="analysis">
          {d ? (
            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
              <Analysis inv={d} onEvidence={(k) => setTab("evidence", { ev: k })} />
              <div className="lg:sticky lg:top-3">
                <Facts inv={d} canSettings={can("sre")} />
              </div>
            </div>
          ) : (
            <Skeleton className="h-96" />
          )}
        </TabPanel>
        <TabPanel value="evidence">
          <Card>{ev.isLoading ? <Skeleton className="m-3 h-40" /> : ev.error ? <ErrorState error={ev.error} /> : <EvidenceTable rows={ev.data ?? []} highlight={evKey} callHref={can("sre") && d ? callHref : undefined} />}</Card>
        </TabPanel>
        <TabPanel value="tools">
          <Card>{tools.isLoading ? <Skeleton className="m-3 h-40" /> : tools.error ? <ErrorState error={tools.error} /> : <ToolTable rows={tools.data ?? []} callUrlTemplate={trace.data?.call_url_template} runId={can("sre") ? d?.run_id : undefined} onEvidence={(k) => setTab("evidence", { ev: k })} />}</Card>
        </TabPanel>
        <TabPanel value="similar">
          <Card>{d && <Similar inv={d} />}</Card>
        </TabPanel>
        <TabPanel value="rca">
          <Card>
            {rcas.data?.items.length ? (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rapor</th>
                    <th>Üreten</th>
                    <th className="num">Zaman</th>
                  </tr>
                </thead>
                <tbody>
                  {rcas.data.items.map((r) => (
                    <tr key={r.id}>
                      <td className="primary">
                        <Link to={`/rca/${r.id}`} className="hover:underline">
                          {r.title}
                        </Link>
                      </td>
                      <td className="text-xs">{r.generated_by}</td>
                      <td className="num text-xs text-muted">{fmtTime(r.generated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState title="Bu inceleme için RCA raporu yok" description={done ? "Üstteki 'RCA üret' ile oluşturabilirsiniz." : "RCA yalnız tamamlanmış investigation'lar için üretilebilir."} />
            )}
          </Card>
        </TabPanel>
      </Tabs>
    </Page>
  );
}
