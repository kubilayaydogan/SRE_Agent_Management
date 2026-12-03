/* Kimlik sözlüğü: bir sorunun ürettiği kimliklerin her ekranda aynı adla anılması için tek kaynak.
   Tür, kimliğin biçiminden okunur; sunucuya sorulmaz. */

export type IdKind = "conversation" | "chat_turn" | "analysis" | "investigation" | "custom_agent" | "evaluation" | "evidence" | "unknown";

export const ID_KIND_LABEL: Record<IdKind, string> = {
  conversation: "Danışma",
  chat_turn: "Sohbet turu",
  analysis: "Analiz",
  investigation: "İnceleme",
  custom_agent: "Agent çalıştırması",
  evaluation: "Değerlendirme",
  evidence: "Evidence",
  unknown: "Kimlik",
};

/** Her türün tek cümlelik anlamı (ipucu ve arama sayfası için). */
export const ID_KIND_HINT: Record<IdKind, string> = {
  conversation: "Bir sohbetin tamamı; içinde birden çok soru olabilir",
  chat_turn: "Sohbetteki tek bir soru ve cevabı",
  analysis: "Bir sorunun başlattığı analiz graph'ı çalıştırması",
  investigation: "Analizin kullanıcıya gösterilen kaydı",
  custom_agent: "Agent Builder'da tanımlı bir agent'ın çalıştırması",
  evaluation: "Agent Evaluation çalıştırması",
  evidence: "Analizin dayandığı tek bir evidence kaydı",
  unknown: "Türü biçiminden anlaşılamayan kimlik",
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Kimliğin türünü biçiminden çıkarır. `chat-` öneki iki ayrı şeyde kullanılır: ardından UUID gelirse sohbet turu,
 *  tarih-saat gelirse o turun başlattığı analizdir. */
export function idKind(id: string | null | undefined): IdKind {
  const v = (id ?? "").trim();
  if (!v) return "unknown";
  if (/^DNS-[0-9a-f]{4,8}$/i.test(v) || /^conv-/i.test(v)) return "conversation";
  if (/^(MNL|PRD|SGK)-[0-9a-f]{4,8}$/i.test(v) || new RegExp(`^inv:${UUID}$`, "i").test(v)) return "investigation";
  if (new RegExp(`^chat-${UUID}`, "i").test(v)) return "chat_turn";
  if (/^eval-/i.test(v)) return "evaluation";
  if (/^ev-/i.test(v)) return "evidence";
  if (/^agent-/i.test(v)) return "custom_agent";
  if (/^[a-z]+-\d{8}-\d{6}-[0-9a-f]+/i.test(v) || /^(rep|hc-job|inc)-/i.test(v)) return "analysis";
  return "unknown";
}

/** Run filtresi olan arama kutularının ortak açıklaması: hangi kimlik yazılırsa yazılsın aynı işin kayıtları gelir. */
export const RUN_SEARCH_PLACEHOLDER = "Sohbet turu, analiz ya da Danışma ID";
export const RUN_SEARCH_TITLE =
  "Sohbet turu (chat-…), analiz (rep-… ya da chat-tarih-…), Danışma (DNS-…) ya da inceleme (MNL-/PRD-/SGK-) ID'si yazılabilir; hangisi yazılırsa yazılsın aynı işe ait kayıtlar gelir.";
