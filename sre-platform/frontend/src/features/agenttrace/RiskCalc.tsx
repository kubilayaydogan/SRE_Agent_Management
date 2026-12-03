/* Agent Trace › analyze node'u: risk score'un nasıl hesaplandığı. Değerler node'un yazdığı `scores` alanından ve
   (varsa) koşunun kaydettiği ölçüm / ayar bilgisinden okunur; skor burada yeniden üretilmez, adımları gösterilir. */
import { useState } from "react";
import { AppTag } from "@/components/badges";
import { RiskBar, RiskValue } from "@/components/risk";
import { BAND_LABEL, bandOf, COMPONENT_LABEL, RISK_BANDS, RISK_COMPONENTS, RISK_WEIGHTS, type AppRisk, type RiskComponent } from "@/lib/risk";
import { cn, fmtNum } from "@/lib/utils";
import type { RiskCalcRecord } from "@/types/api";

type Scores = { apps?: Record<string, AppRisk>; overall?: { score: number | null; band: string | null; coverage?: number; scored_apps?: number; total_apps?: number } };

const DEFAULT_THRESHOLDS: Record<RiskComponent, [number, number]> = { latency: [1.2, 3], errors: [0.005, 0.05], saturation: [0.75, 1], lock: [0, 3], resource: [70, 95] };
const pct = (v: number, d = 0) => `%${fmtNum(v * 100, d)}`;
const QUESTION: Record<RiskComponent, string> = {
  latency: "Response time baseline'ın kaç katı?",
  errors: "İsteklerin yüzde kaçı 5xx aldı?",
  saturation: "Connection pool ne kadar dolu?",
  lock: "Ortalama kaç oturum lock bekliyor?",
  resource: "Uygulama sunucusunun CPU kullanımı?",
};

/** Eşik aralığını ölçümün biriminde yazar (not 0 → not 1). */
function range(k: RiskComponent, [lo, hi]: [number, number]): string {
  if (k === "latency") return `×${fmtNum(lo, 1)} → ×${fmtNum(hi, 1)}`;
  if (k === "errors") return `${pct(lo, 1)} → ${pct(hi, 0)}`;
  if (k === "saturation") return `${pct(lo)} → ${pct(hi)}`;
  if (k === "lock") return `${fmtNum(lo, 0)} → ${fmtNum(hi, 0)} oturum`;
  return `%${fmtNum(lo, 0)} → %${fmtNum(hi, 0)}`;
}

/** Ölçülen ham değer ve varsa uygulanan özel kural. Kayıt yoksa (eski run) null. */
function measured(k: RiskComponent, m: NonNullable<RiskCalcRecord["apps"]>[string] | undefined, minDelta: number): { text: string; rule?: string } | null {
  if (!m) return null;
  const n = (v: number | null | undefined) => typeof v === "number";
  if (k === "latency") {
    if (!n(m.latency_ratio)) return { text: "ölçülemedi" };
    const small = n(m.latency_delta_ms) && (m.latency_delta_ms as number) < minDelta;
    return {
      text: `×${fmtNum(m.latency_ratio, 2)} baseline${n(m.latency_delta_ms) ? ` (fark ${fmtNum(m.latency_delta_ms, 0)} ms)` : ""}${m.latency_source ? ` · ${m.latency_source}` : ""}`,
      rule: small ? `fark ${minDelta} ms altında olduğu için not 0 sayıldı` : undefined,
    };
  }
  if (k === "errors") return { text: n(m.error_rate) ? `${pct(m.error_rate as number, 2)} (${fmtNum(m.requests, 0)} istek)` : "istek yok, ölçülemedi" };
  if (k === "saturation") {
    const parts = [n(m.pool_ratio) ? `pool ${pct(m.pool_ratio as number)}` : null, n(m.db_conn_ratio) ? `DB connection ${pct(m.db_conn_ratio as number)}` : null].filter(Boolean);
    if (!parts.length) return { text: "ölçülemedi" };
    const to = (m.pool_timeouts ?? 0) > 0, pend = (m.pool_pending_max ?? 0) > 0;
    return { text: `${parts.join(", ")} (büyük olan alınır)`, rule: to ? "pool timeout yaşandığı için not 1 sayıldı" : pend ? "bekleyen istek olduğu için not en az 0,8" : undefined };
  }
  if (k === "lock") return { text: n(m.lock_waiters_avg) ? `${fmtNum(m.lock_waiters_avg, 2)} oturum` : "ölçülemedi" };
  return { text: n(m.app_host_cpu) ? `%${fmtNum(m.app_host_cpu, 1)}` : "ölçülemedi" };
}

function AppCalc({ app, risk, calc }: { app: string; risk: AppRisk; calc: RiskCalcRecord | null | undefined }) {
  const w = (calc?.config?.weights ?? RISK_WEIGHTS) as Record<RiskComponent, number>;
  const th = (calc?.config?.thresholds ?? DEFAULT_THRESHOLDS) as Record<RiskComponent, [number, number]>;
  const minCov = calc?.config?.min_score_coverage ?? 0.6;
  const minDelta = calc?.config?.latency_min_delta_ms ?? 20;
  const avail = RISK_COMPONENTS.filter((k) => typeof risk.components[k] === "number");
  const wAvail = avail.reduce((s, k) => s + w[k], 0);
  const wAll = RISK_COMPONENTS.reduce((s, k) => s + w[k], 0);
  const sum = avail.reduce((s, k) => s + w[k] * (risk.components[k] as number), 0);
  return (
    <div>
      <table className="data-table rounded-md border border-line" aria-label={`${app} risk hesabı`}>
        <thead>
          <tr>
            <th>Ölçüm</th>
            <th>Ölçülen değer</th>
            <th>Not 0 → 1 aralığı</th>
            <th className="num">Not (0–1)</th>
            <th className="num">Ağırlık</th>
            <th className="num">Not × ağırlık</th>
            <th className="num">Skora katkı</th>
          </tr>
        </thead>
        <tbody>
          {RISK_COMPONENTS.map((k) => {
            const v = risk.components[k];
            const has = typeof v === "number";
            const m = measured(k, calc?.apps?.[app], minDelta);
            return (
              <tr key={k}>
                <td className="primary" title={QUESTION[k]}>
                  {COMPONENT_LABEL[k]}
                  <div className="text-xs font-normal text-muted">{QUESTION[k]}</div>
                </td>
                <td>
                  {m ? m.text : k === "latency" && typeof risk.components._latency_ratio === "number" ? `×${fmtNum(risk.components._latency_ratio, 2)} baseline` : <span className="text-muted">kayıtta yok</span>}
                  {m?.rule && <div className="text-xs text-st-warning-ink">{m.rule}</div>}
                </td>
                <td className="whitespace-nowrap">{range(k, th[k])}</td>
                <td className="num">{has ? fmtNum(v as number, 2) : <span className="text-muted">hesaba girmez</span>}</td>
                <td className="num">{fmtNum(w[k], 2)}</td>
                <td className="num">{has ? fmtNum(w[k] * (v as number), 3) : "—"}</td>
                <td className="num !text-ink">{has && wAvail ? fmtNum((100 * w[k] * (v as number)) / wAvail, 1) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
        {risk.score == null ? (
          <>
            <span className="font-medium text-st-warning-ink">Skor üretilmedi.</span> Ölçülebilen ölçümlerin ağırlığı {fmtNum(wAvail, 2)} / {fmtNum(wAll, 2)} = {pct(wAll ? wAvail / wAll : 0)}; en az {pct(minCov)} gerekir.
            Eksik veriyle sayı uydurulmaz.
          </>
        ) : (
          <>
            <div className="font-mono text-ink">
              100 × {fmtNum(sum, 3)} ÷ {fmtNum(wAvail, 2)} = <span className="font-semibold">{fmtNum(risk.score, 1)}</span>
              <span className="font-sans text-muted"> → {BAND_LABEL[bandOf(risk.score)!]} bant</span>
            </div>
            <div className="mt-0.5 text-muted">
              100 × (not × ağırlık toplamı) ÷ (ölçülebilen ölçümlerin ağırlık toplamı).{" "}
              {avail.length < RISK_COMPONENTS.length && `Ölçülemeyen ${RISK_COMPONENTS.length - avail.length} ölçüm 0 sayılmadı, hesaptan çıkarıldı. `}
              Ölçüm kapsamı {pct(wAll ? wAvail / wAll : 0)}.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Analyze node'unun risk hesabı: önce genel skorun nereden geldiği, sonra uygulama başına adım adım hesap. */
export function RiskCalc({ scores, calc }: { scores: unknown; calc: RiskCalcRecord | null | undefined }) {
  const s = (scores ?? {}) as Scores;
  const apps = Object.entries(s.apps ?? {}).sort((a, b) => (b[1].score ?? -1) - (a[1].score ?? -1));
  const top = apps.find(([, a]) => a.score != null)?.[0] ?? apps[0]?.[0];
  const [open, setOpen] = useState<string | null>(null);
  const cur = open ?? top;
  if (!apps.length) return <div className="text-xs text-muted">Bu node risk score üretmedi.</div>;
  const overall = s.overall?.score ?? null;
  const b = (calc?.config?.bands ?? RISK_BANDS) as { low: number; medium: number; high: number };
  return (
    <div>
      <div className="mb-3 text-xs text-ink-2">
        Risk score'u kurallar hesaplar; model dokunmaz. Her uygulama için beş ölçüm 0–1 arası bir nota çevrilir, notlar ağırlıklarıyla toplanır ve 100 ile çarpılır.{" "}
        <span className="text-ink">Genel skor uygulama skorlarının en yükseğidir</span>, ortalaması değil.
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-line px-3 py-2">
        <div>
          <div className="text-xs text-muted">Genel risk score</div>
          <RiskValue score={overall} showBand className="text-xl font-semibold" />
        </div>
        <div className="min-w-40 flex-1">
          <RiskBar score={overall} />
          <div className="mt-1 text-xs text-muted">
            Bantlar: {b.low} altı düşük · {b.low}–{b.medium} orta · {b.medium}–{b.high} yüksek · {b.high} ve üstü kritik
          </div>
        </div>
        {top && overall != null && (
          <div className="text-xs text-ink-2">
            Belirleyen uygulama: <AppTag id={top} /> <span className="text-muted">({s.overall?.scored_apps ?? apps.filter(([, a]) => a.score != null).length} / {s.overall?.total_apps ?? apps.length} uygulamada skor var)</span>
          </div>
        )}
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="uygulama seçimi">
        {apps.map(([name, a]) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={cur === name}
            onClick={() => setOpen(name)}
            className={cn("flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs", cur === name ? "border-ink bg-surface-2 text-ink" : "border-line text-ink-2 hover:bg-surface-2")}
          >
            <AppTag id={name} />
            <RiskValue score={a.score} />
            {name === top && overall != null && <span className="text-muted">en yüksek</span>}
          </button>
        ))}
      </div>
      {cur && s.apps?.[cur] && <AppCalc app={cur} risk={s.apps[cur]} calc={calc} />}
      {!calc && <div className="mt-2 text-xs text-muted">Bu run ölçülen ham değerleri kaydetmeden önce çalıştı; ağırlık ve aralıklar varsayılan değerlerle gösteriliyor.</div>}
    </div>
  );
}
