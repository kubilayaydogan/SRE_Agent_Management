import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/primitives";
import { useNodeExec } from "@/hooks/queries";
import { fmtIsoDmy } from "@/lib/utils";
import type { NodeExec } from "@/types/api";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const at = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((a, k) => obj(a)[k], v);

/** Değeri tek satırda gösterir: zaman okunur biçimde, nesne ve liste kısaltılmış JSON olarak. */
function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return fmtIsoDmy(v) ?? (v.length > 140 ? v.slice(0, 140) + "…" : v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = JSON.stringify(v);
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
}

interface Row {
  from: string;
  fromValue: unknown;
  to: string;
  toValue: unknown;
  via: string;
}

function Table({ rows, left, right, label }: { rows: Row[]; left: string; right: string; label: string }) {
  return (
    <table className="w-full text-xs" aria-label={label}>
      <thead>
        <tr className="text-left text-2xs text-muted">
          <th className="py-1 pr-3 font-normal">{left}</th>
          <th className="py-1 pr-3 font-normal">Değer</th>
          <th className="py-1 pr-3 font-normal" aria-hidden />
          <th className="py-1 pr-3 font-normal">{right}</th>
          <th className="py-1 pr-3 font-normal">Değer</th>
          <th className="py-1 font-normal">Nasıl aktarıldı</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.to + r.from} className="border-t border-line align-top">
            <td className="py-1.5 pr-3 font-mono text-ink">{r.from}</td>
            <td className="py-1.5 pr-3 break-all text-ink-2">{show(r.fromValue)}</td>
            <td className="py-1.5 pr-3 text-muted">→</td>
            <td className="py-1.5 pr-3 font-mono text-ink">{r.to}</td>
            <td className="py-1.5 pr-3 break-all text-ink-2">{show(r.toValue)}</td>
            <td className="py-1.5 text-muted">{r.via}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="mb-5" aria-label={title}>
      <h4 className="text-xs font-medium text-ink">{title}</h4>
      <div className="mb-1 text-2xs text-muted">{hint}</div>
      {children}
    </section>
  );
}

/** Sohbet turunun investigate node'u: ChatState → AgentState (gidiş) ve AgentState → ChatState (dönüş), gerçek değerlerle. */
export function StateTransfer({ inv, childKey, planExec, finalizeExec, live }: { inv: NodeExec; childKey: string; planExec: string; finalizeExec?: string | null; live: boolean }) {
  const plan = useNodeExec(childKey, planExec, live);
  const fin = useNodeExec(childKey, finalizeExec, live);
  if (plan.isLoading || (finalizeExec && fin.isLoading)) return <Skeleton className="h-48" />;
  const chatIn = obj(inv.before.value);
  const chatOut = obj(inv.update.value);
  const agentIn = obj(plan.data?.before.value);
  const report = obj(obj(fin.data?.update.value).report);
  const summ = obj(chatOut.investigation);
  const route = obj(chatIn.route);
  const explicit = route.minutes != null || route.start_utc != null;
  const qBaseline = route.baseline_start_utc != null;

  const go: Row[] = [
    { from: "question", fromValue: chatIn.question, to: "question", toValue: agentIn.question, via: "parametre olarak aynen" },
    { from: explicit ? "route.minutes / start_utc / end_utc" : "(soruda aralık yok)", fromValue: explicit ? { minutes: route.minutes, start_utc: route.start_utc, end_utc: route.end_utc } : null, to: "start", toValue: agentIn.start, via: "resolve_window → investigation kaydı" },
    { from: explicit ? "route.minutes / start_utc / end_utc" : "(soruda aralık yok) ", fromValue: null, to: "end", toValue: agentIn.end, via: "resolve_window → investigation kaydı" },
    { from: qBaseline ? "route.baseline_start_utc" : "(arayüz seçimi ya da yok)", fromValue: route.baseline_start_utc, to: "baseline_start", toValue: agentIn.baseline_start, via: "öncelik: arayüz → soru → boş (plan varsayılanı hesaplar)" },
    { from: qBaseline ? "route.baseline_end_utc" : "(arayüz seçimi ya da yok) ", fromValue: route.baseline_end_utc, to: "baseline_end", toValue: agentIn.baseline_end, via: "investigation kaydı" },
    { from: "route.focus_apps", fromValue: route.focus_apps, to: "notes", toValue: agentIn.notes, via: "\"Odak: …\" notu ve baseline notları" },
    { from: "route (aralık verilmiş mi)", fromValue: explicit, to: "window_source", toValue: agentIn.window_source, via: explicit ? "soruda aralık var" : "varsayılan aralık" },
    { from: "(sabit)", fromValue: "chat", to: "mode", toValue: agentIn.mode, via: "sohbetten başlatıldığı için" },
    { from: "(investigation kaydı)", fromValue: null, to: "run_id", toValue: agentIn.run_id, via: "investigate node'u kaydı açarken üretir" },
    { from: "(ayarlar)", fromValue: null, to: "use_llm", toValue: agentIn.use_llm, via: "analizde LLM açık mı" },
  ];
  const notSent = ["messages", "digests", "focus", "memory", "answer", "suggestions", "last_investigation_id"].filter((k) => chatIn[k] !== undefined && chatIn[k] !== null);

  const back: Row[] = [
    { from: "report.id", fromValue: report.id, to: "investigation.run_id", toValue: summ.run_id, via: "investigation kaydı" },
    { from: "report.status", fromValue: report.status, to: "investigation.status", toValue: summ.status, via: "complete → COMPLETED, partial → PARTIAL" },
    { from: "report.risk.overall.score", fromValue: at(report, "risk.overall.score"), to: "investigation.risk_score", toValue: summ.risk_score, via: "aynen" },
    { from: "report.risk.overall.band", fromValue: at(report, "risk.overall.band"), to: "investigation.severity", toValue: summ.severity, via: "band → severity eşlemesi" },
    { from: "report.data_coverage.ratio", fromValue: at(report, "data_coverage.ratio"), to: "investigation.data_coverage", toValue: summ.data_coverage, via: "aynen" },
    { from: "report.causality.primary_mechanism", fromValue: at(report, "causality.primary_mechanism"), to: "investigation.mechanism", toValue: summ.mechanism, via: "aynen" },
    { from: "report.causality.confidence", fromValue: at(report, "causality.confidence"), to: "investigation.confidence", toValue: summ.confidence, via: "aynen" },
    { from: "report.causality.source_apps", fromValue: at(report, "causality.source_apps"), to: "investigation.source_apps", toValue: summ.source_apps, via: "aynen" },
    { from: "report.causality.affected_apps", fromValue: at(report, "causality.affected_apps"), to: "investigation.affected_apps", toValue: summ.affected_apps, via: "aynen" },
    { from: "report.impacted", fromValue: Object.keys(obj(report.impacted)), to: "investigation.impacted", toValue: summ.impacted, via: "yalnız uygulama adları" },
    { from: "report.data_gaps", fromValue: report.data_gaps, to: "investigation.data_gaps", toValue: summ.data_gaps, via: "ilk 10 kayıt" },
    { from: "start / end", fromValue: [agentIn.start, agentIn.end], to: "investigation.window", toValue: summ.window, via: "investigation kaydı" },
    { from: "(investigation kaydı)", fromValue: null, to: "last_investigation_id", toValue: chatOut.last_investigation_id, via: "sonraki turlar için" },
    { from: "investigation özeti", fromValue: null, to: "focus", toValue: chatOut.focus, via: "konuşma odağı güncellenir" },
  ];
  const big = ["results", "evidence", "scores", "attribution", "features_summary", "quality", "explanation"];

  return (
    <div>
      <div className="mb-3 text-xs text-ink-2">
        İki state birbirine kopyalanmaz. Bu node ChatState'ten birkaç değer seçip analiz graph'ını yeni bir AgentState ile başlatır; analiz bitince AgentState'ten yalnız <span className="font-mono">report</span>{" "}
        alınır, veritabanına yazılır ve ChatState'e özeti konur. Aradaki köprü investigation kaydıdır.
      </div>
      <Section title="Gidiş: ChatState → AgentState" hint="Sol: investigate node'unun State In'i. Sağ: analiz graph'ının plan node'una giren başlangıç state'i.">
        {plan.data ? <Table rows={go} left="ChatState (kaynak)" right="AgentState" label="gidiş aktarımı" /> : <div className="text-xs text-muted">Analizin başlangıç state'i okunamadı.</div>}
        {notSent.length > 0 && (
          <div className="mt-1 text-2xs text-muted">
            Analize aktarılmayan ChatState alanları: <span className="font-mono">{notSent.join(", ")}</span>. Analiz konuşma geçmişinden etkilenmez.
          </div>
        )}
      </Section>
      <Section title="Dönüş: AgentState → ChatState" hint="Sol: finalize node'unun kurduğu rapor. Sağ: investigate node'unun ChatState'e yazdığı alanlar (Node Update).">
        {finalizeExec && fin.data ? (
          <Table rows={back} left="AgentState (kaynak)" right="ChatState" label="dönüş aktarımı" />
        ) : (
          <div className="text-xs text-muted">Analiz finalize adımına ulaşmadı; rapor üretilmediği için ChatState'e yalnız hata bilgisi döner.</div>
        )}
        <div className="mt-1 text-2xs text-muted">
          Sohbete taşınmayan AgentState alanları: <span className="font-mono">{big.join(", ")}</span>. Raporun tamamı investigation kaydında durur; respond node'u onu kimlikle veritabanından okur.
        </div>
      </Section>
    </div>
  );
}
