/* Kimlik arama: herhangi bir kimliği (Danışma, sohbet turu, analiz, inceleme) yazınca ne olduğunu ve aynı işe ait
   diğer kimlikleri gösterir; her ekrana o kimlikle giden bağlantıları verir. */
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { IdKindBadge, IdTag } from "@/components/IdTag";
import { Button, Card, CardHeader, Input } from "@/components/ui/primitives";
import { EmptyState, ErrorState, Notice, Page, PageHeader, TableSkeleton } from "@/components/ui/states";
import { ID_KIND_HINT, ID_KIND_LABEL, type IdKind } from "@/lib/ids";
import { fmtTime, qs } from "@/lib/utils";
import { api } from "@/services/api";

export interface IdLookup {
  query: string;
  kind: IdKind;
  label: string;
  conversations: { id: string; display_id: string; title: string; thread_id: string }[];
  investigations: { id: string; display_id: string; title: string; run_id: string; status: string }[];
  runs: { run_id: string; kind: IdKind; label: string; status: string; started_at: string | null; parent_run_id: string | null; matched: boolean }[];
  run_ids: string[];
}

const GLOSSARY: IdKind[] = ["conversation", "chat_turn", "analysis", "investigation"];
const EXAMPLE: Partial<Record<IdKind, string>> = {
  conversation: "DNS-3C3C34C8",
  chat_turn: "chat-e5378384-92a3-…",
  analysis: "rep-20261203-152400-8a73f1 · chat-20261203-152400-8a73f1",
  investigation: "MNL-1A2B3C4D · PRD-… · SGK-…",
};

/** O kimlikle açılan ekranlar. Liste ekranları bağlı çalıştırmaları da getirir; hangi kimliğin verildiği fark etmez. */
function screens(id: string): { label: string; to: string; note: string }[] {
  const e = encodeURIComponent(id);
  return [
    { label: "Agent Trace", to: `/agent-trace${qs({ q: id })}`, note: "node'lar, state, olaylar" },
    { label: "MCP Çağrıları", to: `/mcp-calls?run_id=${e}`, note: "Dynatrace query'leri" },
    { label: "Guardrails", to: `/guardrails?tab=logs&run_id=${e}`, note: "policy kontrolleri" },
    { label: "Context Windows", to: `/context-windows?run_id=${e}`, note: "model çağrılarının doluluğu" },
    { label: "Agent Memory", to: `/agent-memory?tab=retrieval&run_id=${e}`, note: "memory okumaları" },
  ];
}

export default function IdLookupPage() {
  const [sp, setSp] = useSearchParams();
  const q = (sp.get("q") ?? "").trim();
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const res = useQuery({ queryKey: ["id-lookup", q], queryFn: () => api.get<IdLookup>(`/id-lookup${qs({ q })}`), enabled: q.length >= 3 });
  const d = res.data;
  const found = d && d.kind !== "unknown";
  return (
    <Page>
      <PageHeader
        title="Kimlik arama"
        description="Elindeki kimlik hangisi olursa olsun yapıştır: ne olduğunu, aynı işe ait diğer kimlikleri ve her ekrandaki kayıtlarını gösterir."
      />
      <form
        className="mb-4 flex max-w-2xl items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSp(text.trim() ? { q: text.trim() } : {});
        }}
      >
        <Input aria-label="kimlik" autoFocus placeholder="DNS-…, chat-…, rep-…, MNL-…" value={text} onChange={(e) => setText(e.target.value)} className="flex-1 font-mono" />
        <Button type="submit" disabled={text.trim().length < 3}>
          <Search /> Ara
        </Button>
      </form>

      {q.length >= 3 && res.isLoading && <TableSkeleton rows={4} />}
      {res.isError && <ErrorState error={res.error} onRetry={() => res.refetch()} />}

      {d && !found && (
        <Notice tone="warning">
          <span className="font-mono">{d.query}</span> ile eşleşen bir kayıt bulunamadı. Kimlik eksik kopyalanmış, kayıt silinmiş ya da görme yetkin olmayan bir sohbete ait olabilir.
        </Notice>
      )}

      {d && found && (
        <div className="space-y-4">
          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
              Bu bir <IdKindBadge kind={d.kind} className="text-xs" /> kimliği: <span className="text-ink-2">{ID_KIND_HINT[d.kind]}.</span>
            </div>
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="text-muted">Danışma</dt>
              <dd>
                {d.conversations.length ? (
                  d.conversations.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-2">
                      <IdTag id={c.display_id} copy />
                      <Link to={`/investigate/${c.id}`} className="truncate text-accent-text hover:underline">
                        {c.title}
                      </Link>
                    </div>
                  ))
                ) : (
                  <span className="text-muted">bir danışmaya bağlı değil (manuel, periyodik ya da sağlık kontrolü)</span>
                )}
              </dd>
              <dt className="text-muted">İnceleme</dt>
              <dd className="space-y-1">
                {d.investigations.length ? (
                  d.investigations.map((i) => (
                    <div key={i.id} className="flex flex-wrap items-center gap-2">
                      <IdTag id={i.display_id} kind="investigation" copy />
                      <Link to={`/investigations/${i.id}`} className="truncate text-accent-text hover:underline">
                        {i.title}
                      </Link>
                    </div>
                  ))
                ) : (
                  <span className="text-muted">bu iş bir inceleme kaydı üretmedi</span>
                )}
              </dd>
            </dl>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title={`Çalıştırmalar (${d.runs.length})`} description="Aynı işe ait tüm çalıştırmalar. Girintili satır, üstündeki çalıştırmanın başlattığı alt çalıştırmadır." />
            {d.runs.length ? (
              <table className="data-table" aria-label="bağlı çalıştırmalar">
                <thead>
                  <tr>
                    <th>Kimlik</th>
                    <th>Durum</th>
                    <th>Başlangıç</th>
                    <th>Aç</th>
                  </tr>
                </thead>
                <tbody>
                  {d.runs.map((r) => (
                    <tr key={r.run_id} className={r.matched ? "[&>td]:bg-accent/5" : undefined}>
                      <td className={r.parent_run_id ? "!pl-8" : undefined}>
                        <IdTag id={r.run_id} kind={r.kind} copy />
                        {r.matched && <span className="ml-2 text-2xs text-muted">aradığın</span>}
                      </td>
                      <td>{r.status}</td>
                      <td className="whitespace-nowrap">{fmtTime(r.started_at)}</td>
                      <td>
                        <Link to={`/agent-trace/${encodeURIComponent(r.run_id)}`} className="text-accent-text hover:underline">
                          Agent Trace
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState title="Trace kaydı yok" description="Bu kimlik için kayıtlı bir çalıştırma bulunamadı." />
            )}
          </Card>

          <Card className="p-3">
            <div className="mb-2 text-xs text-ink-2">Bu işin kayıtlarını ekranlarda aç. Bağlı çalıştırmaların kayıtları da birlikte gelir.</div>
            <div className="flex flex-wrap gap-2">
              {screens(d.query).map((s) => (
                <Link key={s.label} to={s.to} title={s.note} className="rounded-md border border-line px-2.5 py-1 text-xs text-ink hover:bg-surface-2">
                  {s.label} <span className="text-muted">· {s.note}</span>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Card className="mt-4 overflow-hidden">
        <CardHeader title="Kimlik sözlüğü" description="Tek bir soru bu dört kimliği üretir. Hangisi elindeyse onunla arayabilirsin." />
        <table className="data-table" aria-label="kimlik sözlüğü">
          <thead>
            <tr>
              <th>Ad</th>
              <th>Neyi gösterir</th>
              <th>Nasıl görünür</th>
            </tr>
          </thead>
          <tbody>
            {GLOSSARY.map((k) => (
              <tr key={k}>
                <td className="primary">
                  <IdKindBadge kind={k} /> <span className="sr-only">{ID_KIND_LABEL[k]}</span>
                </td>
                <td>{ID_KIND_HINT[k]}</td>
                <td className="font-mono text-xs">{EXAMPLE[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </Page>
  );
}
