import { useEffect, useState } from "react";

const CHECK_MS = 5 * 60_000;

/** Yüklü sayfanın giriş paketi (ör. /assets/index-abc123.js); geliştirme ortamında null. */
function currentEntry(): string | null {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return el ? new URL(el.src, window.location.href).pathname : null;
}

/** Sunucudaki ana sayfanın giriş paketi. Okunamazsa null (ağ hatası sürüm değişikliği sayılmaz). */
export async function publishedEntry(): Promise<string | null> {
  try {
    const r = await fetch("/index.html", { cache: "no-store", headers: { Accept: "text/html" } });
    if (!r.ok) return null;
    const m = /<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/.exec(await r.text());
    return m ? new URL(m[1], window.location.href).pathname : null;
  } catch {
    return null;
  }
}

/**
 * Yeni bir sürüm yayınlandıysa true. Açık sekme eski paketle çalışmaya devam ettiği için kullanıcıya "yenile" önerilir.
 * İlk kontrol 5 dakika sonra yapılır; sekme yeniden görünür olduğunda da (son kontrolden 5 dakika geçtiyse) denenir.
 */
export function useNewVersion(): boolean {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const mine = currentEntry();
    if (!mine) return;
    let last = Date.now();
    let stop = false;
    const check = async () => {
      last = Date.now();
      const pub = await publishedEntry();
      if (!stop && pub && pub !== mine) setStale(true);
    };
    const t = window.setInterval(check, CHECK_MS);
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= CHECK_MS) void check();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  return stale;
}
