/* Katlanabilir JSON ağacı + ham JSON + arama + maskeli JSON kopyalama. Veri sunucuda maskelenmiştir; burada yeniden
   biçimlendirilmez (kopyalanan metin ekrandakiyle aynıdır). */
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Input, Segmented } from "@/components/ui/primitives";
import { cn, fmtIsoDmy } from "@/lib/utils";

type Mode = "tree" | "raw";

/** Ağaçta yazılan değer. Zaman damgaları okunur biçimde ("03-12-2026 15:27") gösterilir; Ham JSON özgün değeri korur. */
const scalarText = (v: unknown) => (typeof v === "string" ? JSON.stringify(fmtIsoDmy(v) ?? v) : String(v));

/** Metinde aranan ifadenin kaç kez geçtiği (büyük/küçük harf ayrımı yok; q küçük harfli gelir). */
function occurrences(text: string, q: string): number {
  if (!q) return 0;
  const t = text.toLowerCase();
  let n = 0;
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + q.length)) n++;
  return n;
}

/** Ağaçta görünen eşleşme sayısı: anahtar adları ve yaprak değerler. */
function countHits(v: unknown, q: string): number {
  if (!q) return 0;
  if (v === null || typeof v !== "object") return occurrences(scalarText(v), q);
  const arr = Array.isArray(v);
  return Object.entries(v as Record<string, unknown>).reduce((n, [k, x]) => n + (arr ? 0 : occurrences(k, q)) + countHits(x, q), 0);
}

/** Metni yazar; aranan ifadenin geçtiği yerleri yeşil zeminle işaretler. */
function Hi({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const t = text.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, from)) {
    if (i > from) parts.push(text.slice(from, i));
    parts.push(
      <mark key={i} className="rounded-sm bg-st-good/30 text-ink">
        {text.slice(i, i + q.length)}
      </mark>,
    );
    from = i + q.length;
  }
  if (!parts.length) return <>{text}</>;
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

function Scalar({ v, q }: { v: unknown; q: string }) {
  const cls = v === null ? "text-muted" : typeof v === "string" ? "text-st-good-ink" : typeof v === "number" ? "text-accent-text" : "text-st-warning-ink";
  return (
    <span className={cn("break-all", cls)} title={typeof v === "string" && fmtIsoDmy(v) ? v : undefined}>
      <Hi text={scalarText(v)} q={q} />
    </span>
  );
}

/** all: "Tümünü aç" (true) / "Tümünü daralt" (false; kök açık kalır) düğmesinin son seçimi; null → varsayılan derinlik. */
/** JSON path: state diff'iyle aynı biçim (a.b[0].c). */
const childPath = (parent: string, key: string, inArray: boolean) => (inArray ? `${parent}[${key}]` : parent ? `${parent}.${key}` : key);

/** Bir path'in kendisi ve tüm üst path'leri (a.b[0].c → a, a.b, a.b[0], a.b[0].c). */
export function pathPrefixes(path: string): string[] {
  const out: string[] = [];
  for (let i = 1; i < path.length; i++) if (path[i] === "." || path[i] === "[") out.push(path.slice(0, i));
  out.push(path);
  return out;
}

export const KEY_TIP_DELAY_MS = 1000;

/** Alan adı. Açıklaması varsa fare üzerinde 1 sn durunca adın üstünde kısa bir ipucu gösterir (ekran kenarında altına geçer). */
function KeyLabel({ children, className, bold, tip }: { children: ReactNode; className: string; bold: boolean; tip?: string }) {
  const [at, setAt] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const el = useRef<HTMLSpanElement>(null);
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setAt(null);
  };
  useEffect(() => hide, []);
  const show = () => {
    if (!tip) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = el.current?.getBoundingClientRect();
      if (r) setAt({ x: Math.max(8, Math.min(r.left, window.innerWidth - 340)), y: r.top < 90 ? r.bottom + 6 : r.top - 6, below: r.top < 90 });
    }, KEY_TIP_DELAY_MS);
  };
  return (
    <span ref={el} className={className} data-bold={bold ? "true" : undefined} onMouseEnter={show} onMouseLeave={hide} onMouseDown={hide}>
      {children}
      {at && tip && (
        <span
          role="tooltip"
          style={{ left: at.x, top: at.y, transform: at.below ? undefined : "translateY(-100%)" }}
          className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-line-strong bg-surface px-2 py-1 font-sans text-xs font-normal leading-snug whitespace-normal text-ink shadow-lg"
        >
          {tip}
        </span>
      )}
    </span>
  );
}

function Node({ k, v, depth, q, open0, all, isArrayItem = false, path = "", bold, describe, valueHint }: { k: string | null; v: unknown; depth: number; q: string; open0: number; all: boolean | null; isArrayItem?: boolean; path?: string; bold?: Set<string>; describe?: (path: string) => string | undefined; valueHint?: (path: string, value: unknown) => string | undefined }) {
  const isObj = v !== null && typeof v === "object";
  // Aranan ifadeyi içeren düğüm her zaman açılır ("Tümünü daralt" seçilmiş olsa da)
  const hit = q !== "" && countHits(v, q) > 0;
  const [open, setOpen] = useState<boolean | null>(null);
  const isOpen = open ?? (hit || (all === null ? depth < open0 : all || depth === 0));
  const label = k !== null && (
    <KeyLabel className={bold?.has(path) ? "font-bold text-ink" : "text-ink-2"} bold={!!bold?.has(path)} tip={isArrayItem ? undefined : describe?.(path)}>
      {isArrayItem ? k : <Hi text={k} q={q} />}:{" "}
    </KeyLabel>
  );
  if (!isObj) {
    return (
      <div className="pl-4 leading-5">
        {label}
        <Scalar v={v} q={q} />
        {valueHint?.(path, v) && <span className="ml-2 font-sans text-2xs text-muted">({valueHint(path, v)})</span>}
      </div>
    );
  }
  const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : Object.entries(v as Record<string, unknown>);
  const brace = Array.isArray(v) ? ["[", "]"] : ["{", "}"];
  return (
    <div className="leading-5">
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className="inline-flex items-center text-left hover:text-ink">
        <ChevronRight className={cn("size-3 shrink-0 text-muted transition-transform", isOpen && "rotate-90")} />
        {label}
        <span className="text-muted">
          {brace[0]}
          {!isOpen && `${entries.length} öğe${brace[1]}`}
        </span>
      </button>
      {isOpen && (
        <div className="ml-1.5 border-l border-line pl-1">
          {entries.map(([kk, x]) => (
            <Node key={kk} k={kk} v={x} depth={depth + 1} q={q} open0={open0} all={all} isArrayItem={Array.isArray(v)} path={childPath(path, kk, Array.isArray(v))} bold={bold} describe={describe} valueHint={valueHint} />
          ))}
          <span className="pl-1 text-muted">{brace[1]}</span>
        </div>
      )}
    </div>
  );
}

export function JsonView({ value, title, open = 2, className, maxH = "max-h-[60vh]", bold, describe, valueHint }: {
  /** Ağaç görünümünde anahtarı kalın yazılacak JSON path'leri (a.b[0].c biçiminde). */
  bold?: Set<string>;
  /** Alanın kısa açıklaması (JSON path'ine göre). Fare alan adının üzerinde 1 sn durunca gösterilir. */
  describe?: (path: string) => string | undefined;
  /** Değerin yanına yazılacak kısa not (tek başına okunamayan değerler için). */
  valueHint?: (path: string, value: unknown) => string | undefined;
  value: unknown;
  title?: string;
  open?: number;
  className?: string;
  maxH?: string;
}) {
  const [mode, setMode] = useState<Mode>("tree");
  const [q, setQ] = useState("");
  // gen: düğmeye her basışta ağaç yeniden kurulur; tek tek açılıp kapatılmış düğümler de seçime uyar
  const [fold, setFold] = useState<{ all: boolean | null; gen: number }>({ all: null, gen: 0 });
  const raw = useMemo(() => JSON.stringify(value, null, 2) ?? "null", [value]);
  const ql = q.trim().toLowerCase();
  // Sayı, o an görünen metne göre hesaplanır: ağaçta anahtar ve değerler, ham görünümde JSON metninin tamamı.
  const hits = useMemo(() => (mode === "raw" ? occurrences(raw, ql) : countHits(value, ql)), [mode, raw, value, ql]);
  // Ağacın key'i aramayı da içerir: arama değişince elle kapatılmış düğümler eşleşmeye göre yeniden açılır.
  // Arama değişince ilk eşleşme görünür alana kaydırılır
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ql) body.current?.querySelector("mark")?.scrollIntoView?.({ block: "nearest" });
  }, [ql, mode]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      toast.success("Maskeli JSON kopyalandı");
    } catch {
      toast.error("Kopyalanamadı");
    }
  };
  return (
    <div className={cn("min-w-0 rounded-md border border-line", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-1.5">
        {title && <span className="text-xs font-medium text-ink">{title}</span>}
        <span className="flex-1" />
        {ql && (
          <span role="status" aria-live="polite" className={cn("text-2xs font-medium", hits ? "text-st-good-ink" : "text-st-critical-ink")}>
            {hits ? `Bulundu (${hits})` : "Bulunmuyor"}
          </span>
        )}
        <Input aria-label={`${title ?? "JSON"} içinde ara`} placeholder="Ara" value={q} onChange={(e) => setQ(e.target.value)} className="h-7 w-32 text-xs" />
        {mode === "tree" && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setFold((f) => ({ all: true, gen: f.gen + 1 }))} title="Tümünü aç" aria-label={`${title ?? "JSON"} tümünü aç`}>
              <ChevronsUpDown className="size-3.5" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFold((f) => ({ all: false, gen: f.gen + 1 }))} title="Tümünü daralt" aria-label={`${title ?? "JSON"} tümünü daralt`}>
              <ChevronsDownUp className="size-3.5" />
            </Button>
          </>
        )}
        <Segmented<Mode> label="görünüm" value={mode} onChange={setMode} options={[{ value: "tree", label: "Ağaç" }, { value: "raw", label: "Ham JSON" }]} />
        <Button size="sm" variant="ghost" onClick={copy} title="Maskeli JSON'u kopyala" aria-label={`${title ?? "JSON"} kopyala`}>
          <Copy className="size-3.5" />
        </Button>
      </div>
      <div ref={body} className={cn("overflow-auto p-2 font-mono text-[11.5px]", maxH)}>
        {mode === "raw" ? (
          <pre className="whitespace-pre-wrap break-all text-ink-2">
            <Hi text={raw} q={ql} />
          </pre>
        ) : (
          <Node key={`${fold.gen}|${ql}`} k={null} v={value} depth={0} q={ql} open0={open} all={fold.all} bold={bold} describe={describe} valueHint={valueHint} />
        )}
      </div>
    </div>
  );
}
