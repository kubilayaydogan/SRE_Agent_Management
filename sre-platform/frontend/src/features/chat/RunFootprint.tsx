import type { ReactNode } from "react";
import { Link } from "react-router";
import { useFootprint } from "@/features/middleware/api";
import { fmtDuration, fmtNum } from "@/lib/utils";

function Item({ label, value, to, title, alert }: { label: string; value: ReactNode; to?: string; title: string; alert?: boolean }) {
  const body = (
    <>
      <span className="text-2xs uppercase tracking-wide text-muted">{label}</span>
      <span className={alert ? "font-medium text-st-critical" : "font-medium text-ink"}>{value}</span>
    </>
  );
  const cls = "flex min-w-0 flex-col gap-0.5 rounded-md border border-line bg-surface px-2 py-1 text-xs tabular-nums";
  return to ? (
    <Link to={to} title={title} className={`${cls} hover:border-line-strong hover:bg-surface-2`}>
      {body}
    </Link>
  ) : (
    <span title={title} className={cls}>
      {body}
    </span>
  );
}

/**
 * "Bu yanıt nasıl üretildi": turun kayıtlı ayak izi. Her kutu, o sayının geldiği ekrana gider.
 * Sayılar kayıtlardan okunur; kaydı olmayan run için şerit hiç gösterilmez.
 */
export function RunFootprint({ runId, toolsTo }: { runId: string; toolsTo?: string }) {
  const { data: d } = useFootprint(runId);
  if (!d?.middleware || !d.guardrails) return null;
  const r = encodeURIComponent(runId);
  return (
    <div className="mt-2 border-t border-line pt-2" aria-label="bu yanıt nasıl üretildi">
      <div className="mb-1 text-2xs text-muted">
        Bu yanıt nasıl üretildi{d.inner_runs.length > 0 && " (iç analiz run'ı dahil)"} — bir kutuya tıklayınca o kaydın ekranı açılır
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Item label="Model çağrısı" value={d.model_calls} to={`/context-windows?run_id=${r}`} title="Modele gönderilen context'ler (Context Windows)" />
        <Item
          label="Token (giriş / çıkış)"
          value={d.llm.records ? `${fmtNum(d.llm.input_tokens)} / ${fmtNum(d.llm.output_tokens)}` : "kayıt yok"}
          to="/llm"
          title="Token ve maliyet kayıtları (LLM Monitoring)"
        />
        <Item
          label="Dynatrace query"
          value={d.tool_errors ? `${d.tool_calls} (${d.tool_errors} hata)` : d.tool_calls}
          to={toolsTo}
          title="MCP üzerinden çalışan tool çağrıları"
          alert={d.tool_errors > 0}
        />
        <Item label="Hafızadan" value={`${d.memory.returned} kayıt`} to={`/agent-memory?tab=retrieval&run_id=${r}`} title="Geçmiş kayıt araması (Agent Memory › Retrieval)" />
        <Item
          label="Guardrail"
          value={`${fmtNum(d.guardrails.evaluations)} denetim · ${d.guardrails.violations} ihlal`}
          to={`/guardrails?tab=logs&run_id=${r}`}
          title="Bu run'ın guardrail değerlendirmeleri"
          alert={d.guardrails.violations > 0}
        />
        <Item
          label="Middleware"
          value={`${d.middleware.executions} adım · ${d.middleware.interventions} müdahale`}
          to={`/agent-middleware?tab=timeline&run=${r}`}
          title="Her çağrının çevresinde çalışan middleware'ler (Run Timeline)"
          alert={d.middleware.interventions > 0}
        />
        <Item label="Süre" value={fmtDuration(d.duration_ms)} to={`/agent-trace/${r}`} title="Node'lar ve state değişiklikleri (Agent Trace)" />
      </div>
    </div>
  );
}
