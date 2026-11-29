import { Link } from "react-router";
import { AppTag, InvestigationStatusBadge, SeverityBadge, INV_STATUS_LABEL, SEVERITY_LABEL } from "@/components/badges";
import { AppSelect, SearchInput } from "@/components/filters";
import { RiskValue } from "@/components/risk";
import { FilterBar, SortTh, TableWrap, useUrlFilters } from "@/components/table";
import { Card, Input, Label, Segmented, Select } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Page, PageHeader, Pagination, TableSkeleton } from "@/components/ui/states";
import { useInvestigations } from "@/hooks/queries";
import { toNum } from "@/lib/risk";
import { MECHANISM_LABEL, mechanismLabel } from "@/lib/steps";
import { danismaId, fmtDuration, fmtPct, fmtTime, incelemeId, KAYNAK_TR } from "@/lib/utils";
import type { InvestigationStatus, Severity } from "@/types/api";

const TRIGGER_TR = KAYNAK_TR;
const FILTER_TR: Record<string, string> = { ...KAYNAK_TR, manual: "Manuel İnceleme", scheduled: "Periyodik İncelemeler", watch: "Sağlık Kontrolü" };
const TRIGGER_OPTIONS = [{ value: "", label: "Tümü" }, ...Object.entries(FILTER_TR).map(([value, label]) => ({ value, label }))];

/** İncelenen zaman aralığı: bitiş aynı gündeyse yalnız saat yazılır. */
function windowText(start: string, end: string): string {
  const a = fmtTime(start);
  const b = fmtTime(end);
  return a.slice(0, 10) === b.slice(0, 10) ? `${a} – ${fmtTime(end, false)}` : `${a} – ${b}`;
}

function Apps({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="text-xs text-muted">—</span>;
  return (
    <div className="flex flex-wrap gap-x-2">
      {ids.map((a) => (
        <AppTag key={a} id={a} />
      ))}
    </div>
  );
}
const FILTER_KEYS = ["q", "app", "status", "severity", "mechanism", "trigger", "from", "to"];

/** Tarih alanı (yerel gün) → UTC ISO */
const dayIso = (d: string, end = false) => (d ? new Date(`${d}T${end ? "23:59:59" : "00:00:00"}`).toISOString() : undefined);

export default function HistoryPage() {
  const { get: g, set, clear } = useUrlFilters();
  const page = Number(g("page") || 1);
  const sort = g("sort") || "-created_at";
  const params = {
    application_id: g("app"),
    status: g("status"),
    severity: g("severity"),
    mechanism: g("mechanism"),
    trigger: g("trigger"),
    q: g("q"),
    since: dayIso(g("from")),
    until: dayIso(g("to"), true),
    page,
    size: 50,
    sort,
  };
  const { data, isLoading, error, refetch, isFetching } = useInvestigations(params);
  const active = FILTER_KEYS.filter((k) => g(k)).length;

  return (
    <Page>
      <PageHeader title="İncelemeler" description="Agent'ın yaptığı tüm incelemeler: danışmadan başlatılanlar, manuel incelemeler, periyodik incelemeler ve sağlık kontrolleri" />
      <Card>
        <FilterBar
          active={active}
          onClear={() => clear(FILTER_KEYS)}
          right={data && <span className="text-xs text-muted tabular-nums">{data.total} inceleme</span>}
          more={
            <>
              <div>
                <Label htmlFor="f-mech">Problem</Label>
                <Select id="f-mech" value={g("mechanism")} onChange={(e) => set("mechanism", e.target.value)} className="w-56">
                  <option value="">Tümü</option>
                  {Object.entries(MECHANISM_LABEL).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="f-from">Başlangıç</Label>
                <Input id="f-from" type="date" value={g("from")} onChange={(e) => set("from", e.target.value)} className="w-36" />
              </div>
              <div>
                <Label htmlFor="f-to">Bitiş</Label>
                <Input id="f-to" type="date" value={g("to")} onChange={(e) => set("to", e.target.value)} className="w-36" />
              </div>
            </>
          }
        >
          <Segmented label="kaynak" value={g("trigger")} onChange={(v) => set("trigger", v)} options={TRIGGER_OPTIONS} />
          <SearchInput value={g("q")} onChange={(v) => set("q", v)} placeholder="Başlık, Root Cause, açıklama ya da ID (DNS-, MNL-, PRD-, SGK-)…" />
          <AppSelect value={g("app")} onChange={(v) => set("app", v)} />
          <Select aria-label="durum" value={g("status")} onChange={(e) => set("status", e.target.value)} className="w-36">
            <option value="">Tüm durumlar</option>
            {(Object.keys(INV_STATUS_LABEL) as InvestigationStatus[]).map((s) => (
              <option key={s} value={s}>
                {INV_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
          <Select aria-label="önem" value={g("severity")} onChange={(e) => set("severity", e.target.value)} className="w-32">
            <option value="">Tüm önemler</option>
            {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABEL[s]}
              </option>
            ))}
          </Select>
        </FilterBar>
        {isLoading ? (
          <TableSkeleton />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : !data?.items.length ? (
          <EmptyState title="Kayıt bulunamadı" description={active ? "Filtreleri değiştirmeyi ya da temizlemeyi deneyin." : "Henüz inceleme yok. AI Danışma ekranından bir soru sorun."} />
        ) : (
          <>
            <TableWrap fetching={isFetching}>
              <table className="data-table">
                <thead>
                  <tr>
                    <SortTh field="title" sort={sort} onSort={(s) => set("sort", s)}>
                      İnceleme
                    </SortTh>
                    <th title="İncelemeyi başlatan ve ID'si: danışma (DNS-), manuel inceleme (MNL-), periyodik inceleme (PRD-), sağlık kontrolü (SGK-, eşik aşıldığında otomatik)">Kaynak</th>
                    <th title="Sorunun kaynağı olarak tespit edilen uygulamalar">Etki eden</th>
                    <th title="Sorundan etkilenen uygulamalar">Etkilenen</th>
                    <th>Problem</th>
                    <SortTh field="severity" sort={sort} onSort={(s) => set("sort", s)}>
                      Önem
                    </SortTh>
                    <SortTh field="risk_score" sort={sort} onSort={(s) => set("sort", s)} num>
                      Risk
                    </SortTh>
                    <th className="num" title="Analizin dayandığı verinin ne kadarının okunabildiği">Coverage</th>
                    <SortTh field="status" sort={sort} onSort={(s) => set("sort", s)}>
                      Durum
                    </SortTh>
                    <SortTh field="duration_ms" sort={sort} onSort={(s) => set("sort", s)} num>
                      Süre
                    </SortTh>
                    <SortTh field="created_at" sort={sort} onSort={(s) => set("sort", s)} num>
                      Başlangıç
                    </SortTh>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((i) => (
                    <tr key={i.id}>
                      <td className="primary max-w-sm">
                        <Link to={`/investigations/${i.id}`} className="block truncate hover:underline" title={i.title}>
                          {i.title}
                        </Link>
                        {i.status === "FAILED" && i.error ? (
                          <div className="truncate text-2xs text-ink-2" title={i.error}>
                            Hata: {i.error}
                          </div>
                        ) : (
                          i.root_cause_hypothesis && (
                            <div className="truncate text-2xs text-ink-2" title={i.root_cause_hypothesis}>
                              {i.root_cause_hypothesis}
                            </div>
                          )
                        )}
                        <div className="text-2xs text-muted tabular-nums" title="İncelenen zaman aralığı">
                          {windowText(i.window_start, i.window_end)}
                        </div>
                      </td>
                      <td className="text-xs whitespace-nowrap">
                        <div>{TRIGGER_TR[i.trigger] ?? i.trigger}</div>
                        {i.conversation_id ? (
                          <Link to={`/investigate/${i.conversation_id}`} className="font-mono text-2xs text-accent-text hover:underline" title="Bu incelemeyi başlatan danışmayı aç">
                            {danismaId(i.conversation_id)}
                          </Link>
                        ) : (
                          incelemeId(i.trigger, i.id) && <div className="font-mono text-2xs text-muted">{incelemeId(i.trigger, i.id)}</div>
                        )}
                      </td>
                      <td>
                        <Apps ids={i.source_apps} />
                      </td>
                      <td>
                        <Apps ids={i.affected_apps} />
                      </td>
                      <td className="text-xs">{mechanismLabel(i.primary_mechanism)}</td>
                      <td>
                        <SeverityBadge severity={i.severity} />
                      </td>
                      <td className="num">
                        <RiskValue score={toNum(i.risk_score)} />
                      </td>
                      <td className="num">{fmtPct(toNum(i.data_coverage), 0)}</td>
                      <td>
                        <InvestigationStatusBadge status={i.status} />
                      </td>
                      <td className="num text-xs">{fmtDuration(i.duration_ms)}</td>
                      <td className="num text-xs text-muted">{fmtTime(i.created_at)}</td>
                    </tr>
                  ))}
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
