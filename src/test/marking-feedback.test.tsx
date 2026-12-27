import { sumMarks } from "@/lib/mark-total";
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MarkingFeedback } from "@/components/MarkingFeedback";

afterEach(cleanup);

it.each([
  ["Mark Breakdown", "Method", "Accuracy"],
  ["Répartition des points", "Méthode", "Exactitude"],
  ["Desglose de puntos", "Método", "Precisión"],
])("omits unreliable category maxima from the old %s suffix only", (label, method, accuracy) => {
  const text = "3/4.\n\n📊 " + label + ":\n• " + method + ": 3/4\n• " + accuracy + ": 0/0";
  const { container } = render(<MarkingFeedback text={text} />);
  expect(container.textContent).toBe(text.replace(method + ": 3/4", method + ": 3").replace("0/0", "0"));
});

it("keeps verified marks including zero accuracy and independent awards", () => {
  const text = "Good reasoning.\n\nMark Breakdown:\n• Method: 3/3\n• Accuracy: 0/1\n• Independent: 1/1";
  const { container } = render(<MarkingFeedback text={text} />);
  expect(container.textContent).toBe(text);
});

it("does not turn quoted text into warnings or show internal marking metadata", () => {
  render(<MarkingFeedback text={"Quoted ⚠ [Examly] sample\n\nBody.<!--MARKING_DATA:secret-->"} />);
  expect(screen.queryByRole("note")).toBeNull();
  expect(screen.getByText(/Quoted/)).toHaveTextContent("Body.");
  expect(screen.queryByText(/secret/)).toBeNull();
});

it("adds permitted fractions without floating point noise and keeps finer legacy scores intact", () => {
  expect(sumMarks([0.1, 0.2, 1.25])).toBe(1.55);
  expect(sumMarks([0.1, 0.2])).toBe(0.3);
  expect(sumMarks([1.125])).toBe(1.125);
});
