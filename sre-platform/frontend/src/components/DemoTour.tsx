import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { cn } from "@/lib/utils";

/** Sunum turu: ürünü ekran ekran anlatmak için sabit bir sıra. Yalnız gezinme yapar; veri okumaz, kayıt yazmaz. */
export const TOUR: { title: string; to: string; say: string; show: string }[] = [
  { title: "Nasıl çalışır", to: "/how-it-works", say: "Agent iki graph'tan oluşur. Model yalnız soruyu yorumlarken ve yanıtı yazarken çalışır; ölçüm ve skor kuralla hesaplanır.", show: "Şemada bir adıma tıklayın: kim çalıştırır, nerede izlenir." },
  { title: "Overview", to: "/", say: "Platformun o anki durumu: açık incident'lar, son incelemeler, agent'ın sağlığı.", show: "Açık incident ve son inceleme satırları." },
  { title: "AI Danışma", to: "/investigate", say: "Kullanıcı doğal dille sorar. Agent Dynatrace'ten veriyi kendi toplar; sisteme dokunmaz, yalnız okur.", show: "“Son 15 dakikayı analiz et” sorusunu sorun; adımlar canlı akar." },
  { title: "Yanıtın ayak izi", to: "/investigate", say: "Her yanıtın altında nasıl üretildiği yazar: kaç model çağrısı, kaç Dynatrace query'si, hafıza, guardrail. Hepsi kayıtlı ve tıklanabilir.", show: "Yanıtın altındaki kutular; risk score ve evidence kimlikleri." },
  { title: "Agent Trace", to: "/agent-trace", say: "Bir sorunun hangi node'lardan geçtiği, her node'un state'e ne yazdığı adım adım görünür.", show: "Son run'ı açın: route → investigate → recall → respond." },
  { title: "MCP Çağrıları", to: "/mcp-calls", say: "Dynatrace'e giden her query kayıtlıdır. Query'leri model yazmaz; sabit bir katalogdan çalışır.", show: "Bir çağrının DQL'i, süresi ve dönen kayıt sayısı." },
  { title: "Context Windows", to: "/context-windows", say: "Modele tam olarak ne gönderildiği görülür: sistem prompt'u, evidence, geçmiş kayıt, token dağılımı.", show: "Bir çağrının bölümleri ve token bütçesi." },
  { title: "Agent Memory", to: "/agent-memory?tab=retrieval", say: "Agent geçmiş incelemelerden öğrenir: benzer belirtili eski olayları bulur ve yanıta kaynak gösterir.", show: "Bir retrieval kaydı: aşamalar, SQL, seçilen ve dışlanan kayıtlar." },
  { title: "Agent Middleware", to: "/agent-middleware?tab=timeline", say: "Her model ve tool çağrısı bir middleware zincirinden geçer: bütçe, retry, allowlist, maskeleme.", show: "Run Timeline'da bir çağrının akış görünümü." },
  { title: "Guardrails", to: "/guardrails", say: "Girdi, tool çağrısı, hafıza ve çıktı ayrı ayrı denetlenir. Prompt injection denemesi modele ulaşmadan engellenir.", show: "Açık ihlaller; istenirse canlı bir injection denemesi." },
  { title: "LLM Monitoring", to: "/llm", say: "Token ve maliyet run bazında izlenir; bütçe aşılırsa çağrı yapılmaz.", show: "Maliyet ve model dağılımı." },
  { title: "Agent Builder ve Settings", to: "/agent-builder", say: "Agent'ın graph'ı, modeli, hafıza ve guardrail ayarları arayüzden yönetilir; kurulum on-prem'dir, veri dışarı çıkmaz.", show: "Graph görünümü; ardından Settings." },
];

const OPEN_KEY = "sre.tour.open";
const STEP_KEY = "sre.tour.step";

function read(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function write(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* depolama kapalıysa tur yalnız bu sekmede yaşar */
  }
}

export interface TourState {
  open: boolean;
  step: number;
  toggle: () => void;
  setStep: (i: number) => void;
}

export function useDemoTour(): TourState {
  const [open, setOpen] = useState(() => read(OPEN_KEY) === "1");
  const [step, setStepRaw] = useState(() => Math.min(TOUR.length - 1, Math.max(0, Number(read(STEP_KEY)) || 0)));
  const toggle = useCallback(() => setOpen((o) => (write(OPEN_KEY, o ? "0" : "1"), !o)), []);
  const setStep = useCallback((i: number) => {
    const n = Math.min(TOUR.length - 1, Math.max(0, i));
    write(STEP_KEY, String(n));
    setStepRaw(n);
  }, []);
  return { open, step, toggle, setStep };
}

export function DemoTour({ tour }: { tour: TourState }) {
  const nav = useNavigate();
  const s = TOUR[tour.step];
  const go = (i: number) => {
    const n = Math.min(TOUR.length - 1, Math.max(0, i));
    tour.setStep(n);
    nav(TOUR[n].to);
  };
  return (
    <aside aria-label="sunum turu" className="fixed bottom-3 right-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border border-line-strong bg-surface shadow-lg">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <span className="text-xs font-medium text-ink">
          Sunum turu · {tour.step + 1} / {TOUR.length}
        </span>
        <button type="button" onClick={tour.toggle} aria-label="turu kapat" className="text-muted hover:text-ink">
          <X className="size-4" />
        </button>
      </div>
      <div className="px-3 py-2">
        <button type="button" onClick={() => nav(s.to)} className="text-left text-sm font-medium text-accent-text hover:underline">
          {s.title}
        </button>
        <p className="mt-1 text-xs text-ink-2">{s.say}</p>
        <p className="mt-1 text-2xs text-muted">Göster: {s.show}</p>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-1.5">
        <button type="button" disabled={tour.step === 0} onClick={() => go(tour.step - 1)} className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink disabled:opacity-40">
          <ArrowLeft className="size-3.5" /> Önceki
        </button>
        <div className="flex gap-0.5" aria-hidden>
          {TOUR.map((t, i) => (
            <span key={t.title} className={cn("size-1.5 rounded-full", i === tour.step ? "bg-accent" : "bg-line-strong")} />
          ))}
        </div>
        <button type="button" disabled={tour.step === TOUR.length - 1} onClick={() => go(tour.step + 1)} className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink disabled:opacity-40">
          Sonraki <ArrowRight className="size-3.5" />
        </button>
      </div>
    </aside>
  );
}
