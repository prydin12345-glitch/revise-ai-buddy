import { describe, expect, it } from "vitest";
import { applyMarkCap, savedLayoutActive } from "../../supabase/functions/_shared/mark-cap-gate";

// Business Paper 2 shape: two questions each ending in a 20-mark part.
const plan = { parts: ["1(a)","1(b)","1(c)","1(d)","1(e)","2(a)","2(b)","2(c)","2(d)","2(e)"] };
const rows = [
  { question_number: "1(a)", marks: 4 }, { question_number: "1(b)", marks: 9 },
  { question_number: "1(c)", marks: 10 }, { question_number: "1(d)", marks: 12 },
  { question_number: "1(e)", marks: 20 }, { question_number: "2(a)", marks: 4 },
  { question_number: "2(b)", marks: 6 }, { question_number: "2(c)", marks: 10 },
  { question_number: "2(d)", marks: 12 }, { question_number: "2(e)", marks: 20 },
];

describe("mark-cap gate with saved layouts", () => {
  it("treats any saved profile plan as authoritative, whatever the subject", () => {
    expect(savedLayoutActive({ plan })).toBe(true);
    expect(savedLayoutActive({ paperBlueprint: { sections: [{}] } })).toBe(true);
    expect(savedLayoutActive({ plan: null, paperBlueprint: null })).toBe(false);
    expect(savedLayoutActive({ plan: { parts: [] } })).toBe(false);
  });

  it("would drop 2(d) and 2(e) if it ran, so it must be skipped for saved plans", () => {
    const kept = applyMarkCap(rows).rows.map(r => r.question_number);
    expect(kept).not.toContain("2(e)");
    expect(kept).not.toContain("2(d)");
  });
});
