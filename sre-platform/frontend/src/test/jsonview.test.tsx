import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JsonView } from "@/components/JsonView";

const value = { route: { intent: "analyze", focus_apps: ["checkin-service"] }, status: "running", items: [1, 2] };

describe("JsonView arama", () => {
  it("arama boşken durum metni yok", () => {
    render(<JsonView value={value} title="State" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("bulunan ifadeyi sayar ve yeşil işaretler", () => {
    const { container } = render(<JsonView value={value} title="State" />);
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "Intent" } });
    expect(screen.getByRole("status").textContent).toBe("Bulundu (1)");
    const marks = container.querySelectorAll("mark");
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe("intent");
    expect(marks[0].className).toContain("bg-st-good");
  });

  it("yalnız eşleşen parçayı işaretler, değerin tamamını değil", () => {
    const { container } = render(<JsonView value={value} title="State" />);
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "checkin" } });
    expect(screen.getByRole("status").textContent).toBe("Bulundu (1)");
    expect(container.querySelector("mark")?.textContent).toBe("checkin");
  });

  it("bulunmayan ifadede Bulunmuyor yazar", () => {
    const { container } = render(<JsonView value={value} title="State" />);
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "yok-boyle-bir-sey" } });
    expect(screen.getByRole("status").textContent).toBe("Bulunmuyor");
    expect(container.querySelectorAll("mark")).toHaveLength(0);
  });

  it("dizi sıra numaraları eşleşme sayılmaz", () => {
    render(<JsonView value={{ items: ["a", "b"] }} title="State" />);
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "0" } });
    expect(screen.getByRole("status").textContent).toBe("Bulunmuyor");
  });

  it("ham JSON görünümünde de işaretler", () => {
    const { container } = render(<JsonView value={value} title="State" />);
    fireEvent.click(screen.getByText("Ham JSON"));
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "running" } });
    expect(screen.getByRole("status").textContent).toBe("Bulundu (1)");
    expect(container.querySelector("pre mark")?.textContent).toBe("running");
  });
});

describe("JsonView tümünü aç / daralt", () => {
  it("tek tuşla tüm düğümleri açar, tek tuşla daraltır (kök açık kalır); ham görünümde düğmeler yok", () => {
    const { container } = render(<JsonView value={value} title="State" open={1} />);
    const openCount = () => container.querySelectorAll('[aria-expanded="true"]').length;
    expect(container.textContent).not.toContain("checkin-service");
    fireEvent.click(screen.getByLabelText("State tümünü aç"));
    expect(container.textContent).toContain("checkin-service");
    expect(openCount()).toBe(4); // kök, route, focus_apps, items
    fireEvent.click(screen.getByLabelText("State tümünü daralt"));
    expect(openCount()).toBe(1);
    expect(container.textContent).toContain("status");
    expect(container.textContent).not.toContain("analyze");
    // elle açılan düğüm, sonraki "tümünü daralt" ile yeniden kapanır
    fireEvent.click(screen.getByText("route:").closest("button")!);
    expect(container.textContent).toContain("analyze");
    fireEvent.click(screen.getByLabelText("State tümünü daralt"));
    expect(container.textContent).not.toContain("analyze");
    fireEvent.click(screen.getByText("Ham JSON"));
    expect(screen.queryByLabelText("State tümünü aç")).toBeNull();
  });

  it("aranan ifade daraltılmış ya da elle kapatılmış alanın içindeyse o alan kendiliğinden açılır", () => {
    const { container } = render(<JsonView value={value} title="State" open={1} />);
    fireEvent.click(screen.getByLabelText("State tümünü daralt"));
    expect(container.textContent).not.toContain("checkin-service");
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "checkin" } });
    expect(container.querySelector("mark")?.textContent).toBe("checkin");
    expect(container.textContent).not.toContain("1,"); // eşleşmeyen dal (items) kapalı kalır
    expect(container.querySelectorAll('[aria-expanded="true"]')).toHaveLength(3); // kök, route, focus_apps
    // elle kapatılan dal, arama değişince yeniden açılır
    fireEvent.click(screen.getByText("route:").closest("button")!);
    expect(container.querySelector("mark")).toBeNull();
    fireEvent.change(screen.getByLabelText("State içinde ara"), { target: { value: "checkin-s" } });
    expect(container.querySelector("mark")?.textContent).toBe("checkin-s");
  });
});
