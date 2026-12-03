import { useState } from "react";
import { Link } from "react-router";
import { JsonView } from "@/components/JsonView";
import { Badge } from "@/components/ui/primitives";
import { cn, fmtDuration } from "@/lib/utils";
import type { NodeGuardrailRow, NodeGuardrails as Data } from "@/types/api";

const DECISION: Record<string, { label: string; cls: string }> = {
  passed: { label: "geçti", cls: "text-st-good-ink" },
  warned: { label: "uyarı", cls: "text-st-warning-ink" },
  redacted: { label: "maskelendi", cls: "text-st-warning-ink" },
  sanitized: { label: "düzeltildi", cls: "text-st-warning-ink" },
  blocked: { label: "engellendi", cls: "text-st-critical-ink" },
  approval_required: { label: "onay gerekli", cls: "text-st-critical-ink" },
  terminated: { label: "sonlandırıldı", cls: "text-st-critical-ink" },
  error: { label: "hata", cls: "text-st-critical-ink" },
};

/** Aşama (stage) → kontrolün node içinde neyi denetlediği. */
const STAGE: Record<string, string> = {
  input: "kullanıcı girdisi",
  node_start: "node başlamadan",
  node_end: "node bitince",
  llm_request: "modele giden istek",
  llm_response: "modelden gelen yanıt",
  mcp_request: "MCP çağrısı (gönderilmeden)",
  tool_request: "tool çağrısı (gönderilmeden)",
  tool_response: "tool sonucu",
  mcp_response: "MCP sonucu",
  memory_read: "memory okuma",
  memory_write: "memory yazma",
  checkpoint: "checkpoint yazımı",
  final_output: "kullanıcıya giden son metin",
};

const PHASES: { key: NodeGuardrailRow["phase"]; title: string; hint: string }[] = [
  { key: "before", title: "Node başlamadan önce", hint: "Node'un çalışmasına izin verilip verilmeyeceği denetlenir (çalıştırma sınırı, kill switch)." },
  { key: "during", title: "Node çalışırken", hint: "Node'un yaptığı model, tool ve memory işlemleri ile ürettiği metin denetlenir." },
  { key: "after", title: "Node bittikten sonra", hint: "Node'un bitişinde çalışan kontroller." },
];

function Row({ r }: { r: NodeGuardrailRow }) {
  const [open, setOpen] = useState(false);
  const d = DECISION[r.decision] ?? { label: r.decision, cls: "text-ink-2" };
  const detail = r.decision !== "passed";
  const target = r.tool ?? r.model;
  return (
    <>
      <tr className="border-t border-line align-top">
        <td className="py-1.5 pr-3">
          <div className="text-ink">{r.policy_name}</div>
          <div className="font-mono text-2xs text-muted">{r.policy_key}</div>
        </td>
        <td className="py-1.5 pr-3 text-ink-2">
          {STAGE[r.stage] ?? r.stage}
          {target && <div className="font-mono text-2xs text-muted">{target}</div>}
        </td>
        <td className="py-1.5 pr-3">
          <span className={cn("font-medium", d.cls)}>{d.label}</span>
          {!r.enforced && <Badge className="ml-1.5" title="Monitor modunda: karar kaydedildi ama uygulanmadı">monitor</Badge>}
        </td>
        <td className="py-1.5 pr-3 tabular-nums text-ink-2">{r.count}×</td>
        <td className="py-1.5 pr-3 tabular-nums text-ink-2">{r.duration_ms == null ? "—" : r.duration_ms < 1 ? "<1 ms" : fmtDuration(Math.round(r.duration_ms))}</td>
        <td className="py-1.5 text-ink-2">
          {r.reason ?? (r.error ? `hata: ${r.error}` : "—")}
          {detail && (
            <button type="button" className="ml-2 text-accent-text hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? "ayrıntıyı gizle" : "ayrıntı"}
            </button>
          )}
        </td>
      </tr>
      {detail && open && (
        <tr>
          <td colSpan={6} className="pb-3">
            <div className="grid gap-2 xl:grid-cols-2">
              {!!r.matched?.length && <JsonView title="Eşleşen kural" value={r.matched} open={2} maxH="max-h-64" />}
              {!!r.thresholds && Object.keys(r.thresholds).length > 0 && <JsonView title="Threshold değerleri" value={r.thresholds} open={2} maxH="max-h-64" />}
              {r.snapshot?.before !== undefined && <JsonView title="Önce (maskeli)" value={r.snapshot.before} open={1} maxH="max-h-64" />}
              {r.snapshot?.after !== undefined && <JsonView title="Sonra (maskeli)" value={r.snapshot.after} open={1} maxH="max-h-64" />}
            </div>
            {!!r.changed_fields?.length && <div className="mt-1 text-2xs text-muted">Değişen alanlar: {r.changed_fields.join(", ")}</div>}
            <Link to={`/guardrails?tab=logs&run_id=${encodeURIComponent(r.run_id ?? "")}`} className="mt-1 inline-block text-2xs text-accent-text hover:underline">
              Guardrails › Logs'ta aç
            </Link>
          </td>
        </tr>
      )}
    </>
  );
}

/** Guardrail'in bir node'da yaptıkları: başlamadan önce, çalışırken, bittikten sonra. */
export function NodeGuardrails({ g, node }: { g: Data | null | undefined; node: string }) {
  if (!g) return <div className="text-xs text-muted">Guardrail kayıtları okunamadı.</div>;
  if (!g.items.length)
    return (
      <div className="text-xs text-muted">
        Bu node için guardrail kaydı yok. Kayıt, geçen kontrollerin yazımı kapalıysa ya da run bu özellikten önce çalıştıysa oluşmaz.
      </div>
    );
  const parts = [
    `${g.passed} geçti`,
    g.changed ? `${g.changed} içeriği değiştirdi` : null,
    g.stopped ? `${g.stopped} durdurdu` : null,
    g.other ? `${g.other} uyarı ya da hata` : null,
  ].filter(Boolean);
  const run = g.items[0].run_id;
  return (
    <div>
      <div className="mb-3 text-xs text-ink-2">
        <span className="font-mono">{node}</span> node'unda {g.checks} kontrol çalıştı: {parts.join(", ")}.{" "}
        <span className="text-muted">Geçen kontroller policy ve aşama başına tek satırda toplanır; node birden çok kez çalıştıysa tüm çalıştırmaları kapsar.</span>
      </div>
      {PHASES.map((p) => {
        const rows = g.items.filter((i) => i.phase === p.key);
        return (
          <section key={p.key} className="mb-4" aria-label={p.title}>
            <h4 className="text-xs font-medium text-ink">
              {p.title} <span className="font-normal text-muted">· {rows.length ? `${rows.reduce((a, r) => a + (r.count || 1), 0)} kontrol` : "kontrol yok"}</span>
            </h4>
            <div className="mb-1 text-2xs text-muted">{p.hint}</div>
            {rows.length > 0 && (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-2xs text-muted">
                    <th className="py-1 pr-3 font-normal">Policy</th>
                    <th className="py-1 pr-3 font-normal">Denetlenen</th>
                    <th className="py-1 pr-3 font-normal">Karar</th>
                    <th className="py-1 pr-3 font-normal">Sayı</th>
                    <th className="py-1 pr-3 font-normal">Süre (ort.)</th>
                    <th className="py-1 font-normal">Neden</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Row key={r.id} r={r} />
                  ))}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
      {run && (
        <Link to={`/guardrails?tab=logs&run_id=${encodeURIComponent(run)}`} className="text-2xs text-accent-text hover:underline">
          Bu run'ın tüm guardrail kayıtları
        </Link>
      )}
    </div>
  );
}
