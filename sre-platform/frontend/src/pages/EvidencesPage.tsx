/* Evidence: tüm investigation'lardaki evidence kayıtlarında kimlikle (ev-…) arama ve kayıt ayrıntısı. */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { AppTag } from "@/components/badges";
import { SearchInput } from "@/components/filters";
import { JsonView } from "@/components/JsonView";
import { FilterBar, TableWrap, useUrlFilters } from "@/components/table";
import { Card } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Page, PageHeader, Pagination, TableSkeleton } from "@/components/ui/states";
import { api } from "@/services/api";
import { cn, fmtDuration, fmtTime } from "@/lib/utils";
import type { Evidence } from "@/types/api";

export interface EvidenceHit extends Evidence {
  created_at: string | null;
  investigation: { id: string; title: string; run_id: string; trigger: string; status: string; window_start: string; window_end: string };
  tool: { step: string | null; tool_name: string; result_status: string | null; record_count: number | null; duration_ms: number | null; started_at: string | null } | null;
}
interface EvidencePage {
  items: EvidenceHit[];
  total: number;
  page: number;
  pages: number;
}

const STATUS_TR: Record<string, string> = {
  OK: "veri var",
  EMPTY: "veri yok",
  true_zero: "değer sıfır",
  PERMISSION: "yetki yok",
  ERROR: "hata",
  TIMEOUT: "Timeout",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-1 text-[13px]">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

function Detail({ e }: { e: EvidenceHit }) {
  return (
    <Card className="p-4" aria-label="evidence ayrıntısı">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="font-mono text-sm font-semibold text-ink">{e.evidence_key}</h2>
        <span className="text-xs text-muted">
          {e.evidence_type} · {e.signal ?? "—"}
        </span>
      </div>
      {e.content && <p className="mb-3 text-[13px] text-ink-2">{e.content}</p>}
      <dl className="divide-y divide-line">
        <Field label="Investigation">
          <Link to={`/investigations/${e.investigation.id}`} className="text-accent-text hover:underline">
            {e.investigation.title}
          </Link>
          <div className="text-xs text-muted">
            {e.investigation.trigger} · {e.investigation.status} · run {e.investigation.run_id}
          </div>
        </Field>
        <Field label="İncelenen aralık">
          {fmtTime(e.investigation.window_start)} → {fmtTime(e.investigation.window_end)}
        </Field>
        <Field label="Veri durumu">{e.data_status ? `${STATUS_TR[e.data_status] ?? e.data_status} (${e.data_status})` : "—"}</Field>
        <Field label="Uygulama">{e.application_id ? <AppTag id={e.application_id} /> : "—"}</Field>
        <Field label="Kaynak">{e.source}</Field>
        {e.tool && (
          <Field label="Tool çağrısı">
            {e.tool.tool_name}
            {e.tool.step ? ` · ${e.tool.step} adımı` : ""} · {e.tool.record_count ?? "—"} kayıt · {e.tool.duration_ms != null ? fmtDuration(e.tool.duration_ms) : "—"}
          </Field>
        )}
        <Field label="Kayıt zamanı">{fmtTime(e.created_at)}</Field>
        {e.dynatrace_query_id && <Field label="Dynatrace query">{<span className="font-mono text-xs">{e.dynatrace_query_id}</span>}</Field>}
        {e.trace_id && <Field label="Trace">{<span className="font-mono text-xs">{e.trace_id}</span>}</Field>}
        {e.metric_name && <Field label="Metric">{e.metric_name}</Field>}
        {e.entity_id && <Field label="Entity">{<span className="font-mono text-xs">{e.entity_id}</span>}</Field>}
      </dl>
      {e.query_reference && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-medium text-ink">Çalıştırılan DQL</div>
          <pre className="max-h-64 overflow-auto rounded-md border border-line bg-surface-2 p-2 font-mono text-[11.5px] whitespace-pre-wrap text-ink-2">{e.query_reference}</pre>
        </div>
      )}
      {Object.keys(e.metadata ?? {}).length > 0 && <JsonView className="mt-3" title="Ek bilgi (metadata)" value={e.metadata} open={1} />}
    </Card>
  );
}

export default function EvidencesPage() {
  const { get: g, set, clear } = useUrlFilters();
  const q = g("q");
  const page = Number(g("page") || 1);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["evidence", q, page],
    queryFn: () => api.get<EvidencePage>(`/evidence?q=${encodeURIComponent(q)}&page=${page}&size=50`),
    placeholderData: keepPreviousData,
  });
  const items = data?.items ?? [];
  const selId = g("sel");
  // Tek sonuç varsa (kimlikle tam arama) ayrıntı doğrudan açılır
  const selected = items.find((e) => e.id === selId) ?? (items.length === 1 ? items[0] : undefined);
  return (
    <Page>
      <PageHeader title="Evidence" description="Agent'ın bulgularını dayandırdığı kayıtlar. Yanıtlarda geçen kimliği (ör. ev-d9b741f6b5) yazıp arayın." />
      <Card>
        <FilterBar active={q ? 1 : 0} onClear={() => clear(["q", "page", "sel"])} right={data && <span className="text-xs text-muted tabular-nums">{data.total} kayıt</span>}>
          <SearchInput value={q} onChange={(v) => set("q", v.trim())} placeholder="ev-… kimliği, sinyal ya da özet" className="w-80" />
        </FilterBar>
        {isLoading ? (
          <TableSkeleton />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : !items.length ? (
          <EmptyState title={q ? "Eşleşen evidence yok" : "Evidence kaydı yok"} description={q ? `"${q}" ile eşleşen kayıt bulunamadı. Kimliği yanıttaki haliyle (ev-…) yazın.` : "Bir analiz çalıştığında toplanan evidence burada listelenir."} />
        ) : (
          <>
            <TableWrap fetching={isFetching}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kimlik</th>
                    <th>Sinyal</th>
                    <th>Durum</th>
                    <th>Özet</th>
                    <th>Investigation</th>
                    <th className="num">Zaman</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e.id} className={cn("cursor-pointer", selected?.id === e.id && "bg-surface-2")} onClick={() => set("sel", e.id)}>
                      <td className="primary font-mono text-xs">{e.evidence_key}</td>
                      <td className="text-xs">{e.signal ?? "—"}</td>
                      <td className="text-xs">{e.data_status ? (STATUS_TR[e.data_status] ?? e.data_status) : "—"}</td>
                      <td className="max-w-md truncate text-xs text-ink-2">{e.content ?? "—"}</td>
                      <td className="max-w-xs truncate text-xs">{e.investigation.title}</td>
                      <td className="num text-xs text-muted">{fmtTime(e.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <Pagination page={data!.page} pages={data!.pages} total={data!.total} onPage={(p) => set("page", String(p))} />
          </>
        )}
      </Card>
      {selected && <Detail e={selected} />}
    </Page>
  );
}
