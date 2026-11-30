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
