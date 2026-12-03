import { Fragment, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** Kayıt kimlikleri: inv:…, inc:…, rca:…, rb:…, ki:… (UUID ya da kısaltması) ve ev-… (evidence, 10 hex). */
export const RECORD_ID = /\b(?:(?:inv|inc|rca|rb|ki):[0-9a-f][0-9a-f-]*[0-9a-f]|ev-[0-9a-f]{6,})\b/gi;

/** Uygulama adları: bilinen adlar + "…-service" kalıbı (ör. checkin-service). Uzun ad önce eşleşir. */
export function appNameRx(names: string[] = []): RegExp {
  const esc = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\w-])(?:${[...esc, "[a-z][a-z0-9]*(?:-[a-z0-9]+)*-service"].join("|")})(?![\\w-])`, "g");
}

/** Düz metinde uygulama adlarını kalın yazar (markdown olmayan RCA alanları için). */
export function BoldApps({ text, names }: { text: string; names?: string[] }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(appNameRx(names))) {
    const i = m.index ?? 0;
    if (i > last) out.push(<Fragment key={`t${i}`}>{text.slice(last, i)}</Fragment>);
    out.push(
      <strong key={`a${i}`} className="app-name font-semibold text-ink">
        {m[0]}
      </strong>,
    );
    last = i + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return <>{out}</>;
}

type MdNode = { type: string; value?: string; children?: MdNode[]; data?: { hProperties?: Record<string, string> } };

/** Metindeki kayıt kimliklerini kalın yapar. Kod bloğu, bağlantı ve zaten kalın olan metne dokunmaz; yalnız kimlikten oluşan satır içi kod da kalın olur. */
export function remarkBoldIds() {
  return remarkBold(RECORD_ID, "rec-id", true);
}

/** Metindeki uygulama adlarını kalın yapar (RCA raporları). Kod, bağlantı ve zaten kalın metne dokunmaz. */
export function remarkBoldApps(names?: string[]) {
  return () => remarkBold(appNameRx(names), "app-name", false);
}

function remarkBold(rx: RegExp, className: string, inlineCode: boolean) {
  const RECORD_ID = rx;
  const walk = (node: MdNode) => {
    if (!node.children || node.type === "strong" || node.type === "link" || node.type === "linkReference") return;
    const out: MdNode[] = [];
    for (const ch of node.children) {
      // LLM kimliği `…` içinde yazdıysa: kod biçimi kalır, kalın yapılır
      if (inlineCode && ch.type === "inlineCode" && ch.value && new RegExp(`^(?:${RECORD_ID.source})$`, "i").test(ch.value.trim())) {
        out.push({ type: "strong", data: { hProperties: { className } }, children: [ch] });
        continue;
      }
      if (ch.type !== "text" || !ch.value) {
        walk(ch);
        out.push(ch);
        continue;
      }
      let last = 0;
      for (const m of ch.value.matchAll(RECORD_ID)) {
        const i = m.index ?? 0;
        if (i > last) out.push({ type: "text", value: ch.value.slice(last, i) });
        out.push({ type: "strong", data: { hProperties: { className } }, children: [{ type: "text", value: m[0] }] });
        last = i + m[0].length;
      }
      if (last === 0) out.push(ch);
      else if (last < ch.value.length) out.push({ type: "text", value: ch.value.slice(last) });
    }
    node.children = out;
  };
  return (tree: MdNode) => walk(tree);
}

/** Ajan / RCA markdown'ı. Ham HTML KAPALI (react-markdown varsayılanı) → XSS yok; bağlantılar yeni sekmede, noreferrer. */
export function Markdown({
  children,
  className,
  streaming,
  boldIds,
  boldApps,
}: {
  /** RCA raporlarında uygulama adlarını (bilinen adlar + "…-service") kalın gösterir. */
  boldApps?: string[];
  children: string;
  className?: string;
  streaming?: boolean;
  /** Agent yanıtlarında kayıt kimliklerini (inv:…, inc:…, rb:…, ev-… vb.) kalın gösterir. */
  boldIds?: boolean;
}) {
  return (
    <div className={cn("prose-sre", streaming && "caret", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, ...(boldIds ? [remarkBoldIds] : []), ...(boldApps ? [remarkBoldApps(boldApps)] : [])]}
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {c}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
