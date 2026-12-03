import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/Markdown";

const INV = "inv:51b4534b-98b8-4ef5-8b77-2fa86b328478";
const bold = (c: HTMLElement) => [...c.querySelectorAll("strong")].map((e) => e.textContent);

describe("Markdown kayıt kimlikleri", () => {
  it("evidence, investigation, incident ve runbook kimliklerini kalın yazar", () => {
    const { container } = render(
      <Markdown boldIds>
        {`Lock zinciri görüldü (ev-ea3a35004a). Benzer kayıt: ${INV} ve inc:0c313f14-5711-4f3d-a44d-79eae715df20; runbook rb:ccb37285, bilinen sorun ki:fa53ff1d, rapor rca:9e5cbc6a.`}
      </Markdown>,
    );
    expect(bold(container)).toEqual([
      "ev-ea3a35004a",
      INV,
      "inc:0c313f14-5711-4f3d-a44d-79eae715df20",
      "rb:ccb37285",
      "ki:fa53ff1d",
      "rca:9e5cbc6a",
    ]);
    expect(container.querySelectorAll("strong.rec-id")).toHaveLength(6);
    expect(container.textContent).toContain("Lock zinciri görüldü (ev-ea3a35004a). Benzer kayıt:");
  });

  it("kod, bağlantı ve zaten kalın metne dokunmaz; kimlik olmayan metni değiştirmez", () => {
    const { container } = render(
      <Markdown boldIds>{"`SELECT ev-ea3a35004a` ve [inv:51b4534b](https://example.com) ile **rb:ccb37285 adımı**; ev-ofis, inv: boş, service:checkin."}</Markdown>,
    );
    expect(bold(container)).toEqual(["rb:ccb37285 adımı"]);
    expect(container.querySelector("code")?.textContent).toBe("SELECT ev-ea3a35004a");
    expect(container.querySelector("a")?.textContent).toBe("inv:51b4534b");
  });

  it("yalnız kimlikten oluşan satır içi kod da kalın olur", () => {
    const { container } = render(<Markdown boldIds>{"Runbook `rb:097a7820-5fc0-4479-bb58-596823139a44` uygun; `pg_stat_activity` değil."}</Markdown>);
    expect(bold(container)).toEqual(["rb:097a7820-5fc0-4479-bb58-596823139a44"]);
    expect(container.querySelector("strong.rec-id > code")).not.toBeNull();
  });

  it("boldIds verilmezse kimlikler olduğu gibi kalır", () => {
    const { container } = render(<Markdown>{`Kayıt ${INV} (ev-ea3a35004a).`}</Markdown>);
    expect(bold(container)).toEqual([]);
  });
});

describe("Markdown uygulama adları (RCA)", () => {
  it("uygulama adlarını kalın yazar; kod ve zaten kalın metne dokunmaz", async () => {
    const { BoldApps } = await import("@/components/Markdown");
    const md = render(<Markdown boldApps={["db-vm"]}>{"Etki checkin-service ve db-vm üzerinde; `reservation-service` kodda, **baggage-service zinciri** kalın. microservice ve self-service-x değil."}</Markdown>);
    expect(bold(md.container)).toEqual(["checkin-service", "db-vm", "baggage-service zinciri"]);
    expect(md.container.querySelectorAll("strong.app-name")).toHaveLength(2);
    const plain = render(<p><BoldApps text="flightops-service 72 wait ile reservation-service'i bekledi." names={[]} /></p>);
    expect(bold(plain.container)).toEqual(["flightops-service", "reservation-service"]);
    expect(plain.container.textContent).toBe("flightops-service 72 wait ile reservation-service'i bekledi.");
  });
});

describe("JsonView zaman damgaları", () => {
  it("ağaçta Gün-Ay-Yıl Saat:Dakika (TSİ) yazar; zaman olmayan metne dokunmaz", async () => {
    const { JsonView } = await import("@/components/JsonView");
    const { container } = render(<JsonView value={{ start: "2026-12-03T12:10:00Z", end: "2026-12-03T21:30:00.123456+00:00", note: "2026-12-03 tarihli", n: 5 }} />);
    expect(container.textContent).toContain('start: "03-12-2026 15:10"');
    expect(container.textContent).toContain('end: "04-12-2026 00:30"');
    expect(container.textContent).toContain('note: "2026-12-03 tarihli"');
    expect(container.querySelector('[title="2026-12-03T12:10:00Z"]')).not.toBeNull();
  });
});

describe("JsonView alan açıklamaları", () => {
  it("fare alan adında 1 sn durunca açıklama çıkar; erken ayrılınca ya da açıklama yoksa çıkmaz", async () => {
    const { act, fireEvent, screen } = await import("@testing-library/react");
    const { vi } = await import("vitest");
    const { JsonView } = await import("@/components/JsonView");
    const { describeStateKey } = await import("@/features/agenttrace/stateGlossary");
    expect(describeStateKey("route.intent")).toMatch(/analyze/);
    expect(describeStateKey("results.http.dql")).toMatch(/DQL/);
    expect(describeStateKey("windows[0].name")).toMatch(/baseline/);
    expect(describeStateKey("bilinmeyen_alan")).toBeUndefined();
    vi.useFakeTimers();
    try {
      render(<JsonView value={{ baseline_start: "2026-12-01T02:00:00Z", bilinmeyen_alan: 1 }} describe={describeStateKey} />);
      const key = screen.getByText(/^baseline_start:/);
      fireEvent.mouseEnter(key);
      act(() => void vi.advanceTimersByTime(900));
      expect(screen.queryByRole("tooltip")).toBeNull();
      act(() => void vi.advanceTimersByTime(200));
      expect(screen.getByRole("tooltip").textContent).toMatch(/Karşılaştırma döneminin \(baseline\) başlangıcı/);
      fireEvent.mouseLeave(key);
      expect(screen.queryByRole("tooltip")).toBeNull();
      fireEvent.mouseEnter(key);
      act(() => void vi.advanceTimersByTime(500));
      fireEvent.mouseLeave(key);
      act(() => void vi.advanceTimersByTime(2000));
      expect(screen.queryByRole("tooltip")).toBeNull();
      fireEvent.mouseEnter(screen.getByText(/^bilinmeyen_alan:/));
      act(() => void vi.advanceTimersByTime(2000));
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("JsonView değer notu", () => {
  it("started_monotonic değerinin yanında ne olduğu yazar; diğer sayılarda not yok", async () => {
    const { JsonView } = await import("@/components/JsonView");
    const { stateValueHint } = await import("@/features/agenttrace/stateGlossary");
    const { container } = render(<JsonView value={{ started_monotonic: 818739.968147277, iterations: 1 }} valueHint={stateValueHint} />);
    expect(container.textContent).toContain("started_monotonic: 818739.968147277(süre sayacı (saniye) · tarih ya da saat değildir");
    expect(container.textContent).toMatch(/iterations: 1(?!\()/);
  });
});
