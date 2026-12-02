import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** Kayıt kimlikleri: inv:…, inc:…, rca:…, rb:…, ki:… (UUID ya da kısaltması) ve ev-… (evidence, 10 hex). */
export const RECORD_ID = /\b(?:(?:inv|inc|rca|rb|ki):[0-9a-f][0-9a-f-]*[0-9a-f]|ev-[0-9a-f]{6,})\b/gi;

type MdNode = { type: string; value?: string; children?: MdNode[]; data?: { hProperties?: Record<string, string> } };

/** Metindeki kayıt kimliklerini kalın yapar. Kod bloğu, bağlantı ve zaten kalın olan metne dokunmaz; yalnız kimlikten oluşan satır içi kod da kalın olur. */
export function remarkBoldIds() {
  const walk = (node: MdNode) => {
    if (!node.children || node.type === "strong" || node.type === "link" || node.type === "linkReference") return;
    const out: MdNode[] = [];
    for (const ch of node.children) {
      // LLM kimliği `…` içinde yazdıysa: kod biçimi kalır, kalın yapılır
      if (ch.type === "inlineCode" && ch.value && new RegExp(`^(?:${RECORD_ID.source})$`, "i").test(ch.value.trim())) {
        out.push({ type: "strong", data: { hProperties: { className: "rec-id" } }, children: [ch] });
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
        out.push({ type: "strong", data: { hProperties: { className: "rec-id" } }, children: [{ type: "text", value: m[0] }] });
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
}: {
  children: string;
  className?: string;
  streaming?: boolean;
  /** Agent yanıtlarında kayıt kimliklerini (inv:…, inc:…, rb:…, ev-… vb.) kalın gösterir. */
  boldIds?: boolean;
}) {
  return (
    <div className={cn("prose-sre", streaming && "caret", className)}>
      <ReactMarkdown
        remarkPlugins={boldIds ? [remarkGfm, remarkBoldIds] : [remarkGfm]}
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
