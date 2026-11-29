/** Gömülü SRE Agent'ın graph node'larının ayar formları (Analyze graph: Plan … Finalize; Chat graph: Route,
 *  Investigate, Recall, Respond). Her node'un GİRDİLERİ (hangi değişkeni okur, hangi ayarla çalışır) ve ÇIKTISI
 *  (hangi değişkene yazar) buradan değiştirilir; node'un iş mantığı gömülü agent ile aynı koddur. */
import type { ReactNode } from "react";
import { Input, Select, Textarea } from "@/components/ui/primitives";
import { NODE_TR, type Catalog, type Definition, type Issue, type ResolvedModel, type WfNode } from "./api";
import { ancestors, ANALYSIS_TYPES, SRE_OUTPUTS } from "./guide";
import { ModelOverride, Row, VarChips } from "./Panels";

const STATE_TYPES = ["sre_collect", "sre_analyze", "sre_extra_evidence", "sre_explain", "sre_finalize"];
/** Aynı analiz değişkeninde bu adımdan önce çalışmış olması gereken adım. */
const PREREQ: Record<string, string> = { sre_collect: "sre_plan", sre_analyze: "sre_collect", sre_extra_evidence: "sre_analyze", sre_explain: "sre_analyze", sre_finalize: "sre_analyze" };

export const isSreNode = (type: string) => type.startsWith("sre_");

export function SreNodeSettings({ node: n, def, cat, issues, resolved, readOnly, onChange }: {
  node: WfNode;
  def: Definition;
  cat: Catalog;
  issues: Issue[];
  resolved: ResolvedModel | null;
  readOnly: boolean;
  onChange: (n: WfNode) => void;
}) {
  if (!isSreNode(n.type)) return null;
  const c = n.config ?? {};
  const patch = (p: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...c, ...p };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    onChange({ ...n, config: next });
  };
  const set = (k: string, v: unknown) => patch({ [k]: v });
  const f = (k: string) => issues.filter((i) => i.field === k);
  const anc = ancestors(def, n.id);
  const produced = (types: string[]) => [...new Set(anc.filter((a) => types.includes(a.type) && a.config.output_var).map((a) => String(a.config.output_var)))];

  /** Önceki adımların çıktı değişkenlerinden seçim (girdi bağlama). */
  const pick = (k: string, label: string, types: string[], hint: ReactNode, opts: { optional?: boolean; onPick?: (v: string) => void } = {}) => {
    const list = produced(types);
    const cur = (c[k] as string) ?? "";
    return (
      <Row label={label} htmlFor={`${n.id}-${k}`} issue={f(k)} hint={hint}>
        <Select id={`${n.id}-${k}`} disabled={readOnly} value={cur} onChange={(e) => (opts.onPick ? opts.onPick(e.target.value) : set(k, e.target.value || undefined))} className="w-full font-mono">
          <option value="">{opts.optional ? "kullanma" : "seçin…"}</option>
          {list.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
          {cur && !list.includes(cur) && <option value={cur}>{cur} (bağlı önceki adımlarda yok)</option>}
        </Select>
      </Row>
    );
  };
  const text = (k: string, label: string, hint: ReactNode, placeholder?: string) => (
    <Row label={label} htmlFor={`${n.id}-${k}`} issue={f(k)} hint={hint}>
      <Input id={`${n.id}-${k}`} disabled={readOnly} value={c[k] == null ? "" : String(c[k])} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} className="font-mono" />
    </Row>
  );
  const question = (hint: string) => (
    <Row label="Soru" htmlFor={`${n.id}-question`} issue={f("question")} hint={hint}>
      <Textarea id={`${n.id}-question`} rows={2} disabled={readOnly} value={(c.question as string) ?? ""} placeholder="{{input}}" onChange={(e) => set("question", e.target.value)} className="w-full font-mono text-xs" />
      <VarChips def={def} nodeId={n.id} disabled={readOnly} onPick={(v) => set("question", `${((c.question as string) ?? "").replace(/\s+$/, "")}${c.question ? " " : ""}${v}`)} />
    </Row>
  );
  const useLlm = (label: string, hint: string) => (
    <label className="mb-3 flex items-start gap-2 text-xs text-ink-2">
      <input type="checkbox" className="mt-0.5" disabled={readOnly} checked={c.use_llm !== false} onChange={(e) => set("use_llm", e.target.checked)} />
      <span>
        {label}
        <span className="block text-2xs text-muted">{hint}</span>
      </span>
    </label>
  );
  const ovar = (hint: string) => (
    <Row label="Çıktı değişkeni" htmlFor={`${n.id}-ov`} issue={f("output_var")} hint={hint}>
      <Input id={`${n.id}-ov`} disabled={readOnly} value={(c.output_var as string) ?? ""} onChange={(e) => set("output_var", e.target.value.trim())} className="font-mono" />
    </Row>
  );
  const section = (title: string) => <div className="mb-1.5 mt-1 text-2xs font-semibold uppercase tracking-wide text-muted">{title}</div>;

  const win = (
    <>
      {pick("route_var", "Zaman penceresi kaynağı (Route)", ["sre_route"], "Seçilirse pencere ve uygulama Route çıktısından alınır; Route zaman içermiyorsa aşağıdaki değerler kullanılır.", { optional: true })}
      <Row label="Son N dakika" htmlFor={`${n.id}-minutes`} issue={f("minutes")} hint="Sayı ya da {{değişken}}. Boş: platform varsayılanı. Başlangıç verildiyse pencere uzunluğu olarak kullanılır.">
        <Input id={`${n.id}-minutes`} disabled={readOnly} value={c.minutes == null ? "" : String(c.minutes)} placeholder="30" onChange={(e) => set("minutes", e.target.value.trim())} className="font-mono" />
      </Row>
      <div className="grid grid-cols-2 gap-2">
        {text("start", "Başlangıç (isteğe bağlı)", "ISO-8601, ör. 2026-11-28T14:00:00+03:00", "boş: son N dakika")}
        {text("end", "Bitiş (isteğe bağlı)", "Boşsa başlangıç + N dakika", "")}
      </div>
      <Row label="Baseline kaydırması (dk)" htmlFor={`${n.id}-bm`} issue={f("baseline_minutes")} hint="Karşılaştırma penceresi, analiz penceresinin bu kadar öncesidir. Boş: platform varsayılanı.">
        <Input id={`${n.id}-bm`} type="number" disabled={readOnly} value={(c.baseline_minutes as number) ?? ""} onChange={(e) => set("baseline_minutes", e.target.value.trim() === "" ? undefined : Number(e.target.value))} placeholder="varsayılan" />
      </Row>
    </>
  );

  const sig = (c.signals as string[] | undefined) ?? [];
  const signals = (
    <Row label="Toplanacak signal'lar" issue={f("signals")} hint="Hiçbiri seçilmezse katalogdaki tüm signal'lar toplanır. Seçilmeyen signal'a dayanan mechanism'ler tespit edilemez; * zorunlu signal.">
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded-md border border-line p-2" role="group" aria-label="signal'lar">
        {(cat.signals ?? []).map((s) => (
          <label key={s.key} className="flex items-center gap-1.5 font-mono text-2xs text-ink-2">
            <input type="checkbox" disabled={readOnly} checked={sig.includes(s.key)} onChange={(e) => set("signals", e.target.checked ? [...sig, s.key] : sig.filter((x) => x !== s.key).length ? sig.filter((x) => x !== s.key) : undefined)} />
            {s.key}
            {s.required && <span className="text-st-warning-ink">*</span>}
          </label>
        ))}
      </div>
      <p className="mt-0.5 text-2xs text-ink-2">{sig.length ? `${sig.length} signal seçili` : "Tümü toplanır"}</p>
    </Row>
  );

  const pre = PREREQ[n.type];
  const stateIn =
    STATE_TYPES.includes(n.type) &&
    pick(
      "input_var",
      "Analiz değişkeni (girdi)",
      ANALYSIS_TYPES,
      <>
        Bu adım analiz state'ini bu değişkenden okur. Öncesinde aynı değişkene yazan bir <b>{NODE_TR[pre]}</b> olmalı.
      </>,
      // girdi değişince çıktı da aynı değişkeni izler (adımlar state'i yerinde günceller); farklı ad verilmişse korunur
      { onPick: (v) => patch({ input_var: v || undefined, ...(!c.output_var || c.output_var === c.input_var ? { output_var: v || undefined } : {}) }) },
    );

  const outs = SRE_OUTPUTS[n.type] ?? [];
  const ov = (c.output_var as string) || "…";
  return (
    <>
      {section("Girdiler")}
      {n.type === "sre_plan" && win}
      {stateIn}
      {n.type === "sre_collect" && signals}
      {n.type === "sre_explain" && (
        <>
          {question("Açıklamanın yanıtlayacağı soru. Boş: {{input}}.")}
          {useLlm("Açıklamayı platform RCA modeliyle üret", "Kapalıysa ya da model kullanılamıyorsa deterministik açıklama yazılır (Settings › LLM).")}
        </>
      )}
      {n.type === "sre_investigate" && (
        <>
          {win}
          {signals}
          {question("Analizin yanıtlayacağı soru. Boş: {{input}}.")}
          {useLlm("Açıklamayı platform RCA modeliyle üret", "Kapalıysa deterministik açıklama yazılır.")}
        </>
      )}
      {n.type === "sre_route" && (
        <>
          {question("Yorumlanacak soru. Boş: {{input}}.")}
          {useLlm("Soruyu platform chat modeliyle yorumla", "Kapalıysa ya da model kullanılamıyorsa kural tabanlı (regex) yorum kullanılır.")}
        </>
      )}
      {n.type === "sre_recall" && (
        <>
          {def.settings.memory.source !== "platform" && <p className="mb-2 text-xs text-st-warning-ink">Agent ayarları › Memory & Context'te kaynak "platform" olmalı.</p>}
          {question("Aranacak soru. Boş: {{input}}.")}
          {pick("route_var", "Route çıktısı", ["sre_route"], "Kapsam, uygulama, gün sınırı ve arama terimleri buradan alınır.", { optional: true })}
          {pick("analysis_var", "Analiz çıktısı", ANALYSIS_TYPES, "Bulunan mechanism'e göre benzer geçmiş kayıtlar aranır.", { optional: true })}
          <Row label="Kayıt sayısı (top_k)" htmlFor={`${n.id}-k`} issue={f("top_k")}>
            <Input id={`${n.id}-k`} type="number" disabled={readOnly} value={(c.top_k as number) ?? ""} onChange={(e) => set("top_k", e.target.value.trim() === "" ? undefined : Number(e.target.value))} placeholder={String(def.settings.memory.top_k)} />
          </Row>
        </>
      )}
      {n.type === "sre_respond" && (
        <>
          {pick("analysis_var", "Analiz çıktısı (rapor)", ["sre_finalize", "sre_investigate"], "Finalize ya da Investigate çıktısı; rapor buradan okunur.")}
          {pick("memory_var", "Geçmiş kayıtlar", ["sre_recall", "memory_retrieval"], "Seçilirse yanıta 'Geçmişle karşılaştırma' eklenir.", { optional: true })}
          {question("Yanıtlanacak soru. Boş: {{input}}.")}
          <Row label="Ek talimat (system)" htmlFor={`${n.id}-ins`} issue={f("instructions")} hint="SRE Agent'ın RCA prompt'una eklenir (ör. 'En fazla 5 madde yaz').">
            <Textarea id={`${n.id}-ins`} rows={3} disabled={readOnly} value={(c.instructions as string) ?? ""} onChange={(e) => set("instructions", e.target.value)} className="w-full font-mono text-xs" />
          </Row>
        </>
      )}
      {section("Çıktı")}
      {ovar(
        STATE_TYPES.includes(n.type)
          ? "Güncellenen analiz state'i bu değişkene yazılır. Genelde girdiyle aynıdır; farklı ad verirseniz sonraki adımlarda o adı seçin."
          : "Bu adımın sonucu bu adla saklanır; sonraki adımlarda seçilir ya da {{ad}} ile kullanılır.",
      )}
      {n.type === "sre_respond" && (
        <>
          <label className="mb-3 flex items-center gap-2 text-xs text-ink-2">
            <input type="checkbox" disabled={readOnly} checked={c.stream !== false} onChange={(e) => set("stream", e.target.checked)} />
            Soru-cevapta yanıtı akış (streaming) olarak gönder
          </label>
          <ModelOverride n={n} cat={cat} set={set} issues={issues} resolved={resolved} readOnly={readOnly} />
        </>
      )}
      {outs.length > 0 && (
        <div className="mb-3 rounded-md border border-line p-2" role="note" aria-label="çıktı alanları">
          <div className="mb-1 text-2xs font-medium text-ink-2">Bu adımdan sonra kullanılabilen alanlar</div>
          <ul className="space-y-0.5">
            {outs.map((o) => (
              <li key={o.path} className="flex items-baseline gap-2 text-2xs">
                <code className="shrink-0 text-accent-text">{o.path ? `{{${ov}.${o.path}}}` : `{{${ov}}}`}</code>
                <span className="text-muted">{o.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
