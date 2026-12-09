import { describe, it, expect } from "vitest";
import { hasAssessedTask } from "../../supabase/functions/_shared/question-contract-validator";
import { chartIssues, coerceChart } from "../../supabase/functions/_shared/question-resources";

describe("Business command words count as tasks", () => {
  it("accepts Assess / To what extent / Evaluate stems", () => {
    expect(hasAssessedTask("Assess the likely impact on Calder Craft Ceramics Ltd of switching to cellular manufacturing.")).toBe(true);
    expect(hasAssessedTask("To what extent is the buffer stock policy effective?")).toBe(true);
    expect(hasAssessedTask("Calder Craft Ceramics Ltd makes pottery in batches.")).toBe(false);
  });
});

describe("stock-control step charts", () => {
  it("keeps a delivery step instead of rejecting the chart", () => {
    const chart = { type: "line_chart", datasets: [{ label: "Stock", data: [
      { x: 0, y: 500 }, { x: 4, y: 100 }, { x: 4, y: 500 }, { x: 8, y: 100 } ] }] };
    const fixed = coerceChart(chart).chart as any;
    expect(fixed.datasets[0].data).toHaveLength(4);
    expect(chartIssues(chart)).toEqual([]);
  });
  it("still rejects non-consecutive conflicting readings", () => {
    const chart = { type: "line_chart", datasets: [{ label: "Stock", data: [
      { x: 0, y: 5 }, { x: 4, y: 1 }, { x: 8, y: 2 }, { x: 4, y: 9 } ] }] };
    expect(chartIssues(chart)).not.toEqual([]);
  });
});
