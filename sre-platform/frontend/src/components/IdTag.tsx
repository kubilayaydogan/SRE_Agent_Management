/* Kimlik etiketi: kimliğin önünde ne olduğunu söyleyen kısa ad (Sohbet turu, Analiz, Danışma, İnceleme). */
import { CopyId, Mono } from "@/components/ui/primitives";
import { ID_KIND_HINT, ID_KIND_LABEL, idKind, type IdKind } from "@/lib/ids";
import { cn } from "@/lib/utils";

const TONE: Record<IdKind, string> = {
  conversation: "border-accent/40 text-accent-text",
  chat_turn: "border-st-serious/40 text-st-serious-ink",
  analysis: "border-st-good/40 text-st-good-ink",
  investigation: "border-st-warning/40 text-st-warning-ink",
  custom_agent: "border-line text-ink-2",
  evaluation: "border-line text-ink-2",
  evidence: "border-line text-ink-2",
  unknown: "border-line text-muted",
};

/** Yalnız tür etiketi. `kind` verilmezse kimliğin biçiminden okunur. */
export function IdKindBadge({ id, kind, className }: { id?: string | null; kind?: IdKind; className?: string }) {
  const k = kind ?? idKind(id);
  return (
    <span title={ID_KIND_HINT[k]} className={cn("inline-flex shrink-0 items-center rounded border px-1 py-px text-2xs font-medium leading-tight", TONE[k], className)}>
      {ID_KIND_LABEL[k]}
    </span>
  );
}

/** Tür etiketi + kimlik (+ kopyalama). */
export function IdTag({ id, kind, copy, className }: { id: string | null | undefined; kind?: IdKind; copy?: boolean; className?: string }) {
  if (!id) return <Mono className={className}>—</Mono>;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 align-middle", className)}>
      <IdKindBadge id={id} kind={kind} />
      {copy ? <CopyId value={id} /> : <Mono className="min-w-0 truncate">{id}</Mono>}
    </span>
  );
}
