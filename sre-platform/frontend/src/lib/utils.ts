import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const NA = "—";

/** Sayı yoksa "—" döner; ASLA 0 uydurmaz. */
export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return NA;
  return v.toLocaleString("tr-TR", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function fmtMs(v: number | null | undefined): string {
  if (v === null || v === undefined) return NA;
  if (v >= 10_000) return `${fmtNum(v / 1000, 1)} sn`;
  return `${fmtNum(v, v < 10 ? 1 : 0)} ms`;
}

export function fmtPct(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined) return NA;
  return `%${fmtNum(ratio * 100, digits)}`;
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return NA;
  if (ms < 1000) return `${fmtNum(ms, ms < 10 ? 2 : 0)} ms`; // kesirli değer ham yazılmaz (750.006 → 750 ms)
  const s = ms / 1000;
  if (s < 60) return `${fmtNum(s, 1)} sn`;
  return `${Math.floor(s / 60)} dk ${Math.round(s % 60)} sn`;
}

/** Görüntü tercihleri (Settings > General). Kayıtlar UTC'dir; yalnız gösterim değişir. */
export type DateFormat = "dd.MM.yyyy HH:mm" | "yyyy-MM-dd HH:mm";
const display: { tz: string | undefined; fmt: DateFormat } = { tz: "Europe/Istanbul", fmt: "dd.MM.yyyy HH:mm" };

export function setDisplayPrefs(p: { timezone?: string; date_format?: DateFormat }) {
  if (p.timezone) display.tz = p.timezone === "browser" ? undefined : p.timezone;
  if (p.date_format) display.fmt = p.date_format;
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** ISO zaman damgasını "Gün-Ay-Yıl Saat:Dakika" olarak yazar (görüntüleme saat diliminde). Zaman damgası değilse null. */
export function fmtIsoDmy(v: string): string | null {
  if (!ISO_TS.test(v)) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("tr-TR", { timeZone: display.tz, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

export function fmtTime(iso: string | null | undefined, withDate = true): string {
  if (!iso) return NA;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return NA;
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: display.tz,
    ...(withDate ? { day: "2-digit", month: "2-digit", year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  };
  if (withDate && display.fmt === "yyyy-MM-dd HH:mm") {
    const p = Object.fromEntries(new Intl.DateTimeFormat("tr-TR", opts).formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  }
  return d.toLocaleString("tr-TR", opts);
}

export function fmtRelative(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return NA;
  const diff = (now - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "az önce";
  if (diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
  return `${Math.floor(diff / 86400)} gün önce`;
}

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : NA;
}

/** Danışma ID: danışmanın (conversation) kimliğinden üretilen kısa, okunur ad. Aynı danışma her ekranda aynı ID'yi taşır. */
export function danismaId(id: string | null | undefined): string {
  return id ? `DNS-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}` : NA;
}

/** İncelemeyi başlatan kaynağın adı (tek ad: her ekranda aynı). */
export const KAYNAK_TR: Record<string, string> = {
  chat: "Danışma",
  manual: "Manuel inceleme",
  scheduled: "Periyodik inceleme",
  watch: "Sağlık kontrolü",
  import: "İçe aktarım",
};

const INCELEME_ID_PREFIX: Record<string, string> = { manual: "MNL", scheduled: "PRD", watch: "SGK" };

/** Danışma dışı incelemelerin ID'si: kaynağa göre önek + inceleme kimliğinin ilk 8 hex karakteri
 *  (MNL- manuel inceleme, PRD- periyodik inceleme, SGK- sağlık kontrolü). Danışmadan başlayanlar Danışma ID taşır. */
export function incelemeId(trigger: string | null | undefined, id: string | null | undefined): string | null {
  const pre = trigger ? INCELEME_ID_PREFIX[trigger.toLowerCase()] : undefined;
  return pre && id ? `${pre}-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}` : null;
}

export function qs(params: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    p.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
