import { describe, expect, it } from "vitest";
import { danismaId, incelemeId, fmtDuration, fmtMs, fmtNum, fmtPct, qs } from "@/lib/utils";

describe("biçimlendirme — eksik veri asla 0 olarak gösterilmez", () => {
  it.each([null, undefined])("%s → —", (v) => {
    expect(fmtNum(v)).toBe("—");
    expect(fmtMs(v)).toBe("—");
    expect(fmtPct(v)).toBe("—");
    expect(fmtDuration(v)).toBe("—");
  });
  it("gerçek sıfır gösterilir", () => {
    expect(fmtPct(0)).toBe("%0");
    expect(fmtNum(0)).toBe("0");
  });
  it("birimler", () => {
    expect(fmtMs(4.25)).toBe("4,3 ms");
    expect(fmtMs(250)).toBe("250 ms");
    expect(fmtMs(12_500)).toBe("12,5 sn");
    expect(fmtPct(0.0476, 2)).toBe("%4,76");
    expect(fmtDuration(95_000)).toBe("1 dk 35 sn");
  });
  it("qs boş değerleri atar, dizileri virgülle birleştirir", () => {
    expect(qs({ a: "", b: null, c: undefined, d: [], e: ["OPEN", "MITIGATED"], f: 2 })).toBe("?e=OPEN%2CMITIGATED&f=2");
    expect(qs({})).toBe("");
  });

  it("danismaId: aynı danışma her ekranda aynı kısa ID", () => {
    expect(danismaId("3c3c34c8-da8d-40b3-8764-884f97997514")).toBe("DNS-3C3C34C8");
    expect(danismaId(null)).toBe("—");
  });
});

describe("incelemeId", () => {
  it("kaynağa göre önekli ID üretir; danışma ve içe aktarımda üretmez", () => {
    const id = "3c3c34c8-da8d-40b3-8764-884f97997514";
    expect(incelemeId("manual", id)).toBe("MNL-3C3C34C8");
    expect(incelemeId("scheduled", id)).toBe("PRD-3C3C34C8");
    expect(incelemeId("watch", id)).toBe("SGK-3C3C34C8");
    expect(incelemeId("chat", id)).toBeNull();
    expect(incelemeId("import", id)).toBeNull();
  });
});

describe("llmFailureReason", () => {
  it("bilinen sağlayıcı hatalarını adlandırır, diğerlerinde HTTP status yazar", async () => {
    const { llmFailureReason } = await import("@/layouts/AppLayout");
    const base = { ok: false, at: null };
    expect(llmFailureReason({ ...base, http_status: 400, message: "Your credit balance is too low to access the Anthropic API." })).toBe("API kredi bakiyesi yetersiz");
    expect(llmFailureReason({ ...base, http_status: 401 })).toBe("API key geçersiz ya da yetkisiz");
    expect(llmFailureReason({ ...base, http_status: 429 })).toBe("rate limit");
    expect(llmFailureReason({ ...base, error_code: "connection_or_timeout" })).toBe("bağlantı / timeout");
    expect(llmFailureReason({ ...base, http_status: 500 })).toBe("HTTP 500");
  });
});
