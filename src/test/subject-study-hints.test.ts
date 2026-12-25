import { describe, expect, it } from "vitest";
import { subjectStudyHints } from "@/lib/subject-study-hints";
import { builderCourses, builderInitialIdentity, builderNeedsTier, builderOffersTier } from "@/lib/profile-builder-resolution";

describe("a subject's own level and tier", () => {
  it("reads the level from a custom subject name and the tier from its grade goal", () => {
    expect(subjectStudyHints("Maths GCSE", { scaleId: "gcse_9_1", tierId: "higher" })).toEqual({ level: "level2_gcse", tier: "higher" });
    expect(subjectStudyHints("Maths GCSE")).toEqual({ level: "level2_gcse" });
    expect(subjectStudyHints("Biology (Foundation) GCSE")).toEqual({ level: "level2_gcse", tier: "foundation" });
    expect(subjectStudyHints("A-level History", { scaleId: "gcse_9_1", tierId: "higher" })).toEqual({ level: "level3_a_level" });
    expect(subjectStudyHints("Mathematics", { scaleId: "gcse_9_1", tierId: "foundation" })).toEqual({ level: "level2_gcse", tier: "foundation" });
  });
  it("says nothing when the subject says nothing", () => {
    expect(subjectStudyHints("Mathematics")).toEqual({});
    expect(subjectStudyHints("Mathematics", { scaleId: "percentage" })).toEqual({});
    expect(subjectStudyHints("IGCSE Maths")).toEqual({});
    expect(subjectStudyHints("Higher Mathematics", { scaleId: "alevel_a_e" })).toEqual({ level: "level3_a_level" });
  });
});

describe("the builder with a custom subject name", () => {
  const start = (subject: string, level: string) =>
    builderInitialIdentity({ subject, board: "edexcel", level, region: "GB", tier: "higher" });
  it("starts at GCSE Higher for a GCSE subject even when the account default is A-level", () => {
    const hints = subjectStudyHints("Maths GCSE", { scaleId: "gcse_9_1", tierId: "higher" });
    const identity = builderInitialIdentity({ subject: "Maths GCSE", board: "edexcel", level: hints.level ?? "level3_a_level", region: "GB", tier: hints.tier });
    expect(identity).toMatchObject({ qualification: "GCSE", tier: "higher", subject: "Maths GCSE" });
    expect(builderNeedsTier(identity)).toBe(true);
  });
  it.each(["Maths GCSE", "GCSE Maths", "Mathematics", "Maths", "Physics (Higher)", "Edexcel Chemistry GCSE"])(
    "asks for Foundation or Higher for %s at GCSE, as it does for the plain subject", (subject) => {
      expect(builderNeedsTier(start(subject, "level2_gcse"))).toBe(true);
      expect(builderNeedsTier(start(subject, "level3_a_level"))).toBe(false);
    });
  it("offers an optional tier for any other GCSE subject, never for A-level or an untiered course", () => {
    expect(builderOffersTier(start("Statistics GCSE", "level2_gcse"))).toBe(true);
    expect(builderNeedsTier(start("Statistics GCSE", "level2_gcse"))).toBe(false);
    expect(builderOffersTier(start("Statistics", "level3_a_level"))).toBe(false);
    expect(builderOffersTier({ ...start("History", "level2_gcse"), tier: "not_tiered" })).toBe(false);
  });
  it("finds the same catalogue courses for a decorated name as for the plain subject", () => {
    const ids = (subject: string, level: string, board = "aqa") =>
      builderCourses(builderInitialIdentity({ subject, board, level, region: "GB" })).map(course => course.id);
    expect(ids("Biology GCSE", "level2_gcse")).toEqual(ids("Biology", "level2_gcse"));
    expect(ids("Physics GCSE", "level2_gcse")).toEqual(ids("Physics", "level2_gcse"));
    expect(ids("A-level Business Studies", "level3_a_level", "edexcel")).toEqual(ids("Business Studies", "level3_a_level", "edexcel"));
    expect(ids("Physics GCSE", "level2_gcse").length).toBeGreaterThan(0);
  });
});
