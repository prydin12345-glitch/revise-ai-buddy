// @vitest-environment node
import { expect, it } from "vitest";
import { buildFullMockPlan } from "../functions/_shared/biology-paper-contract";
import { buildOcrAlevelPaper1Plan } from "../functions/_shared/ocr-alevel-biology-contract";
import { planPaperDesign, paperDesignInstructions, intendedDifficulty } from "../functions/_shared/paper-design";
import { compileTemplate } from "../functions/_shared/profile-template";
import { templateFixture } from "./profile-builder-fixtures";

it.each(["higher", "foundation"] as const)("preserves the %s GCSE science contract without ranking AO or tariff", tier => {
  const plan = buildFullMockPlan(tier);
  const frozen = structuredClone(plan);
  const design = planPaperDesign({ plan });
  expect(plan).toEqual(frozen);
  expect(plan).toMatchObject({ tier, totalMarks: 100, durationMinutes: 105 });
  expect(new Set(plan.parts.map(p => p.responseType)).size).toBe(3);
  expect(design.targets[5].difficulty).toBe("easy");
  expect(plan.parts[5].demand).toBe("AO3");
  expect(design.targets[24].difficulty).toBe("hard");
  expect(plan.parts[24]).toMatchObject({ demand: "AO1", marks: 1 });
  expect(intendedDifficulty(design, "Q1.1")).toBe("easy");
  expect(intendedDifficulty(design, "missing")).toBeNull();
  expect(paperDesignInstructions(design)).toContain("Never reach into a higher tier");
});

it("starts fresh within the actual MCQ and structured sections of a mixed A-level science paper", () => {
  const plan = buildOcrAlevelPaper1Plan("full_mock", "not_tiered")!;
  const design = planPaperDesign({ plan, saved: "ascending" });
  expect(design.mode).toBe("section_ascending");
  const boundary = plan.parts.findIndex(p => p.section === "B");
  expect(boundary).toBeGreaterThan(1);
  expect(design.targets[boundary - 1].difficulty).toBe("hard");
  expect(design.targets[boundary].difficulty).toBe("easy");
  expect(design.targets.at(-1)?.difficulty).toBe("hard");
  expect(planPaperDesign({ plan, preference: "ascending" }).targets[boundary].difficulty).not.toBe("easy");
});

it("distinguishes a requirement from a sample observation and keeps qualification weights contextual", () => {
  const template = templateFixture();
  const plan = compileTemplate(template);
  const options = { plan, template, saved: "mixed", signals: {
    progression: { mode: "mixed" as const, basis: "observed" as const },
    objectives: [{ id: "AO1", scope: "qualification" as const, weight: 40 }],
  } };
  expect(planPaperDesign(options).basis).toBe("sample_observation");
  expect(planPaperDesign({ ...options, preference: "descending" })).toMatchObject({ mode: "descending", basis: "preference" });
  const design = planPaperDesign({ ...options, preference: "ascending", signals: {
    ...options.signals, progression: { mode: "flat", basis: "required" },
  } });
  expect(design).toMatchObject({ mode: "flat", basis: "source_required" });
  expect(paperDesignInstructions(design)).toContain("Only paper-scoped weights");
  expect(plan.parts.map(p => p.demand)).toEqual(["AO1", "AO2"]);
});

it("leaves flat MCQs comparable while allowing specific focuses and linked repeated skills", () => {
  const template = templateFixture();
  const part = template.sections[0].groups[0].parts[0];
  template.sections[0].groups[0].parts = Array.from({ length: 6 }, (_, i) => ({
    ...part, id: "p" + i, response: "mcq_single", marks: 1,
    ...(i < 2 && { skillFocus: "recognise a cell structure" }),
  }));
  const plan = compileTemplate(template);
  const design = planPaperDesign({ plan, template, saved: "ascending" });
  expect(design.mode).toBe("flat");
  expect(new Set(design.targets.map(t => t.difficulty))).toEqual(new Set(["medium"]));
  expect(design.targets[0].focus).toBe("recognise a cell structure");
  expect(design.targets[1].focus).toBe(design.targets[0].focus);
  expect(design.targets[2].focus).not.toBe(design.targets[3].focus);
});

it("respects section boundaries for legacy blueprints, original structures and count-based mixed layouts", () => {
  const questions = Array.from({ length: 4 }, () => ({ marks: 5, style: "" }));
  const blueprint = { sections: [{ title: "First", questions }, { title: "Second", questions }] };
  const sections = blueprint.sections.map(() => ({ markPattern: [5,5,5,5], optionGate: false }));
  const original = Array.from({ length: 8 }, (_, i) => ({ canonical: String(i + 1), parent: String(i + 1) }));
  for (const input of [{ blueprint }, { sections, original }, { count: 8, mcqCount: 4, mcqPosition: "end" as const }]) {
    const design = planPaperDesign(input);
    expect(design.mode).toBe("section_ascending");
    expect(design.targets.map(t => t.difficulty)).toEqual(["easy","medium","medium","hard","easy","medium","medium","hard"]);
  }
  const design = planPaperDesign({ preference: "ascending", blueprint: {
    sections: [{ title: "Alternative essays", questions, answerCount: 2 }],
  } });
  expect(new Set(design.targets.map(t => t.difficulty)).size).toBe(1);
});

it("uses scoped objective descriptions as hints and lets binding assessment tasks take precedence", () => {
  const template = templateFixture();
  const plan = compileTemplate(template);
  const signals = { objectives: [
    { id: "AO1", scope: "qualification" as const, skills: ["apply" as const] },
    { id: "AO1", scope: "paper" as const, skills: ["evaluate" as const] },
  ] };
  expect(planPaperDesign({ plan, signals }).targets[0].focus).toContain("evaluate");
  plan.parts[0].skillFocus = "assess utility";
  plan.parts[0].assessmentRule = { taskFamily: "interpretation_evaluation" };
  expect(planPaperDesign({ plan, signals }).targets[0].focus).toContain("arguments");
});

it("discards oversized optional hints without relaxing structural validation", () => {
  const template = templateFixture();
  const part = template.sections[0].groups[0].parts[0];
  part.skillFocus = "x".repeat(101);
  expect(compileTemplate(template).parts[0].skillFocus).toBeUndefined();
  part.marks += 1;
  expect(() => compileTemplate(template)).toThrow();
});
