/** Agent Middleware: kodda kayıtlı middleware'lerin yapılandırması ve execution kayıtları.
 *  Üç kavram ayrı gösterilir: tanım (kod, salt okunur) · yapılandırma (versiyonlu, audit'li) · execution kaydı.
 *  Agent özel LangGraph StateGraph kullanır (create_agent yok); hook'lar gerçek çağrı yollarına adapter ile bağlıdır.
 *  Kaydedilmeyen alan "yakalanmadı", desteklenmeyen alan "desteklenmiyor" yazar; örnek veri gösterilmez. */
import { ConceptHelp } from "@/components/ConceptHelp";
import { RUN_SEARCH_PLACEHOLDER } from "@/lib/ids";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ExternalLink, FlaskConical, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { RangeTabs, RefreshControl, SearchInput } from "@/components/filters";
import { JsonView } from "@/components/JsonView";
import { MetricStrip, StatTile } from "@/components/StatTile";
import { TimeSeriesChart } from "@/components/charts/TimeSeriesChart";
import { TableWrap } from "@/components/table";
import { Dialog, TabPanel, Tabs } from "@/components/ui/overlay";
import { Badge, Button, Card, CardBody, CardHeader, Input, Mono, Segmented, Select, Textarea } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Notice, Page, PageHeader, Pagination, TableSkeleton } from "@/components/ui/states";
import { SectionForm } from "@/features/settings/SectionForm";
import {
  useDryRun,
  useMwCatalog,
  useMwDetail,
  useMwExecution,
  useMwExecutions,
  useMwHooks,
  useMwOverview,
  useMwRuns,
  useMwTimeline,
  useReorderMw,
  useUpdateMw,
  type CatalogItem,
  type Decision,
  type Execution,
  type JsonSchema,
  type MwRange,
  type TimelineNode,
} from "@/features/middleware/api";
import { ApiError } from "@/services/api";
import { errorToast } from "@/hooks/queries";
import { DiffTable } from "@/pages/AgentTracePage";
import { cn, fmtDuration, fmtNum, fmtTime } from "@/lib/utils";

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "catalog", label: "Catalog" },
  { value: "executions", label: "Execution Explorer" },
  { value: "timeline", label: "Run Timeline" },
  { value: "hits", label: "Takılan Middleware'ler" },
  { value: "dryrun", label: "Dry-run" },
  { value: "settings", label: "Settings" },
];
const RANGES: { value: MwRange; label: string; title: string }[] = [
  { value: "1h", label: "1h", title: "Son 1 saat" },
  { value: "24h", label: "24h", title: "Son 24 saat" },
  { value: "7d", label: "7d", title: "Son 7 gün" },
  { value: "30d", label: "30d", title: "Son 30 gün" },
];
const SERIES = ["var(--color-app-reservation)", "var(--color-app-checkin)", "var(--color-app-flightops)"];
const NOT_CAPTURED = "yakalanmadı";
const ms = (v: number | null | undefined) => (v == null ? NOT_CAPTURED : v < 1 ? `${fmtNum(v, 3)} ms` : fmtDuration(v));
const short = (s: string | null | undefined, n = 8) => (s ? (s.length > n ? `${s.slice(0, n)}…` : s) : "—");

/** Karar: ikon + metin (renk tek başına anlam taşımaz). */
const DECISION: Record<Decision, { label: string; mark: string; tone: string }> = {
  allow: { label: "allow", mark: "✓", tone: "text-st-good-ink" },
  block: { label: "block", mark: "⛔", tone: "text-st-critical-ink" },
  modify: { label: "modify", mark: "✎", tone: "text-st-warning-ink" },
  short_circuit: { label: "short_circuit", mark: "↩", tone: "text-st-warning-ink" },
  not_applicable: { label: "not_applicable", mark: "–", tone: "text-muted" },
};

function DecisionTag({ d }: { d: Decision | null | undefined }) {
  if (!d) return <span className="text-xs text-muted">—</span>;
  const x = DECISION[d];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-xs", x.tone)}>
      <span aria-hidden>{x.mark}</span>
      {x.label}
    </span>
  );
}

function ResultTag({ r }: { r: string | null | undefined }) {
  if (!r) return <span className="text-xs text-muted">—</span>;
  return <span className={cn("text-xs whitespace-nowrap", r === "error" ? "text-st-critical-ink" : "text-ink-2")}>{r === "error" ? "✗ error" : "success"}</span>;
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-all text-ink-2">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function FormField({ label, children, className, hint }: { label: string; children: ReactNode; className?: string; hint?: string }) {
  return (
    <label className={cn("block space-y-1", className)}>
      <span className="text-xs text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

function errText(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : String(e);
}

// ================================================================================================= sayfa
export default function AgentMiddlewarePage() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") || "overview";
  const range = (sp.get("range") as MwRange) || "24h";
  // Birden çok parametre TEK güncellemede yazılır: setSearchParams art arda çağrılırsa ikincisi ilkinin
  // değişikliğini görmez ve ezer (filtre seçimi kaybolur).
  const setMany = (kv: Record<string, string | null>) =>
    setSp(
      (p) => {
        const n = new URLSearchParams(p);
        for (const [k, v] of Object.entries(kv)) {
          if (v) n.set(k, v);
          else n.delete(k);
        }
        return n;
      },
      { replace: true },
    );
  const set = (k: string, v: string | null) => setMany({ [k]: v });
  const ov = useMwOverview(range);
  // Tek adımda sekme + filtre (KPI bağlantıları): önceki sekmenin filtreleri taşınmaz
  const go = (t: string, params: Record<string, string> = {}) => setSp({ tab: t, range, ...params }, { replace: true });
  return (
    <Page wide>
      <PageHeader
        title="Agent Middleware"
        description="Her LLM ve MCP çağrısının önünde ve arkasında çalışan denetim adımları ve verdikleri kararlar"
        meta={<ConceptHelp k="middleware" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <RangeTabs<MwRange> value={range} onChange={(v) => set("range", v)} options={RANGES} />
            <RefreshControl onRefresh={() => void ov.refetch()} fetching={ov.isFetching} updatedAt={ov.dataUpdatedAt} auto="30 sn" />
          </div>
        }
      />
      <Tabs value={tab} onValueChange={(v) => set("tab", v)} tabs={TABS}>
        <TabPanel value="overview">
          <OverviewTab range={range} onOpen={go} />
        </TabPanel>
        <TabPanel value="catalog">
          <CatalogTab range={range} open={sp.get("mw")} onOpen={(n) => set("mw", n)} />
        </TabPanel>
        <TabPanel value="executions">
          <ExecutionsTab range={range} sp={sp} set={set} setMany={setMany} />
        </TabPanel>
        <TabPanel value="timeline">
          <TimelineTab range={range} run={sp.get("run")} onRun={(r) => set("run", r)} />
        </TabPanel>
        <TabPanel value="hits">
          <HitsTab range={range} run={sp.get("run")} onRun={(r) => set("run", r)} onTimeline={(r) => go("timeline", { run: r })} />
        </TabPanel>
        <TabPanel value="dryrun">
          <DryRunTab />
        </TabPanel>
        <TabPanel value="settings">
          <SectionForm
            section="agent_middleware"
            title="Middleware Execution Recording"
            description="Varsayılan: yalnız metadata kaydedilir. Payload yakalama açılırsa önceki / sonraki görünüm kayıttan önce maskelenir ve boyutu sınırlanır. Değişiklik versiyonlanır, audit'e yazılır ve bir sonraki run'dan itibaren geçerlidir."
          />
        </TabPanel>
      </Tabs>
    </Page>
  );
}

// ================================================================================================= Overview
/** Tıklanabilir KPI hücresi: ilgili sekmeyi filtreli açar. */
function KpiLink({ onClick, hint, children }: { onClick: () => void; hint: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={hint} className="block min-w-0 text-left [&>div]:h-full [&>div]:transition-colors [&>div]:hover:bg-surface-2">
      {children}
    </button>
  );
}

function OverviewTab({ range, onOpen }: { range: MwRange; onOpen: (tab: string, params?: Record<string, string>) => void }) {
  const { data: d, isLoading, error, refetch } = useMwOverview(range);
  const hooks = useMwHooks();
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <div className="space-y-4">
      <MetricStrip className="grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
        <KpiLink onClick={() => onOpen("catalog")} hint="Catalog'u aç">
          <StatTile loading={isLoading} label="Registered" value={fmtNum(d?.registered)} sub={`${fmtNum(d?.mandatory)} zorunlu`} />
        </KpiLink>
        <StatTile loading={isLoading} label="Enabled" value={fmtNum(d?.enabled)} tone={d && d.enabled < d.registered ? "text-st-warning-ink" : undefined} sub={d && d.enabled < d.registered ? `${fmtNum(d.registered - d.enabled)} kapalı` : undefined} />
        <KpiLink onClick={() => onOpen("executions")} hint="Execution kayıtlarını aç">
          <StatTile loading={isLoading} label="Executions" value={fmtNum(d?.executions)} sub={`${fmtNum(d?.runs)} run`} />
        </KpiLink>
        <KpiLink onClick={() => onOpen("executions", { decision: "block" })} hint="Engellenen execution'ları aç">
          <StatTile loading={isLoading} label="Blocked" value={fmtNum(d?.blocked)} tone={d?.blocked ? "text-st-critical-ink" : undefined} />
        </KpiLink>
        <KpiLink onClick={() => onOpen("executions", { decision: "modify" })} hint="Değiştirilen execution'ları aç">
          <StatTile loading={isLoading} label="Modified" value={fmtNum(d?.modified)} />
        </KpiLink>
        <KpiLink onClick={() => onOpen("executions", { result: "error" })} hint="Hata veren execution'ları aç">
          <StatTile loading={isLoading} label="Middleware Errors" value={fmtNum(d?.errors)} tone={d?.errors ? "text-st-critical-ink" : undefined} />
        </KpiLink>
        <KpiLink onClick={() => onOpen("executions", { entry: "call" })} hint="Model / tool çağrılarını aç">
          <StatTile loading={isLoading} label="Wrapped Calls" value={fmtNum(d?.wrapped_calls)} sub="model + tool" />
        </KpiLink>
      </MetricStrip>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Middleware overhead" description="Çağrı başına middleware'lerin toplam kendi işlem süresi (sarılan çağrı hariç)" />
          <CardBody>
            <KV rows={[["p50", ms(d?.overhead_ms.p50)], ["p95", ms(d?.overhead_ms.p95)]]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Wrapped call duration" description="Sarılan LLM / MCP çağrısının kendi süresi (engellenen çağrı ölçülmez)" />
          <CardBody>
            <KV rows={[["p50", ms(d?.wrapped_ms.p50)], ["p95", ms(d?.wrapped_ms.p95)], ["ölçülen çağrı", fmtNum(d?.wrapped_ms.measured)]]} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Executions & blocks" description={`Middleware execution'ları (${d?.trend_bucket === "day" ? "günlük" : "saatlik"})`} />
        <CardBody>
          <TimeSeriesChart
            emptyText="Bu aralıkta middleware execution'ı yok"
            format={(v) => fmtNum(v)}
            integer
            series={[
              { id: "exec", label: "Executions", color: SERIES[0], points: (d?.trend ?? []).map((r) => ({ t: r.t, v: r.executions })) },
              { id: "blocked", label: "Blocked", color: SERIES[1], points: (d?.trend ?? []).map((r) => ({ t: r.t, v: r.blocked })) },
              { id: "errors", label: "Errors", color: SERIES[2], points: (d?.trend ?? []).map((r) => ({ t: r.t, v: r.errors })) },
            ]}
          />
        </CardBody>
      </Card>
      <HookMap hooks={hooks.data} byHook={d?.by_hook ?? []} />
    </div>
  );
}

function HookMap({ hooks, byHook }: { hooks: ReturnType<typeof useMwHooks>["data"]; byHook: { hook: string; executions: number; overhead_p95_ms: number | null }[] }) {
  if (!hooks) return null;
  const stats = Object.fromEntries(byHook.map((h) => [h.hook, h]));
  return (
    <Card>
      <CardHeader title="Hook noktaları ve sıralama semantiği" description={hooks.framework} />
      <CardBody className="space-y-3">
        <div className="grid gap-2 text-xs md:grid-cols-3">
          <div><span className="text-muted">before_*: </span>{hooks.ordering.before}</div>
          <div><span className="text-muted">wrap_*: </span>{hooks.ordering.wrap}</div>
          <div><span className="text-muted">after_*: </span>{hooks.ordering.after}</div>
        </div>
        <TableWrap maxH="max-h-none">
          <table className="data-table">
            <thead>
              <tr>
                <th>Hook</th>
                <th>Bağlandığı gerçek çağrı yolu</th>
                <th>Adapter</th>
                <th className="num">Executions</th>
                <th className="num">Overhead p95</th>
              </tr>
            </thead>
            <tbody>
              {hooks.hooks.map((h) => (
                <tr key={h.hook}>
                  <td><Mono>{h.hook}</Mono></td>
                  <td className="text-xs">{h.attach}</td>
                  <td className="text-xs">{h.adapter}</td>
                  <td className="num">{fmtNum(stats[h.hook]?.executions ?? 0)}</td>
                  <td className="num">{ms(stats[h.hook]?.overhead_p95_ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {hooks.hooks.every((h) => !h.langchain_builtin) && (
          <p className="text-xs text-muted">Hook'ların hiçbiri LangChain'in yerleşik hook'u değil; hepsi adapter ile gerçek çağrı yoluna bağlı.</p>
        )}
        {hooks.unsupported.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted">Desteklenmeyen özellikler ({hooks.unsupported.length})</summary>
            <ul className="mt-1.5 space-y-1 text-muted">
              {hooks.unsupported.map((u) => (
                <li key={u.name}>
                  <span className="text-ink-2">{u.name}</span>: {u.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardBody>
    </Card>
  );
}

// ================================================================================================= Catalog
function CatalogTab({ range, open, onOpen }: { range: MwRange; open: string | null; onOpen: (n: string | null) => void }) {
  const { data, isLoading, error, refetch } = useMwCatalog(range);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [hook, setHook] = useState("");
  const [status, setStatus] = useState("");
  const [scope, setScope] = useState("");
  const reorder = useReorderMw();
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const items = data?.items ?? [];
  const rows = items.filter(
    (i) =>
      (!q || `${i.name} ${i.title} ${i.description}`.toLowerCase().includes(q.toLowerCase())) &&
      (!kind || i.kind === kind) &&
      (!hook || i.hooks.includes(hook)) &&
      (!status || (status === "enabled" ? i.enabled : status === "disabled" ? !i.enabled : i.mandatory)) &&
      (!scope || (scope === "global" ? i.scope_label.startsWith("global") : !i.scope_label.startsWith("global"))),
  );
  const move = (i: CatalogItem, dir: -1 | 1) => {
    const idx = items.findIndex((x) => x.name === i.name);
    const other = items[idx + dir];
    if (!other) return;
    reorder.mutate(
      { items: [{ name: i.name, order: other.order, version: i.version }, { name: other.name, order: i.order, version: other.version }] },
      { onError: (e) => errorToast(e) },
    );
  };
  const kinds = [...new Set(items.map((i) => i.kind))];
  const hooks = [...new Set(items.flatMap((i) => i.hooks))];
  return (
    <div className="space-y-3">
      <Notice tone="info">
        Yalnız kodda kayıtlı ve onaylı middleware'ler yapılandırılabilir; arayüzden kod çalıştırılamaz. Zorunlu güvenlik middleware'leri kapatılamaz ve kapsamı daraltılamaz. Değişiklik yeni run'lardan itibaren geçerlidir.
      </Notice>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Ad / açıklama" className="w-56" />
        <Select aria-label="Tür" value={kind} onChange={(e) => setKind(e.target.value)} className="w-36">
          <option value="">Tüm türler</option>
          {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </Select>
        <Select aria-label="Hook" value={hook} onChange={(e) => setHook(e.target.value)} className="w-44">
          <option value="">Tüm hook'lar</option>
          {hooks.map((k) => <option key={k} value={k}>{k}</option>)}
        </Select>
        <Select aria-label="Durum" value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
          <option value="">Tüm durumlar</option>
          <option value="enabled">enabled</option>
          <option value="disabled">disabled</option>
          <option value="mandatory">mandatory</option>
        </Select>
        <Select aria-label="Kapsam" value={scope} onChange={(e) => setScope(e.target.value)} className="w-36">
          <option value="">Tüm kapsamlar</option>
          <option value="global">global</option>
          <option value="scoped">daraltılmış</option>
        </Select>
      </div>
      <Card>
        {isLoading ? (
          <TableSkeleton rows={7} cols={9} />
        ) : rows.length === 0 ? (
          <EmptyState title="Eşleşen middleware yok" description="Filtreleri temizleyin." />
        ) : (
          <TableWrap>
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">Order</th>
                  <th>Middleware</th>
                  <th>Tür</th>
                  <th>Hooks</th>
                  <th>Durum</th>
                  <th>Scope</th>
                  <th className="num">Sürüm</th>
                  <th>Last updated</th>
                  <th>Last result</th>
                  <th className="num">Executions</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.name} className="cursor-pointer" onClick={() => onOpen(i.name)}>
                    <td className="num">{i.order}</td>
                    <td className="max-w-[22rem]">
                      <div className="font-medium text-ink">{i.title}</div>
                      <div className="truncate text-xs text-muted" title={i.description}>
                        <Mono>{i.name}</Mono> · {i.description}
                      </div>
                    </td>
                    <td className="text-xs">{i.kind}</td>
                    <td className="text-xs">{i.hooks.join(", ")}</td>
                    <td className="text-xs whitespace-nowrap">
                      {i.mandatory ? (
                        <span className="inline-flex items-center gap-1"><Lock className="size-3" aria-hidden />mandatory</span>
                      ) : i.enabled ? "✓ enabled" : "○ disabled"}
                    </td>
                    <td className="text-xs">{i.scope_label}</td>
                    <td className="num">v{i.version}</td>
                    <td className="text-xs whitespace-nowrap">{i.updated_at ? `${fmtTime(i.updated_at)} · ${i.updated_by}` : "kod varsayılanı"}</td>
                    <td>{i.last ? <DecisionTag d={i.last.decision} /> : <span className="text-xs text-muted">çalışmadı</span>}</td>
                    <td className="num">{fmtNum(i.stats.executions)}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {data?.can_manage && (
                        <span className="inline-flex gap-0.5">
                          <Button size="icon" variant="ghost" aria-label={`${i.name} yukarı taşı`} disabled={reorder.isPending || items[0]?.name === i.name} onClick={() => move(i, -1)}>
                            <ArrowUp />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label={`${i.name} aşağı taşı`} disabled={reorder.isPending || items.at(-1)?.name === i.name} onClick={() => move(i, 1)}>
                            <ArrowDown />
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <DetailDialog name={open} range={range} onClose={() => onOpen(null)} />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- Detail
function DetailDialog({ name, range, onClose }: { name: string | null; range: MwRange; onClose: () => void }) {
  const { data: d, isLoading, error, refetch } = useMwDetail(name, range);
  const [edit, setEdit] = useState(false);
  useEffect(() => setEdit(false), [name]);
  return (
    <Dialog open={!!name} onOpenChange={(o) => !o && onClose()} title={d?.title ?? name ?? ""} description={d?.description} wide>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading || !d ? (
        <TableSkeleton rows={6} cols={3} />
      ) : edit ? (
        <ConfigForm item={d} onDone={() => setEdit(false)} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <KV
                rows={[
                  ["name", <Mono key="n">{d.name}</Mono>],
                  ["type", d.kind],
                  ["status", d.mandatory ? "mandatory (kapatılamaz)" : d.enabled ? "enabled" : "disabled"],
                  ["failure policy", d.security ? "fail-closed: hata verirse çağrı engellenir" : "fail-open: hata kaydedilir, çağrı devam eder"],
                  ["order", d.order],
                  ["scope", d.scope_label],
                  ["config version", `v${d.version}`],
                  ["dry-run", d.dry_run],
                  ["policy", d.policy_ref ?? "—"],
                ]}
              />
              {d.can_manage && (
                <Button size="sm" onClick={() => setEdit(true)}>
                  Yapılandırmayı düzenle
                </Button>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs text-muted">Hook'lar (bağlandığı gerçek çağrı yolu)</div>
              <ul className="space-y-1 text-xs">
                {Object.entries(d.hook_info).map(([h, info]) => (
                  <li key={h}>
                    <Mono>{h}</Mono> — {info.attach} <span className="text-muted">({info.adapter}; LangChain hook değil)</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <JsonView title="Masked configuration" value={d.config_json} />
            <JsonView title="Parameter schema (backend)" value={d.params_schema} open={1} />
          </div>
          <Card>
            <CardHeader title="Performance & errors" description="Seçili aralık, hook bazında" />
            <CardBody>
              {d.hook_stats.length === 0 ? (
                <div className="text-xs text-muted">Bu aralıkta execution yok</div>
              ) : (
                <table className="data-table">
                  <thead><tr><th>Hook</th><th className="num">Executions</th><th className="num">Blocked</th><th className="num">Errors</th><th className="num">Overhead p50</th><th className="num">p95</th></tr></thead>
                  <tbody>
                    {d.hook_stats.map((h) => (
                      <tr key={h.hook}><td><Mono>{h.hook}</Mono></td><td className="num">{fmtNum(h.executions)}</td><td className="num">{fmtNum(h.blocked)}</td><td className="num">{fmtNum(h.errors)}</td><td className="num">{ms(h.overhead_p50_ms)}</td><td className="num">{ms(h.overhead_p95_ms)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Configuration history" />
            <CardBody>
              {d.versions.length === 0 ? (
                <div className="text-xs text-muted">Kod varsayılanı (v0); değişiklik yapılmadı</div>
              ) : (
                <table className="data-table">
                  <thead><tr><th className="num">Sürüm</th><th>Change</th><th>Actor</th><th>Zaman</th><th>Note</th></tr></thead>
                  <tbody>
                    {d.versions.map((v) => (
                      <tr key={v.version}><td className="num">v{v.version}</td><td className="text-xs">{v.change}</td><td className="text-xs">{v.actor}</td><td className="text-xs">{fmtTime(v.created_at)}</td><td className="text-xs">{v.note ?? "—"}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent executions" />
            <CardBody>
              <ExecTable items={d.recent} onOpen={() => undefined} compact />
            </CardBody>
          </Card>
        </div>
      )}
    </Dialog>
  );
}

/** Parametre formu backend'in JSON şemasından üretilir; doğrulama backend'dedir (hatası formda görünür). */
function ConfigForm({ item, onDone }: { item: CatalogItem; onDone: () => void }) {
  const upd = useUpdateMw();
  const [enabled, setEnabled] = useState(item.enabled);
  const [order, setOrder] = useState(String(item.order));
  const [params, setParams] = useState<Record<string, unknown>>(() => {
    const v = (item as unknown as { config_json?: { params?: Record<string, unknown> } }).config_json?.params;
    return { ...(v ?? {}) };
  });
  const [scope, setScope] = useState<Record<string, string>>(() =>
    Object.fromEntries(["kinds", "targets", "tasks", "connectors"].map((k) => [k, (item.scope?.[k] ?? []).join(", ")])),
  );
  const [note, setNote] = useState("");
  const props = item.params_schema.properties ?? {};
  const err = upd.error ? errText(upd.error) : null;
  const save = () => {
    const sc = Object.fromEntries(Object.entries(scope).map(([k, v]) => [k, v.split(",").map((x) => x.trim()).filter(Boolean)]));
    upd.mutate(
      { name: item.name, body: { version: item.version, enabled, order: Number(order), params, ...(item.mandatory ? {} : { scope: sc }), note: note || undefined } },
      { onSuccess: onDone },
    );
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Enabled" hint={item.mandatory ? "Zorunlu güvenlik middleware'i: kapatılamaz" : undefined}>
          <Select value={enabled ? "1" : "0"} onChange={(e) => setEnabled(e.target.value === "1")} disabled={item.mandatory}>
            <option value="1">enabled</option>
            <option value="0">disabled</option>
          </Select>
        </FormField>
        <FormField label="Order (1–1000; küçük önce / en dışta)">
          <Input type="number" min={1} max={1000} value={order} onChange={(e) => setOrder(e.target.value)} />
        </FormField>
      </div>
      {Object.keys(props).length === 0 ? (
        <div className="text-xs text-muted">Bu middleware'in parametresi yok.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(props).map(([k, s]) => (
            <SchemaInput key={k} name={k} schema={s} value={params[k]} onChange={(v) => setParams((p) => ({ ...p, [k]: v }))} />
          ))}
        </div>
      )}
      {!item.mandatory && (
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.keys(scope).map((k) => (
            <FormField key={k} label={`Scope: ${k} (virgülle; boş = hepsi)`}>
              <Input value={scope[k]} onChange={(e) => setScope((s) => ({ ...s, [k]: e.target.value }))} />
            </FormField>
          ))}
        </div>
      )}
      <FormField label="Değişiklik notu (audit)">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </FormField>
      {err && <Notice tone="critical">{err}</Notice>}
      <div className="flex gap-2">
        <Button variant="primary" loading={upd.isPending} onClick={save}>
          Kaydet (v{item.version} → v{item.version + 1})
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Vazgeç
        </Button>
      </div>
    </div>
  );
}

function SchemaInput({ name, schema, value, onChange }: { name: string; schema: JsonSchema; value: unknown; onChange: (v: unknown) => void }) {
  const label = schema.title ?? name;
  const hint = [schema.description, schema.minimum != null || schema.maximum != null ? `aralık ${schema.minimum ?? "…"}–${schema.maximum ?? "…"}` : null].filter(Boolean).join(" · ") || undefined;
  if (schema.type === "boolean")
    return (
      <FormField label={label} hint={hint}>
        <Select value={value ? "1" : "0"} onChange={(e) => onChange(e.target.value === "1")}>
          <option value="1">true</option>
          <option value="0">false</option>
        </Select>
      </FormField>
    );
  if (schema.type === "integer" || schema.type === "number")
    return (
      <FormField label={label} hint={hint}>
        <Input type="number" value={value == null ? "" : String(value)} min={schema.minimum} max={schema.maximum} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
      </FormField>
    );
  if (schema.type === "array")
    return (
      <FormField label={`${label} (virgülle)`} hint={hint}>
        <Input value={Array.isArray(value) ? value.join(", ") : ""} onChange={(e) => onChange(e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} />
      </FormField>
    );
  return (
    <FormField label={label} hint={hint}>
      <Input value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value)} />
    </FormField>
  );
}

// ================================================================================================= Execution Explorer
function ExecTable({ items, onOpen, compact }: { items: Execution[]; onOpen: (id: string) => void; compact?: boolean }) {
  if (!items.length) return <div className="py-6 text-center text-xs text-muted">Kayıt yok</div>;
  return (
    <TableWrap maxH={compact ? "max-h-80" : undefined}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Zaman</th>
            <th>Middleware</th>
            <th>Hook</th>
            <th>Hedef</th>
            <th>Decision</th>
            <th>Sonuç</th>
            <th className="num">Overhead</th>
            <th className="num">Wrapped</th>
            <th>Neden</th>
            {!compact && <th>Run</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.execution_id} className="cursor-pointer" onClick={() => onOpen(e.execution_id)}>
              <td className="text-xs whitespace-nowrap">{fmtTime(e.started_at)}</td>
              <td className="text-xs">{e.middleware ? <>{e.middleware} <span className="text-muted">v{e.middleware_version ?? 0}</span></> : <span className="text-muted">{e.entry_type}</span>}</td>
              <td className="text-xs"><Mono>{e.hook ?? "—"}</Mono></td>
              <td className="max-w-[14rem] truncate text-xs" title={`${e.target_kind ?? ""} ${e.target ?? ""} ${e.task ?? ""}`}>
                {e.target_kind ? `${e.target_kind}: ${e.target ?? "—"}` : "—"}{e.task ? ` · ${e.task}` : ""}
              </td>
              <td><DecisionTag d={e.decision} /></td>
              <td><ResultTag r={e.result} /></td>
              <td className="num">{ms(e.overhead_ms)}</td>
              <td className="num">{e.wrapped_ms == null ? <span className="text-muted">—</span> : ms(e.wrapped_ms)}</td>
              <td className="max-w-[16rem] truncate text-xs" title={e.reason ?? ""}>{e.error_code ? <Mono>{e.error_code}</Mono> : null} {e.reason ?? ""}</td>
              {!compact && <td className="text-xs"><Mono>{short(e.run_id, 14)}</Mono></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function ExecutionsTab({ range, sp, set, setMany }: { range: MwRange; sp: URLSearchParams; set: (k: string, v: string | null) => void; setMany: (kv: Record<string, string | null>) => void }) {
  const cat = useMwCatalog(range);
  const hooks = useMwHooks();
  const page = Number(sp.get("page") || 1);
  const f = {
    range,
    middleware: sp.get("m") || undefined,
    hook: sp.get("hook") || undefined,
    decision: sp.get("decision") || undefined,
    result: sp.get("result") || undefined,
    run_id: sp.get("run_id") || undefined,
    tool_call_id: sp.get("tool_call_id") || undefined,
    entry_type: sp.get("entry") || "middleware",
    limit: 50,
    offset: (page - 1) * 50,
  };
  const { data, isLoading, error, refetch, isFetching } = useMwExecutions(f);
  const [open, setOpen] = useState<string | null>(sp.get("exec"));
  // filtre değişince ilk sayfaya dönülür; ikisi tek güncellemede yazılır
  const upd = (k: string, v: string) => setMany({ [k]: v || null, page: null });
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Middleware" value={f.middleware ?? ""} onChange={(e) => upd("m", e.target.value)} className="w-48">
          <option value="">Tüm middleware'ler</option>
          {(cat.data?.items ?? []).map((i) => <option key={i.name} value={i.name}>{i.name}</option>)}
        </Select>
        <Select aria-label="Hook" value={f.hook ?? ""} onChange={(e) => upd("hook", e.target.value)} className="w-44">
          <option value="">Tüm hook'lar</option>
          {(hooks.data?.hooks ?? []).map((h) => <option key={h.hook} value={h.hook}>{h.hook}</option>)}
        </Select>
        <Select aria-label="Decision" value={f.decision ?? ""} onChange={(e) => upd("decision", e.target.value)} className="w-40">
          <option value="">Tüm kararlar</option>
          {Object.keys(DECISION).map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Select aria-label="Result" value={f.result ?? ""} onChange={(e) => upd("result", e.target.value)} className="w-32">
          <option value="">Tüm sonuçlar</option>
          <option value="success">success</option>
          <option value="error">error</option>
        </Select>
        <Select aria-label="Kayıt türü" value={f.entry_type} onChange={(e) => upd("entry", e.target.value)} className="w-44">
          <option value="middleware">middleware hook</option>
          <option value="call">model / tool çağrısı</option>
          <option value="agent">run kökü</option>
          <option value="all">hepsi</option>
        </Select>
        <SearchInput value={f.run_id ?? ""} onChange={(v) => upd("run_id", v)} placeholder={RUN_SEARCH_PLACEHOLDER} className="w-64" />
        <SearchInput value={f.tool_call_id ?? ""} onChange={(v) => upd("tool_call_id", v)} placeholder="tool_call_id" className="w-56" />
      </div>
      <Card>
        {isLoading ? <TableSkeleton rows={8} cols={10} /> : <ExecTable items={data?.items ?? []} onOpen={setOpen} />}
        {isFetching && !isLoading && <span className="sr-only">Yenileniyor</span>}
      </Card>
      {data && data.total > 50 && <Pagination page={page} pages={pages} total={data.total} onPage={(p) => set("page", String(p))} />}
      <ExecutionDialog id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function ExecutionDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data: e, isLoading, error, refetch } = useMwExecution(id);
  const cont = e
    ? e.outcome === "blocked" || e.outcome === "short_circuit"
      ? "engellendi (çağrı yapılmadı)"
      : e.outcome === "blocked_inner"
        ? "iç katmanda engellendi"
        : e.outcome === "error"
          ? "çağrı hata ile bitti"
          : "devam ettirildi"
    : "";
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()} title="Middleware execution" description={id ?? ""} wide>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading || !e ? (
        <TableSkeleton rows={6} cols={2} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <KV
              rows={[
                ["execution_id", <Mono key="e">{e.execution_id}</Mono>],
                ["run_id", e.run_id ? <Mono key="r">{e.run_id}</Mono> : NOT_CAPTURED],
                ["thread_id", e.thread_id ?? NOT_CAPTURED],
                ["trace_id", e.trace_id ?? NOT_CAPTURED],
                ["span_id", "desteklenmiyor"],
                ["parent_execution_id", e.parent_execution_id ? <Mono key="p">{e.parent_execution_id}</Mono> : "— (kök)"],
                ["sequence / depth", `${e.sequence} / ${e.depth}`],
                ["middleware", e.middleware ? `${e.middleware} v${e.middleware_version ?? 0}` : e.entry_type],
                ["hook", e.hook ?? "—"],
                ["target", e.target_kind ? `${e.target_kind}: ${e.target ?? "—"} (${e.connector ?? "—"})` : "—"],
                ["task", e.task ?? "—"],
                ["tool_call_id", e.tool_call_id ?? "—"],
                ["attempt_no", e.attempt_no ?? "—"],
              ]}
            />
            <KV
              rows={[
                ["start / end", `${fmtTime(e.started_at)} → ${e.ended_at ? fmtTime(e.ended_at) : NOT_CAPTURED}`],
                ["middleware overhead", ms(e.overhead_ms)],
                ["wrapped call", e.wrapped_ms == null ? "ölçülmedi (çağrı yapılmadı ya da hook çağrıyı sarmıyor)" : ms(e.wrapped_ms)],
                ["result", <ResultTag key="r" r={e.result} />],
                ["decision", <DecisionTag key="d" d={e.decision} />],
                ["outcome", cont],
                ["cache'den döndü mü", "desteklenmiyor (cache yok)"],
                ["reason", e.reason ?? "—"],
                ["error code", e.error_code ?? "—"],
                ["policy", e.policy ?? "—"],
                ["changed fields", e.changed_fields.length ? e.changed_fields.join(", ") : "—"],
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {e.links.timeline && <Link className="inline-flex items-center gap-1 underline" to={e.links.timeline}>Run Timeline <ExternalLink className="size-3" /></Link>}
            {e.links.agent_trace && <Link className="inline-flex items-center gap-1 underline" to={e.links.agent_trace}>Agent Trace <ExternalLink className="size-3" /></Link>}
            {e.links.mcp_call && <Link className="inline-flex items-center gap-1 underline" to={e.links.mcp_call}>MCP Çağrısı <ExternalLink className="size-3" /></Link>}
            {e.links.llm_monitoring && <Link className="inline-flex items-center gap-1 underline" to={e.links.llm_monitoring}>LLM Monitoring <ExternalLink className="size-3" /></Link>}
          </div>
          {e.truncated && <Notice tone="warning">Payload boyut sınırını aştı; görünüm kırpıldı (truncated).</Notice>}
          {e.payload_captured ? (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <JsonView title="Before (maskeli)" value={e.before ?? NOT_CAPTURED} />
                <JsonView title="After (maskeli)" value={e.after ?? NOT_CAPTURED} />
              </div>
              <Card>
                <CardHeader title="JSON diff" />
                <CardBody>{e.diff ? <DiffTable changes={e.diff} /> : <div className="text-xs text-muted">{NOT_CAPTURED}</div>}</CardBody>
              </Card>
            </>
          ) : (
            <Notice tone="info">Payload {NOT_CAPTURED}: varsayılan olarak yalnız metadata kaydedilir (Settings › Capture Payloads).</Notice>
          )}
          {Object.keys(e.extra ?? {}).length > 0 && <JsonView title="Ek bilgi (stream, attempts, süre dağılımı)" value={e.extra} open={1} />}
        </div>
      )}
    </Dialog>
  );
}

// ================================================================================================= Run Timeline
function TimelineTab({ range, run, onRun }: { range: MwRange; run: string | null; onRun: (r: string | null) => void }) {
  const [kind, setKind] = useState("");
  const runs = useMwRuns(range, kind || undefined);
  const cur = run ?? runs.data?.items[0]?.run_id ?? null;
  const tl = useMwTimeline(cur);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState<boolean | null>(null); // null: varsayılan (sorunsuz çağrılar kapalı)
  const [view, setView] = useState<"flow" | "tree">("flow");
  const [f, setF] = useState<TlFilter>({ only: "all", kind: "", mw: "" });
  const parallel = useMemo(() => new Set((tl.data?.parallel_groups ?? []).flat()), [tl.data]);
  const nodes = useMemo(() => flat(tl.data?.tree ?? []), [tl.data]);
  // Waterfall ölçeği: run'daki en erken başlangıç ile en geç bitiş
  const span = useMemo<Span>(() => {
    const t0 = Math.min(...nodes.map((n) => Date.parse(n.started_at)));
    const t1 = Math.max(...nodes.map((n) => Date.parse(n.ended_at ?? n.started_at)));
    return nodes.length ? { t0, t1 } : { t0: 0, t1: 1 };
  }, [nodes]);
  const mwNames = useMemo(() => [...new Set(nodes.map((n) => n.middleware).filter((x): x is string => !!x))].sort(), [nodes]);
  const tree = useMemo(() => filterTree(tl.data?.tree ?? [], f), [tl.data, f]);
  const filtered = f.only !== "all" || !!f.kind || !!f.mw;
  const callCount = nodes.filter((n) => n.entry_type === "call").length;
  const shown = flat(tree).filter((n) => n.entry_type !== "agent").length;
  if (runs.error) return <ErrorState error={runs.error} onRetry={() => runs.refetch()} />;
  return (
    <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
      <Card>
        <CardHeader
          title="Runs"
          actions={
            <Select aria-label="Run türü" value={kind} onChange={(e) => setKind(e.target.value)} className="w-32">
              <option value="">hepsi</option>
              <option value="analysis">analysis</option>
              <option value="chat_turn">chat_turn</option>
            </Select>
          }
        />
        {runs.isLoading ? (
          <TableSkeleton rows={8} cols={2} />
        ) : !runs.data?.items.length ? (
          <EmptyState title="Bu aralıkta run yok" description="Middleware kayıtları her agent çalışmasında üretilir. Zaman aralığını genişletin ya da AI Danışma'da bir soru sorun." />
        ) : (
          <ul className="max-h-[70vh] divide-y divide-line overflow-auto">
            {runs.data.items.map((r) => (
              <li key={r.execution_id}>
                <button type="button" onClick={() => onRun(r.run_id)} aria-current={r.run_id === cur}
                  className={cn("w-full px-3 py-2 text-left text-xs hover:bg-surface-2", r.run_id === cur && "bg-surface-2")}>
                  <div className="flex items-center justify-between gap-2">
                    <Mono>{short(r.run_id, 26)}</Mono>
                    <span>{r.outcome}</span>
                  </div>
                  <div className="text-muted">
                    {r.run_kind} · {fmtTime(r.started_at)} · {fmtNum(r.executions)} exec · {fmtNum(r.blocked)} block
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader
          title={cur ? `Run ${short(cur, 40)}` : "Run seçin"}
          description={tl.data ? `Sıralama: ${tl.data.ordering} · ${tl.data.count} kayıt` : undefined}
          actions={cur ? <Link className="text-xs underline" to={`/agent-trace/${encodeURIComponent(cur)}`}>Agent Trace</Link> : null}
        />
        <CardBody>
          {!cur ? (
            <EmptyState title="Run seçilmedi" />
          ) : tl.error ? (
            <ErrorState error={tl.error} onRetry={() => tl.refetch()} />
          ) : tl.isLoading || !tl.data ? (
            <TableSkeleton rows={10} cols={4} />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 text-xs text-muted">
                <span>durum: <span className="text-ink-2">{tl.data.status}</span></span>
                <span>kayıp kayıt: {tl.data.lost_records ?? NOT_CAPTURED}</span>
                {tl.data.parallel_groups.length > 0 && <span>{tl.data.parallel_groups.length} paralel tool grubu (∥ işaretli)</span>}
                <span className="ml-auto flex gap-3">
                  <button type="button" className="text-accent-text hover:underline" onClick={() => setAll(true)}>
                    Tümünü aç
                  </button>
                  <button type="button" className="text-accent-text hover:underline" onClick={() => setAll(false)}>
                    Tümünü kapat
                  </button>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="Görünüm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "flow", label: "Akış", title: "Açılan çağrı gerçek sırasıyla: giriş → guardrails → çağrı → guardrails → çıkış" },
                    { value: "tree", label: "Ağaç", title: "Kayıtlar parent / child ağacı olarak; iç içe wrapper'lar girintiyle" },
                  ]}
                />
                <Segmented
                  label="Kayıt filtresi"
                  value={f.only}
                  onChange={(only) => setF({ ...f, only })}
                  options={[
                    { value: "all", label: "Tümü" },
                    { value: "hits", label: "Yalnız müdahaleler", title: "block, modify, short_circuit kararı ya da hata içerenler" },
                  ]}
                />
                <Select aria-label="Çağrı türü" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className="w-32">
                  <option value="">model + tool</option>
                  <option value="model">yalnız model</option>
                  <option value="tool">yalnız tool</option>
                </Select>
                <Select aria-label="Middleware" value={f.mw} onChange={(e) => setF({ ...f, mw: e.target.value })} className="w-48">
                  <option value="">tüm middleware'ler</option>
                  {mwNames.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
                {filtered && (
                  <button type="button" className="text-xs text-accent-text hover:underline" onClick={() => setF({ only: "all", kind: "", mw: "" })}>
                    Filtreyi temizle
                  </button>
                )}
              </div>
              <p className="text-xs text-muted">
                Her çağrının middleware adımları kapalı gelir; block, modify ya da hata içeren çağrılar açık gelir. Sağdaki çubuk kaydın run süresi içindeki yerini gösterir;
                çağrı çubuğunda <span className="text-st-warning-ink">sarı</span> kısım middleware'lerin payıdır. {callCount} model / tool çağrısı.
              </p>
              {tl.data.parent_run && (
                <Notice tone="info">
                  Bu run bir {runKind(tl.data.parent_run.run_kind).toLocaleLowerCase("tr")} run'ının içinde çalıştı; o turun model çağrıları üst run'dadır.{" "}
                  <button type="button" className="underline" onClick={() => onRun(tl.data!.parent_run!.run_id)}>
                    Turun tamamını aç
                  </button>
                </Notice>
              )}
              {tl.data.nested_runs.length > 0 && (
                <Notice tone="info">
                  İç run'ların kayıtları başladıkları yerde bu ağaçta gösterilir. Tek başına aç:{" "}
                  {tl.data.nested_runs.map((n) => (
                    <button key={n.execution_id} type="button" className="mr-2 underline" onClick={() => onRun(n.run_id)}>
                      {n.run_kind} {short(n.run_id, 20)}
                    </button>
                  ))}
                </Notice>
              )}
              {filtered && shown === 0 ? (
                <EmptyState title="Filtreye uyan kayıt yok" description="Bu run'da seçtiğiniz ölçüte uyan çağrı ya da middleware kaydı bulunmuyor. Filtreyi temizleyin." />
              ) : (
                <ol key={`${cur}|${String(all)}`} className="space-y-0.5" aria-label="Yürütme sırası">
                  {tree.map((n) => (
                    <TreeNode key={n.execution_id} n={n} depth={0} ctx={{ parallel, onOpen: setOpen, all, view, span, runId: cur }} />
                  ))}
                </ol>
              )}
            </div>
          )}
        </CardBody>
      </Card>
      <ExecutionDialog id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** Middleware'in çağrıya müdahale ettiği kayıt: block / modify / short_circuit kararı ya da middleware hatası. */
const isHit = (n: Execution) =>
  n.entry_type === "middleware" && (n.result === "error" || n.decision === "block" || n.decision === "modify" || n.decision === "short_circuit");
const RUN_KIND: Record<string, string> = { chat_turn: "Danışma", analysis: "Analiz" };
const runKind = (k: string | null | undefined) => (k ? (RUN_KIND[k] ?? k) : "—");

interface MwPass {
  n: TimelineNode;
  /** Middleware'in sardığı model / tool çağrısı (yoksa agent seviyesinde çalışmıştır). */
  call: TimelineNode | null;
}

function flattenMw(tree: TimelineNode[]): MwPass[] {
  const out: MwPass[] = [];
  const walk = (n: TimelineNode, call: TimelineNode | null) => {
    if (n.entry_type === "middleware") out.push({ n, call });
    for (const c of n.children) walk(c, n.entry_type === "call" ? n : call);
  };
  tree.forEach((n) => walk(n, null));
  return out.sort((a, b) => a.n.sequence - b.n.sequence);
}

/** Danışma / Analiz çalıştırmasında agent'ın hangi middleware'lerden geçtiği ve hangilerine takıldığı. */
function HitsTab({ range, run, onRun, onTimeline }: { range: MwRange; run: string | null; onRun: (r: string | null) => void; onTimeline: (r: string) => void }) {
  const [kind, setKind] = useState("");
  const [onlyHit, setOnlyHit] = useState(false);
  const runs = useMwRuns(range, kind || undefined);
  const list = useMemo(() => (runs.data?.items ?? []).filter((r) => !onlyHit || r.blocked + r.errors > 0), [runs.data, onlyHit]);
  const cur = run ?? list[0]?.run_id ?? null;
  const curRow = runs.data?.items.find((r) => r.run_id === cur);
  const tl = useMwTimeline(cur);
  const [open, setOpen] = useState<string | null>(null);
  const passes = useMemo(() => flattenMw(tl.data?.tree ?? []), [tl.data]);
  const hits = useMemo(() => passes.filter((p) => isHit(p.n)), [passes]);
  const byMw = useMemo(() => {
    const m = new Map<string, { name: string; hooks: Set<string>; total: number; block: number; modify: number; short_circuit: number; error: number }>();
    for (const { n } of passes) {
      const name = n.middleware ?? "—";
      const x = m.get(name) ?? { name, hooks: new Set<string>(), total: 0, block: 0, modify: 0, short_circuit: 0, error: 0 };
      x.total++;
      if (n.hook) x.hooks.add(n.hook);
      if (n.result === "error") x.error++;
      if (n.decision === "block" || n.decision === "modify" || n.decision === "short_circuit") x[n.decision]++;
      m.set(name, x);
    }
    const hitCount = (x: { block: number; modify: number; short_circuit: number; error: number }) => x.block + x.modify + x.short_circuit + x.error;
    return [...m.values()].sort((a, b) => hitCount(b) - hitCount(a) || a.name.localeCompare(b.name));
  }, [passes]);
  if (runs.error) return <ErrorState error={runs.error} onRetry={() => runs.refetch()} />;
  const num = (v: number, tone: string) => <span className={cn("tabular-nums", v ? tone : "text-muted")}>{fmtNum(v)}</span>;
  return (
    <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
      <Card>
        <CardHeader
          title="Çalıştırmalar"
          actions={
            <Select aria-label="Çalıştırma türü" value={kind} onChange={(e) => setKind(e.target.value)} className="w-32">
              <option value="">hepsi</option>
              <option value="chat_turn">Danışma</option>
              <option value="analysis">Analiz</option>
            </Select>
          }
        />
        <label className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-xs text-ink-2">
          <input type="checkbox" checked={onlyHit} onChange={(e) => setOnlyHit(e.target.checked)} />
          Yalnız block ya da hata içerenler
        </label>
        {runs.isLoading ? (
          <TableSkeleton rows={8} cols={2} />
        ) : !list.length ? (
          <EmptyState title={onlyHit ? "Bu aralıkta block ya da hata içeren çalıştırma yok" : "Bu aralıkta çalıştırma yok"} />
        ) : (
          <ul className="max-h-[70vh] divide-y divide-line overflow-auto" aria-label="Çalıştırmalar">
            {list.map((r) => (
              <li key={r.execution_id}>
                <button type="button" onClick={() => onRun(r.run_id)} aria-current={r.run_id === cur}
                  className={cn("w-full px-3 py-2 text-left text-xs hover:bg-surface-2", r.run_id === cur && "bg-surface-2")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink">{runKind(r.run_kind)}</span>
                    <span className="text-muted">{fmtTime(r.started_at)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted">
                    <Mono>{short(r.run_id, 22)}</Mono>
                    <span>
                      {r.blocked > 0 && <span className="text-st-critical-ink">⛔ {fmtNum(r.blocked)} block</span>}
                      {r.errors > 0 && <span className="ml-2 text-st-critical-ink">✗ {fmtNum(r.errors)} hata</span>}
                      {r.blocked + r.errors === 0 && <span>block yok</span>}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader
          title={cur ? `${runKind(curRow?.run_kind ?? tl.data?.root?.run_kind)} · ${short(cur, 36)}` : "Çalıştırma seçin"}
          description={tl.data ? `durum: ${tl.data.status} · ${passes.length} middleware adımı · ${hits.length} müdahale` : undefined}
          actions={
            cur ? (
              <span className="flex gap-3 text-xs">
                <button type="button" className="underline" onClick={() => onTimeline(cur)}>Run Timeline</button>
                <Link className="underline" to={`/agent-trace/${encodeURIComponent(cur)}`}>Agent Trace</Link>
              </span>
            ) : null
          }
        />
        <CardBody>
          {!cur ? (
            <EmptyState title="Çalıştırma seçilmedi" />
          ) : tl.error ? (
            <ErrorState error={tl.error} onRetry={() => tl.refetch()} />
          ) : tl.isLoading || !tl.data ? (
            <TableSkeleton rows={8} cols={5} />
          ) : !passes.length ? (
            <EmptyState title="Bu çalıştırmada middleware kaydı yok" description="Run, middleware kaydı tutulmaya başlamadan önce çalışmış ya da model ve tool çağrısı yapmadan bitmiş olabilir." />
          ) : (
            <div className="space-y-5">
              <section>
                <h3 className="mb-1.5 text-xs font-medium text-ink">Takıldığı middleware'ler</h3>
                {!hits.length ? (
                  <Notice tone="info">Agent bu çalıştırmada hiçbir middleware'e takılmadı: {passes.length} adımın hepsi çağrıyı değiştirmeden geçirdi.</Notice>
                ) : (
                  <TableWrap>
                    <table className="data-table" aria-label="Müdahaleler">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Middleware</th>
                          <th>Hook</th>
                          <th>Çağrı</th>
                          <th>Karar</th>
                          <th>Neden</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hits.map(({ n, call }) => (
                          <tr key={n.execution_id} className="cursor-pointer" onClick={() => setOpen(n.execution_id)}>
                            <td className="text-muted tabular-nums">#{n.sequence}</td>
                            <td>
                              <button type="button" className="font-medium text-ink hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(n.execution_id); }}>
                                {n.middleware}
                              </button>
                            </td>
                            <td><Mono>{n.hook}</Mono></td>
                            <td className="text-ink-2">{call ? `${call.target_kind}: ${call.target ?? "—"}${call.task ? ` · ${call.task}` : ""}` : "agent"}</td>
                            <td>{n.result === "error" ? <ResultTag r="error" /> : <DecisionTag d={n.decision} />}</td>
                            <td className="max-w-[22rem] text-ink-2">{[n.error_code, n.reason, n.policy && `policy: ${n.policy}`, n.changed_fields.length ? `değişen: ${n.changed_fields.join(", ")}` : null].filter(Boolean).join(" · ") || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </section>
              <section>
                <h3 className="mb-1.5 text-xs font-medium text-ink">Geçtiği tüm middleware'ler</h3>
                <TableWrap>
                  <table className="data-table" aria-label="Middleware özeti">
                    <thead>
                      <tr>
                        <th>Middleware</th>
                        <th>Hook</th>
                        <th className="num">Çalışma</th>
                        <th className="num">Block</th>
                        <th className="num">Modify</th>
                        <th className="num">Short-circuit</th>
                        <th className="num">Hata</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byMw.map((x) => (
                        <tr key={x.name}>
                          <td className="font-medium text-ink">{x.name}</td>
                          <td className="text-ink-2">{[...x.hooks].join(", ")}</td>
                          <td className="num">{fmtNum(x.total)}</td>
                          <td className="num">{num(x.block, "text-st-critical-ink")}</td>
                          <td className="num">{num(x.modify, "text-st-warning-ink")}</td>
                          <td className="num">{num(x.short_circuit, "text-st-warning-ink")}</td>
                          <td className="num">{num(x.error, "text-st-critical-ink")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </section>
            </div>
          )}
        </CardBody>
      </Card>
      <ExecutionDialog id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** Dikkat gerektiren kayıt: block / modify / short_circuit kararı ya da hata (alt kayıtlar dahil). */
const needsAttention = (n: TimelineNode): boolean =>
  n.result === "error" || n.decision === "block" || n.decision === "modify" || n.decision === "short_circuit" || n.children.some(needsAttention);

interface Span {
  t0: number;
  t1: number;
}
interface TlFilter {
  only: "all" | "hits";
  kind: string;
  mw: string;
}
interface TlCtx {
  parallel: Set<string>;
  onOpen: (id: string) => void;
  all: boolean | null;
  view: "flow" | "tree";
  span: Span;
  runId: string;
}

const flat = (ns: TimelineNode[]): TimelineNode[] => ns.flatMap((n) => [n, ...flat(n.children)]);
/** Bir çağrının altındaki tüm middleware kayıtları, yürütme sırasıyla. */
const mwOf = (n: TimelineNode) => flat(n.children).filter((x) => x.entry_type === "middleware").sort((x, y) => x.sequence - y.sequence);
const intervened = (n: Execution) => n.result === "error" || n.decision === "block" || n.decision === "modify" || n.decision === "short_circuit";
/** Kararın gerekçesi: hata kodu, açıklama, policy ve değişen alanlar. */
const whyOf = (n: Execution) =>
  [n.error_code, n.reason, n.policy && `policy: ${n.policy}`, n.changed_fields.length ? `değişen: ${n.changed_fields.join(", ")}` : null].filter(Boolean).join(" · ");
const dur = (v: number | null | undefined) => (v == null ? "—" : ms(v));

function filterTree(ns: TimelineNode[], f: TlFilter): TimelineNode[] {
  return ns.flatMap((n) => {
    if (n.entry_type === "agent") return [{ ...n, children: filterTree(n.children, f) }];
    if (n.entry_type === "call") {
      const ok = (!f.kind || n.target_kind === f.kind) && (f.only === "all" || needsAttention(n)) && (!f.mw || mwOf(n).some((m) => m.middleware === f.mw));
      return ok ? [n] : [];
    }
    // çağrı dışındaki (agent seviyesindeki) middleware kaydı
    return !f.kind && (f.only === "all" || intervened(n)) && (!f.mw || n.middleware === f.mw) ? [n] : [];
  });
}

const DOT: Record<string, string> = { allow: "bg-st-good", block: "bg-st-critical", modify: "bg-st-warning", short_circuit: "bg-st-warning", not_applicable: "bg-line-strong" };
const DOT_LABEL: Record<string, string> = { allow: "geçti", block: "engelledi", modify: "değiştirdi", short_circuit: "kısa devre", not_applicable: "uygulanmadı" };

/** Kapalı çağrıda middleware zincirinin özeti: her middleware bir nokta (renk + başlık kararı söyler). */
function MwDots({ mws }: { mws: TimelineNode[] }) {
  const counts = new Map<string, number>();
  for (const m of mws) {
    const k = m.result === "error" ? "hata" : DOT_LABEL[m.decision ?? "not_applicable"];
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return (
    <span role="img" aria-label={[...counts].map(([k, v]) => `${v} ${k}`).join(", ")} className="flex shrink-0 items-center gap-0.5">
      {mws.map((m) => (
        <span key={m.execution_id} title={`${m.middleware}: ${m.result === "error" ? "hata" : (m.decision ?? "—")}`}
          className={cn("size-1.5 rounded-full", m.result === "error" ? "bg-st-critical" : DOT[m.decision ?? "not_applicable"])} />
      ))}
    </span>
  );
}

/** Waterfall çubuğu: kaydın run süresi içindeki yeri. Çağrıda sarı kısım middleware'lerin payıdır. */
function SpanBar({ n, span }: { n: TimelineNode; span: Span }) {
  const s = Date.parse(n.started_at);
  const e = n.ended_at ? Date.parse(n.ended_at) : s;
  const total = Math.max(1, span.t1 - span.t0);
  const left = Math.min(99, Math.max(0, ((s - span.t0) / total) * 100));
  const width = Math.min(100 - left, Math.max(0, ((e - s) / total) * 100));
  const share = mwShare(n);
  return (
    <span aria-hidden className="relative hidden h-2.5 w-36 shrink-0 overflow-hidden rounded-sm bg-surface-2 lg:block">
      <span
        className={cn("absolute inset-y-0 min-w-[2px] overflow-hidden rounded-sm", n.entry_type === "call" ? "bg-accent/70" : n.entry_type === "agent" ? "bg-line-strong" : intervened(n) ? "bg-st-warning" : "bg-st-good/60")}
        style={{ left: `${left}%`, width: `${width}%` }}
      >
        {share != null && <span className="absolute inset-y-0 left-0 min-w-[2px] bg-st-warning" style={{ width: `${share * 100}%` }} />}
      </span>
    </span>
  );
}

/** Çağrı süresinde middleware'lerin payı (0–1); ölçüm yoksa null. */
function mwShare(n: TimelineNode): number | null {
  if (n.entry_type !== "call" || n.overhead_ms == null || n.wrapped_ms == null) return null;
  const sum = n.overhead_ms + n.wrapped_ms;
  return sum > 0 ? n.overhead_ms / sum : null;
}
const pct = (v: number) => `%${fmtNum(v * 100, v < 0.1 ? 1 : 0)}`;

function Tag({ children, title }: { children: ReactNode; title?: string }) {
  return <span title={title} className="shrink-0 rounded border border-line px-1 text-2xs text-muted">{children}</span>;
}

/** Satırın süre metni: çağrıda asıl çağrı + middleware payı, wrap middleware'de giriş / çıkış ayrımı. */
function DurText({ n }: { n: TimelineNode }) {
  const share = mwShare(n);
  if (n.entry_type === "call")
    return (
      <span className="w-40 shrink-0 text-right text-muted tabular-nums" title="asıl çağrı süresi · middleware toplamı (payı)">
        {dur(n.wrapped_ms)} · mw {dur(n.overhead_ms)}{share != null ? ` (${pct(share)})` : ""}
      </span>
    );
  if (n.pre_ms != null || n.post_ms != null)
    return (
      <span className="w-40 shrink-0 text-right text-muted tabular-nums" title="giriş (çağrıdan önce) / çıkış (çağrıdan sonra) süresi">
        ↓ {dur(n.pre_ms)} ↑ {dur(n.post_ms)}
      </span>
    );
  return <span className="w-40 shrink-0 text-right text-muted tabular-nums" title="middleware süresi">{n.overhead_ms != null ? ms(n.overhead_ms) : ""}</span>;
}

function TreeNode({ n, depth, ctx }: { n: TimelineNode; depth: number; ctx: TlCtx }) {
  // Model / tool çağrısının altındaki middleware zinciri daraltılabilir
  const collapsible = n.entry_type === "call" && n.children.length > 0;
  const attention = collapsible && needsAttention(n);
  const [own, setOwn] = useState<boolean | null>(null);
  const isOpen = !collapsible || (own ?? ctx.all ?? attention);
  const mws = collapsible ? mwOf(n) : [];
  const label =
    n.entry_type === "agent"
      ? `agent ${n.run_kind ?? ""} — ${n.outcome ?? ""}${n.nested ? ` · ${short(n.run_id, 30)}` : ""}`
      : n.entry_type === "call"
        ? `${n.target_kind} çağrısı: ${n.target ?? "—"}${n.task ? ` · ${n.task}` : ""}`
        : `${n.hook} › ${n.middleware}`;
  // Gerekçe: middleware satırında her zaman; çağrı satırında yalnız kapalıyken ya da kararı guardrails verdiyse
  const why = n.entry_type === "middleware" || (n.entry_type === "call" && (!isOpen || n.policy === "guardrails")) ? whyOf(n) : "";
  return (
    <li>
      <div className="flex items-start" style={{ paddingLeft: `${depth * 16 + 4}px` }}>
        {collapsible ? (
          <button type="button" onClick={() => setOwn(!isOpen)} aria-expanded={isOpen} aria-label={`${n.target ?? "çağrı"}: middleware adımlarını ${isOpen ? "kapat" : "aç"}`}
            className="mt-0.5 shrink-0 rounded p-0.5 text-muted hover:bg-surface-2 hover:text-ink">
            {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
        ) : (
          <span className="w-[18px] shrink-0" />
        )}
        <button type="button" onClick={() => ctx.onOpen(n.execution_id)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-surface-2">
          <span className="w-8 shrink-0 text-right text-muted tabular-nums">#{n.sequence}</span>
          {ctx.parallel.has(n.execution_id) && <span title="Paralel çalışan tool çağrısı" aria-label="paralel">∥</span>}
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={cn("truncate", n.entry_type !== "middleware" && "font-medium text-ink")}>{label}</span>
              {n.nested && <Tag title="Üst run'ın başlattığı iç run; sıra numaraları bu run'a özgüdür">iç run</Tag>}
              {n.stream && <Tag title="Yanıt parça parça (streaming) alındı">stream</Tag>}
              {n.entry_type === "call" && (n.attempts ?? 0) > 1 && <Tag title="Çağrı yeniden denendi">{n.attempts} deneme</Tag>}
              {n.entry_type === "middleware" && (n.attempt_no ?? 0) > 1 && <Tag title="Bu kayıt çağrının kaçıncı denemesinde yazıldı">{n.attempt_no}. deneme</Tag>}
            </span>
            {why && <span className="block truncate text-muted" title={why}>{why}</span>}
          </span>
          {collapsible && !isOpen && (
            <>
              <MwDots mws={mws} />
              <span className="shrink-0 text-muted">{mws.length} middleware</span>
            </>
          )}
          {n.decision && <DecisionTag d={n.decision} />}
          {n.result === "error" && <ResultTag r="error" />}
          <DurText n={n} />
          <SpanBar n={n} span={ctx.span} />
        </button>
      </div>
      {n.children.length > 0 && isOpen && (collapsible && ctx.view === "flow" ? (
        <CallFlow call={n} depth={depth + 1} ctx={ctx} />
      ) : (
        <ol>
          {n.children.map((c) => (
            <TreeNode key={c.execution_id} n={c} depth={depth + 1} ctx={ctx} />
          ))}
        </ol>
      ))}
    </li>
  );
}

/** Akış adımı: solda aşama etiketi, ortada içerik, sağda süre. `onClick` varsa kayıt detayını açar. */
function FlowStep({ depth, phase, onClick, dim, right, children }: { depth: number; phase: string; onClick?: () => void; dim?: boolean; right?: ReactNode; children: ReactNode }) {
  const body = (
    <>
      <span className="w-20 shrink-0 text-2xs tracking-wide text-muted uppercase">{phase}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {right != null && <span className="shrink-0 text-right text-muted tabular-nums">{right}</span>}
    </>
  );
  const cls = cn("flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left text-xs", dim && "opacity-60");
  return (
    <li className="flex" style={{ paddingLeft: `${depth * 16 + 22}px` }}>
      {onClick ? (
        <button type="button" onClick={onClick} className={cn(cls, "hover:bg-surface-2")}>{body}</button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

const GR_TONE: Record<string, string> = { blocked: "text-st-critical-ink", redacted: "text-st-warning-ink", sanitized: "text-st-warning-ink", warned: "text-st-warning-ink" };

/** Bir çağrının gerçek sırası: before → wrap girişleri (dıştan içe) → guardrails → çağrı → guardrails → wrap çıkışları
 *  (içten dışa) → after. Yalnız kaydı olan adımlar çizilir; çalışmayan adım "çalışmadı" olarak yazılır. */
function CallFlow({ call, depth, ctx }: { call: TimelineNode; depth: number; ctx: TlCtx }) {
  const mws = mwOf(call);
  const before = mws.filter((m) => m.hook?.startsWith("before"));
  const wraps = mws.filter((m) => m.hook?.startsWith("wrap")).sort((x, y) => x.depth - y.depth);
  const after = mws.filter((m) => m.hook?.startsWith("after"));
  // Zinciri durduran middleware: sonraki adımlar (guardrails, çağrı) hiç çalışmaz
  const stopper = mws.find((m) => m.outcome === "blocked" || m.outcome === "short_circuit") ?? null;
  const model = call.target_kind === "model";
  const gr = call.guardrails ?? [];
  const reqG = gr.filter((g) => g.stage.endsWith("request"));
  const resG = gr.filter((g) => !g.stage.endsWith("request"));
  const grStop = !stopper && ((call.policy === "guardrails" && call.decision === "block") || reqG.some((g) => g.decision === "blocked" && g.enforced));
  const sent = !stopper && !grStop;
  const resRan = sent && call.result !== "error" && !(model && call.stream);
  const grLink = (
    <Link className="shrink-0 underline" to={`/guardrails?tab=logs&run_id=${encodeURIComponent(call.run_id ?? ctx.runId)}`} title="Bu run'ın guardrail değerlendirmeleri">
      kayıtlar
    </Link>
  );
  const grStep = (stage: string, items: typeof gr, key: string) => (
    <FlowStep key={key} depth={depth} phase="guardrails">
      <span className="shrink-0 text-ink-2">Guardrails · {stage}</span>
      {items.length ? (
        <span className="min-w-0 truncate" title={items.map((g) => `${g.policy_key}: ${g.decision}${g.reason ? ` — ${g.reason}` : ""}`).join("\n")}>
          {items.map((g) => (
            <span key={g.evaluation_id} className={cn("mr-2", GR_TONE[g.decision] ?? "text-ink-2")}>
              {g.policy_key}: {g.decision}{g.enforced ? "" : " (monitor)"}{g.reason ? ` — ${g.reason}` : ""}
            </span>
          ))}
        </span>
      ) : (
        <span className="min-w-0 truncate text-muted">bu çağrıya bağlı ihlal kaydı yok</span>
      )}
      {grLink}
    </FlowStep>
  );
  const mwStep = (m: TimelineNode, phase: string, exit = false) => {
    const why = exit ? "" : whyOf(m);
    return (
      <FlowStep key={`${m.execution_id}${exit ? "-out" : ""}`} depth={depth} phase={phase} onClick={() => ctx.onOpen(m.execution_id)}
        right={exit ? dur(m.post_ms) : dur(m.pre_ms ?? m.overhead_ms)}>
        {!exit && <span className="w-8 shrink-0 text-right text-muted tabular-nums">#{m.sequence}</span>}
        {exit && <span className="w-8 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{exit ? m.middleware : `${m.hook} › ${m.middleware}`}</span>
            {!exit && (m.attempt_no ?? 0) > 1 && <Tag title="Bu kayıt çağrının kaçıncı denemesinde yazıldı">{m.attempt_no}. deneme</Tag>}
          </span>
          {why && <span className="block truncate text-muted" title={why}>{why}</span>}
        </span>
        {!exit && m.decision && <DecisionTag d={m.decision} />}
        {!exit && m.result === "error" && <ResultTag r="error" />}
      </FlowStep>
    );
  };
  return (
    <ol aria-label={`${call.target ?? "çağrı"} akışı`} className="border-l border-line" style={{ marginLeft: `${depth * 16 + 2}px` }}>
      {before.map((m) => mwStep(m, "before"))}
      {wraps.map((m) => mwStep(m, "↓ giriş"))}
      {stopper ? (
        <FlowStep depth={depth} phase="çağrı" dim>
          <span className="truncate">Guardrails ve {model ? "model" : "tool"} çağrısı çalışmadı: zinciri {stopper.middleware} durdurdu</span>
        </FlowStep>
      ) : (
        <>
          {grStep(model ? "llm_request" : "mcp_request", reqG, "gr-req")}
          <FlowStep depth={depth} phase="çağrı" dim={!sent} right={sent ? dur(call.wrapped_ms) : undefined}>
            <span className={cn("truncate", sent && "font-medium text-ink")}>
              {sent ? `${model ? "Model" : "Tool"} çağrısı: ${call.target ?? "—"}` : `${model ? "Model" : "Tool"} çağrısı gönderilmedi: guardrails engelledi`}
            </span>
            {sent && (call.attempts ?? 0) > 1 && <Tag title="Çağrı yeniden denendi">{call.attempts} deneme</Tag>}
            {sent && call.result === "error" && <ResultTag r="error" />}
          </FlowStep>
          {resRan ? (
            grStep(model ? "llm_response" : "mcp_response", resG, "gr-res")
          ) : sent && model && call.stream ? (
            <FlowStep depth={depth} phase="guardrails" dim>
              <span className="truncate">Streaming yanıtı çağrı sırasında denetlenmez; tur sonunda final_output aşamasından geçer</span>
            </FlowStep>
          ) : null}
        </>
      )}
      {[...wraps].reverse().filter((m) => m !== stopper).map((m) => mwStep(m, "↑ çıkış", true))}
      {after.map((m) => mwStep(m, "after"))}
    </ol>
  );
}

// ================================================================================================= Dry-run
function DryRunTab() {
  const cat = useMwCatalog("24h");
  const run = useDryRun();
  const items = cat.data?.items ?? [];
  const [name, setName] = useState("tool_param_validation");
  const m = items.find((i) => i.name === name);
  const [hook, setHook] = useState("wrap_tool_call");
  const [target, setTarget] = useState("execute-dql");
  const [connector, setConnector] = useState("dynatrace");
  const [dql, setDql] = useState("fetch logs | limit 10");
  const [message, setMessage] = useState("");
  const [state, setState] = useState("");
  const [params, setParams] = useState("");
  useEffect(() => {
    if (m && !m.hooks.includes(hook)) setHook(m.hooks[0]);
  }, [m, hook]);
  const submit = () => {
    let p: Record<string, unknown> | undefined;
    let st: Record<string, number> | undefined;
    try {
      p = params.trim() ? JSON.parse(params) : undefined;
      st = state.trim() ? JSON.parse(state) : undefined;
    } catch {
      errorToast(new Error("Parametre / state geçerli JSON olmalı"));
      return;
    }
    const isTool = hook === "wrap_tool_call";
    run.mutate({
      name,
      hook,
      input: isTool ? { kind: "tool", target, connector, dql } : { kind: "model", target: "model", task: "dry_run", ...(message ? { messages: [["human", message]] } : {}) },
      params: p,
      state: st,
    });
  };
  const r = run.data;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader title="Sentetik girdi" description="Gerçek LLM / MCP çağrısı ve yan etki yoktur; kayıt üretmez" />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Middleware">
              <Select value={name} onChange={(e) => setName(e.target.value)}>
                {items.map((i) => <option key={i.name} value={i.name}>{i.name} ({i.dry_run})</option>)}
              </Select>
            </FormField>
            <FormField label="Hook">
              <Select value={hook} onChange={(e) => setHook(e.target.value)}>
                {(m?.hooks ?? [hook]).map((h) => <option key={h} value={h}>{h}</option>)}
              </Select>
            </FormField>
          </div>
          {hook === "wrap_tool_call" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Connector"><Input value={connector} onChange={(e) => setConnector(e.target.value)} /></FormField>
                <FormField label="Tool"><Input value={target} onChange={(e) => setTarget(e.target.value)} /></FormField>
              </div>
              <FormField label="DQL"><Textarea rows={3} value={dql} onChange={(e) => setDql(e.target.value)} /></FormField>
              <FormField label='State (JSON, ör. {"queries_used": 40, "max_queries": 40})'><Input value={state} onChange={(e) => setState(e.target.value)} /></FormField>
            </>
          ) : (
            <FormField label="Model mesajı (human)"><Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} /></FormField>
          )}
          <FormField label="Parametre override (JSON, isteğe bağlı)"><Input value={params} onChange={(e) => setParams(e.target.value)} placeholder='{"max_chars": 2000}' /></FormField>
          <Button variant="primary" onClick={submit} loading={run.isPending}>
            <FlaskConical /> Dry-run
          </Button>
          {run.error && <Notice tone="critical">{errText(run.error)}</Notice>}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Sonuç" />
        <CardBody>
          {!r ? (
            <div className="text-xs text-muted">Henüz çalıştırılmadı</div>
          ) : !r.supported ? (
            <Notice tone="warning">Dry-run desteklenmiyor: {r.reason}</Notice>
          ) : r.param_errors ? (
            <Notice tone="critical">Parametre doğrulama hatası: {r.param_errors.join("; ")}</Notice>
          ) : (
            <div className="space-y-3">
              <KV
                rows={[
                  ["mode", r.mode === "simulated" ? "simulated (dış çağrının yerine sentetik girdi)" : r.mode],
                  ["hook", r.hook],
                  ["decision", <DecisionTag key="d" d={r.decision} />],
                  ["reason", r.reason ?? "—"],
                  ["code", r.code ?? "—"],
                  ["changed fields", r.changed_fields?.length ? r.changed_fields.join(", ") : "—"],
                  ["policy", r.policy ?? "—"],
                  ["error", r.error ?? "—"],
                  ["duration", ms(r.duration_ms)],
                ]}
              />
              <div className="grid gap-3 lg:grid-cols-2">
                <JsonView title="Before (maskeli)" value={r.before} />
                <JsonView title="After (maskeli)" value={r.after} />
              </div>
              <p className="flex items-center gap-1 text-xs text-muted"><ShieldCheck className="size-3" aria-hidden /> {r.note}</p>
            </div>
          )}
          <Badge className="mt-3">Kayıtlı middleware dışında hiçbir kod çalıştırılmaz</Badge>
        </CardBody>
      </Card>
    </div>
  );
}
