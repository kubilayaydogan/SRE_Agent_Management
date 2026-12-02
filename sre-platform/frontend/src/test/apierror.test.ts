import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, validationSummary } from "@/services/api";

describe("API hata mesajı", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("doğrulama ayrıntılarını alan adıyla tek satıra indirir", () => {
    expect(validationSummary(undefined)).toBe("");
    expect(validationSummary([{ field: "prompt", node_id: "n1" }])).toBe("");
    expect(
      validationSummary([
        { loc: ["body", "name"], msg: "String should match pattern" },
        { loc: ["body", "values", "timeout_s"], msg: "Input should be greater than 0" },
      ]),
    ).toBe("name: String should match pattern; timeout_s: Input should be greater than 0");
    const many = Array.from({ length: 6 }, (_, i) => ({ loc: ["body", `f${i}`], msg: "x" }));
    expect(validationSummary(many)).toBe("f0: x; f1: x; f2: x; f3: x (+2)");
  });

  it("422 yanıtında hangi alanın reddedildiği mesajda görünür, kısa mesaj base alanında kalır", async () => {
    const body = {
      error: "validation_error",
      message: "istek doğrulanamadı",
      correlation_id: "c-1",
      details: [{ loc: ["body", "name"], msg: "String should match pattern '^[a-z0-9]'", type: "string_pattern_mismatch" }],
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 422, headers: { "content-type": "application/json" } })));
    const err = (await api.post("/settings/connectors", { name: "" }).catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("istek doğrulanamadı — name: String should match pattern '^[a-z0-9]'");
    expect(err.base).toBe("istek doğrulanamadı");
    expect(err.correlationId).toBe("c-1");
  });

  it("ayrıntısız hatada mesaj değişmez", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "conflict", message: "zaten var" }), { status: 409, headers: { "content-type": "application/json" } })));
    const err = (await api.post("/x").catch((e) => e)) as ApiError;
    expect(err.message).toBe("zaten var");
    expect(err.base).toBe("zaten var");
  });
});
