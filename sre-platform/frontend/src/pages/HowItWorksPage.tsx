import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { Page, PageHeader } from "@/components/ui/states";
import { useAuth } from "@/services/auth";
import { cn } from "@/lib/utils";

/** Bir adımı kim çalıştırır. Sunumda en çok sorulan soru: "burada model mi karar veriyor?" */
type Kind = "model" | "rule" | "dynatrace" | "db";
const KIND: Record<Kind, { label: string; cls: string; hint: string }> = {
  model: { label: "Model", cls: "border-accent text-accent-text", hint: "Dil modeli (Claude) çağrılır" },
  rule: { label: "Kural", cls: "", hint: "Python kodu; aynı veri her zaman aynı sonucu verir" },
  dynatrace: { label: "Dynatrace", cls: "", hint: "Dynatrace'ten MCP üzerinden salt okunur query" },
  db: { label: "Platform verisi", cls: "", hint: "Platformun kendi PostgreSQL veritabanı" },
};

interface Step {
  id: string;
  name: string;
  kind: Kind;
  short: string;
  does: string[];
  writes: string;
  links: { to: string; label: string; sre?: boolean }[];
  optional?: string;
}

const CHAT: Step[] = [
  {
    id: "route", name: "route", kind: "model", short: "Soruyu yorumlar",
    does: [
      "Soru önce girdi guardrail'inden geçer: prompt injection engellenir, gizli ve kişisel değerler maskelenir.",
      "Model soruyu sınıflandırır: analiz mi, karşılaştırma mı, geçmiş sorusu mu, takip mi, genel soru mu.",
      "Sorudan uygulama, zaman aralığı, mekanizma ve arama kelimelerini çıkarır.",
    ],
    writes: "intent, odak uygulamalar, zaman aralığı",
    links: [{ to: "/agent-trace", label: "Agent Trace", sre: true }, { to: "/context-windows", label: "Context Windows", sre: true }],
  },
  {
    id: "investigate", name: "investigate", kind: "dynatrace", short: "Analizi çalıştırır",
    optional: "yalnız analiz ve karşılaştırma sorularında",
    does: [
      "Aşağıdaki analiz graph'ını iç run olarak çalıştırır.",
      "Bu adımda model çağrısı yoktur: veri toplama, risk score ve Root Cause adayları kuralla üretilir.",
      "Sonuç bir inceleme kaydı olarak saklanır; her bulgunun evidence kimliği vardır.",
    ],
    writes: "inceleme özeti, risk score, mekanizmalar, evidence",
    links: [{ to: "/activity", label: "Agent Activity" }, { to: "/mcp-calls", label: "MCP Çağrıları", sre: true }, { to: "/investigations", label: "İncelemeler" }],
  },
  {
    id: "recall", name: "recall", kind: "db", short: "Geçmişi hatırlar",
    optional: "genel sorularda atlanır",
    does: [
      "Geçmiş incelemeleri, incident'ları, RCA raporlarını, runbook'ları ve bilinen sorunları arar.",
      "Analiz turunda arama belirtiye dayanır: güncel analizin belirti parmak izi eskilerle karşılaştırılır.",
      "Model çağrısı ve vektör araması yoktur. Bulunan kayıtlar bağlama girmeden önce guardrail'den geçer.",
    ],
    writes: "geçmiş kayıtlar ve sayıları",
    links: [{ to: "/agent-memory?tab=retrieval", label: "Agent Memory › Retrieval", sre: true }, { to: "/knowledge", label: "Bilgi bankası" }],
  },
  {
    id: "respond", name: "respond", kind: "model", short: "Yanıtı yazar",
    does: [
      "Model; analiz sonucunu ve geçmiş kayıtları kullanarak yanıtı yazar. Skoru ve ölçümü değiştiremez.",
      "Bağlama girecek içerik token bütçesine göre seçilir (Context Injection).",
      "Yanıt çıktı guardrail'inden geçer: evidence'ı olmayan iddia, skor tutarsızlığı ve gizli değer denetlenir.",
      "Model kullanılamazsa yanıt kuralla (deterministik) üretilir; bu durum yanıtta belirtilir.",
    ],
    writes: "yanıt, öneriler, yanıt kaynağı",
    links: [{ to: "/context-windows", label: "Context Windows", sre: true }, { to: "/guardrails", label: "Guardrails", sre: true }, { to: "/llm", label: "LLM Monitoring", sre: true }],
  },
];

const ANALYSIS: Step[] = [
  {
    id: "plan", name: "plan", kind: "rule", short: "Pencereleri belirler",
    does: ["İnceleme penceresini ve karşılaştırma (baseline) penceresini belirler.", "Run'ın süre, query ve token bütçesini başlatır."],
    writes: "zaman pencereleri, bütçe",
    links: [{ to: "/agent-trace", label: "Agent Trace", sre: true }],
  },
  {
    id: "collect", name: "collect", kind: "dynatrace", short: "Evidence toplar",
    does: [
      "Sabit bir query kataloğunu Dynatrace'te MCP üzerinden çalıştırır. Query'leri model yazmaz.",
      "Her query middleware zincirinden geçer: allowlist, parametre doğrulama, bütçe, retry.",
      "Dönen her sonuç bir evidence kaydı olur. Veri gelmezse “veri yok” yazılır; örnek veri kullanılmaz.",
    ],
    writes: "query sonuçları, evidence kayıtları",
    links: [{ to: "/mcp-calls", label: "MCP Çağrıları", sre: true }, { to: "/agent-middleware?tab=timeline", label: "Middleware › Run Timeline", sre: true }],
  },
  {
    id: "analyze", name: "analyze", kind: "rule", short: "Skoru hesaplar",
    does: [
      "Ölçümlerden feature çıkarır ve data coverage'ı ölçer.",
      "Risk score'u ve olası mekanizmaları (row lock, connection pool, CPU …) kuralla hesaplar.",
      "Kaynak ve etkilenen uygulamaları belirler. Bu adımda model yoktur.",
    ],
    writes: "risk score, mekanizmalar, kaynak / etkilenen uygulamalar",
    links: [{ to: "/investigations", label: "İncelemeler" }],
  },
  {
    id: "extra_evidence", name: "extra_evidence", kind: "dynatrace", short: "Ek evidence ister",
    optional: "yalnız bulunan mekanizma gerektirirse; iterasyon sınırı vardır",
    does: ["Bulunan mekanizmaya göre hedefli ek query çalıştırır: örneğin lock zinciri ayrıntısı ya da en pahalı SQL'ler.", "Karar kuralla verilir ve nedeniyle kaydedilir."],
    writes: "ek evidence",
    links: [{ to: "/agent-trace", label: "Agent Trace", sre: true }],
  },
  {
    id: "explain", name: "explain", kind: "rule", short: "Bulguları anlatır",
    does: [
      "Hesaplanmış bulguları okunur bir açıklamaya çevirir.",
      "AI Danışma'da açıklama kuralla üretilir; yanıtı respond adımındaki model yazar.",
      "Tek başına çalışan analizlerde (zamanlanmış, elle) açıklamayı model yazabilir; yazamazsa kurala düşer.",
    ],
    writes: "açıklama ve kaynağı",
    links: [{ to: "/rca", label: "RCA raporları" }],
  },
  {
    id: "finalize", name: "finalize", kind: "rule", short: "Raporu kaydeder",
    does: ["Bütçe kullanımını toplar ve nihai raporu oluşturur.", "Rapor ve tüm izler platform veritabanına yazılır."],
    writes: "rapor, bütçe özeti",
    links: [{ to: "/investigations", label: "İncelemeler" }, { to: "/llm", label: "LLM Monitoring", sre: true }],
  },
];

/** Doğrulama koşusu: docs/lab/chaos-v2-agent-eval.md (2026-11-24). Etiketler koşudan önce yazıldı. */
const EVAL: { c: string; chaos: string; agent: string; ok: boolean }[] = [
  { c: "V0", chaos: "Arıza yok (yalnız normal trafik)", agent: "Olay yok; yanlış alarm üretmedi", ok: true },
  { c: "V10", chaos: "Connection pressure (reservation, checkin)", agent: "global_connection_pressure — checkin, reservation", ok: true },
  { c: "V11", chaos: "Container CPU pressure (reservation)", agent: "app_container_cpu — reservation", ok: true },
  { c: "V13", chaos: "Veritabanı yolunda network latency (flightops)", agent: "pool_saturation — flightops; network latency'yi bulamadı", ok: false },
  { c: "V14", chaos: "Veritabanı yolunda paket kaybı (checkin)", agent: "network_path_latency — checkin", ok: true },
  { c: "V03", chaos: "Row Lock (flightops)", agent: "row_lock — flightops; etkilenen 3 / 3 uygulama", ok: true },
  { c: "V18", chaos: "Çok uygulamalı independent load", agent: "independent_load; veritabanı ya da ağ suçlanmadı", ok: true },
];

function Flow({ title, description, steps }: { title: string; description: string; steps: Step[] }) {
  const { can } = useAuth();
  const [sel, setSel] = useState(steps[0].id);
  const s = steps.find((x) => x.id === sel) ?? steps[0];
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <div className="p-3">
        <div role="tablist" aria-label={title} className="flex flex-wrap items-stretch gap-1.5">
          {steps.map((st, i) => (
            <div key={st.id} className="flex items-center gap-1.5">
              {i > 0 && <ArrowRight aria-hidden className="size-4 shrink-0 text-muted" />}
              <button
                type="button"
                role="tab"
                aria-selected={st.id === sel}
                onClick={() => setSel(st.id)}
                className={cn(
                  "flex min-w-28 flex-col items-start gap-1 rounded-md border px-2.5 py-1.5 text-left",
                  st.id === sel ? "border-accent bg-surface-2" : "border-line hover:bg-surface-2",
                  st.optional && "border-dashed",
                )}
              >
                <span className="font-mono text-sm font-medium text-ink">{st.name}</span>
                <span className="text-xs text-ink-2">{st.short}</span>
                <Badge className={KIND[st.kind].cls} title={KIND[st.kind].hint}>{KIND[st.kind].label}</Badge>
              </button>
            </div>
          ))}
        </div>
        <div role="tabpanel" className="mt-3 rounded-md border border-line bg-surface-2 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-medium text-ink">{s.name}</span>
            <Badge className={KIND[s.kind].cls}>{KIND[s.kind].label}</Badge>
            <span className="text-xs text-muted">{KIND[s.kind].hint}</span>
          </div>
          {s.optional && <p className="mt-1 text-xs text-muted">Koşullu adım: {s.optional}.</p>}
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
            {s.does.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-2">
            <span className="text-muted">State'e yazdığı:</span> {s.writes}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-muted">Nerede izlenir:</span>
            {s.links.filter((l) => !l.sre || can("sre")).map((l) => (
              <Link key={l.to} to={l.to} className="text-accent-text hover:underline">
                {l.label}
              </Link>
            ))}
          </p>
        </div>
      </div>
    </Card>
  );
}

const PRINCIPLES: [string, string][] = [
  ["Yalnız okur", "Agent Dynatrace'ten veri okur; hiçbir sisteme yazmaz, komut çalıştırmaz. Değişiklik gerektiren öneri onay talebi olur."],
  ["Skoru model hesaplamaz", "Risk score ve Root Cause adayları kuralla hesaplanır. Model bunları anlatır, değiştiremez."],
  ["Her iddia evidence'a bağlı", "Yanıttaki her bulgu bir evidence kimliği taşır; evidence'ı olmayan iddia çıktı denetiminde işaretlenir."],
  ["Her adım kayıtlı", "Model çağrısı, query, hafıza araması ve guardrail kararı run kimliğiyle saklanır ve arayüzden açılır."],
];

const LAYERS: { name: string; text: string; to: string }[] = [
  { name: "Guardrails", text: "Girdi, node, model, tool, hafıza ve çıktı aşamalarında policy denetimi. Engellenen istek modele ulaşmaz.", to: "/guardrails" },
  { name: "Middleware", text: "Her model ve tool çağrısının çevresinde çalışır: bütçe, retry, allowlist, maskeleme, süre ölçümü.", to: "/agent-middleware" },
  { name: "Memory", text: "Geçmiş incelemelerden öğrenme: kısa süreli konuşma hafızası ve uzun süreli kayıtlar.", to: "/agent-memory" },
  { name: "Trace", text: "Node'lar, state değişiklikleri ve çağrılar run bazında izlenir.", to: "/agent-trace" },
];

export default function HowItWorksPage() {
  const { can } = useAuth();
  const pass = EVAL.filter((e) => e.ok).length;
  return (
    <Page>
      <PageHeader
        title="Nasıl çalışır"
        description="Bir sorunun yanıta dönüşmesi: hangi adım ne yapar, model nerede çalışır, her adım hangi ekranda izlenir. Bir adıma tıklayın."
      />
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {PRINCIPLES.map(([t, d]) => (
            <Card key={t} className="p-3">
              <div className="text-sm font-medium text-ink">{t}</div>
              <p className="mt-1 text-xs text-ink-2">{d}</p>
            </Card>
          ))}
        </div>

        <Flow
          title="1 · Sohbet graph'ı (AI Danışma)"
          description="Kullanıcının sorusu bu dört adımdan geçer. Model yalnız ilk ve son adımda çalışır."
          steps={CHAT}
        />
        <Flow
          title="2 · Analiz graph'ı (investigate adımının içi)"
          description="Veriyi toplayan ve skoru hesaplayan graph. Zamanlanmış ve elle başlatılan analizler de bunu çalıştırır."
          steps={ANALYSIS}
        />

        <Card>
          <CardHeader title="3 · Her adımın çevresindeki katmanlar" description="Graph'ın adımları bu katmanların içinde çalışır; her biri ayrı bir ekrandan izlenir ve yönetilir." />
          <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
            {LAYERS.map((l) => (
              <div key={l.name} className="rounded-md border border-line p-2.5">
                <div className="text-sm font-medium text-ink">{l.name}</div>
                <p className="mt-1 text-xs text-ink-2">{l.text}</p>
                {can("sre") && (
                  <Link to={l.to} className="mt-1 inline-block text-xs text-accent-text hover:underline">
                    Ekranı aç
                  </Link>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title={`4 · Doğrulama: ${pass} / ${EVAL.length} senaryoda doğru teşhis`}
            description="Lab ortamında bilinen arızalar üretildi; agent yalnız zaman aralığını gördü. Beklenen sonuçlar koşudan önce yazıldı."
          />
          <div className="overflow-x-auto p-3">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Case</th>
                  <th className="py-1 pr-3 font-medium">Üretilen arıza</th>
                  <th className="py-1 pr-3 font-medium">Agent'ın teşhisi</th>
                  <th className="py-1 font-medium">Sonuç</th>
                </tr>
              </thead>
              <tbody>
                {EVAL.map((e) => (
                  <tr key={e.c} className="border-t border-line">
                    <td className="py-1.5 pr-3 font-mono">{e.c}</td>
                    <td className="py-1.5 pr-3 text-ink-2">{e.chaos}</td>
                    <td className="py-1.5 pr-3 text-ink-2">{e.agent}</td>
                    <td className={cn("py-1.5 font-medium", e.ok ? "text-st-good-ink" : "text-st-critical")}>{e.ok ? "doğru" : "kaçırdı"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-2xs text-muted">
              Koşu tarihi 24 Kasım 2026. Kaçırılan V13: network latency uygulamanın kendi lock'larını uzattığı için connection pool sorunu olarak göründü; kural sonuca göre yeniden ayarlanmadı.
              Senaryo kataloğu bu tarihten sonra değişti; güncel katalog için koşu tekrarlanmadı.
            </p>
          </div>
        </Card>
      </div>
    </Page>
  );
}
