import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/features/chat/Composer";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })));
  const onSend = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Composer onSend={onSend} onCancel={() => {}} busy={false} app="" onApp={() => {}} />
    </QueryClientProvider>,
  );
  return onSend;
}

describe("Composer baseline", () => {
  it("varsayılanda baseline gönderilmez", async () => {
    const onSend = setup();
    await userEvent.type(screen.getByLabelText("soru"), "Checkin neden yavaşladı?");
    await userEvent.click(screen.getByRole("button", { name: "gönder" }));
    expect(onSend).toHaveBeenCalledWith("Checkin neden yavaşladı?", null, null);
  });

  it("elle baseline: geçersiz aralıkta gönderilmez, geçerli aralık UTC olarak gönderilir", async () => {
    const onSend = setup();
    await userEvent.selectOptions(screen.getByLabelText("baseline"), "custom");
    await userEvent.type(screen.getByLabelText("soru"), "Son 15 dakikada ne oldu?");
    expect(screen.getByText("geçerli bir baseline aralığı seçin")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "gönder" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("baseline başlangıç"), { target: { value: "2026-12-03T09:00" } });
    fireEvent.change(screen.getByLabelText("baseline bitiş"), { target: { value: "2026-12-03T09:30" } });
    await userEvent.click(screen.getByRole("button", { name: "gönder" }));
    expect(onSend).toHaveBeenCalledWith("Son 15 dakikada ne oldu?", null, {
      start: new Date("2026-12-03T09:00").toISOString(),
      end: new Date("2026-12-03T09:30").toISOString(),
    });
  });
});
