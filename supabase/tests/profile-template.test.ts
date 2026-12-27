// @vitest-environment node
import { it, expect } from "vitest";
import {
  compileTemplate,
  validateTemplate,
  canonical,
  templateAchievableMarks,
  templateInstructions,
  type ProfileTemplate,
} from "../functions/_shared/profile-template";
import { achievablePlanMarks, printedPlanMarks } from "../functions/_shared/paper-contract-types";
import { evidenceFingerprint } from "../functions/_shared/profile-evidence";
import { validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { validateGenericPlan } from "../functions/_shared/profile-template-plan-validator";
import {
  snapshotTemplate,
  templateSnapshotPlan,
} from "../functions/_shared/profile-template-context";
import {
  prepareProfileSave,
  type BuilderProposal,
} from "../functions/_shared/profile-builder-service";
import {
  resolveProfileContext,
  toStoredGenerationContext,
} from "../functions/_shared/profile-context";
import { paperPlanForAttempt } from "../functions/_shared/course-selection";
import {
  biologyPracticeInstructions,
  assertBiologyPractice,
  biologyPracticeCacheVersion,
} from "../functions/_shared/biology-practice";
import {
  biologyMarkingInstructions,
  biologyQuestionResourceContext,
} from "../functions/_shared/biology-marking";
import { templateFixture, genericRows, ownerEvidence } from "./profile-builder-fixtures";
const proposal = (): BuilderProposal => ({
  proposalVersion: 1,
  promptVersion: 1,
  origin: "model_knowledge_ai",
  presetId: null,
  evidence: null,
  evidenceVersion: null,
  profileSettings: null,
  template: templateFixture(),
});
it("compiles a reusable blueprint into the real planned-question contract", () => {
  const plan = compileTemplate(templateFixture());
  expect(plan.totalMarks).toBe(6);
  expect(plan.parts.map((p) => p.questionNumber)).toEqual(["1(a)", "1(b)"]);
  expect(plan.parts[1].resource).toBe("data_table");
  expect(validateQuestionCandidates(genericRows(), { plan }).ok).toBe(true);
});
it("keeps multipart alternatives together while enforcing equal marks and a possible answer count", () => {
  const t = templateFixture();
  t.sections[0].groups.push({
    id: "alternative",
    parts: [
      { ...t.sections[0].groups[0].parts[0], id: "alternativepart", marks: 6 },
    ],
  });
  t.sections[0].answerCount = 1;
  expect(validateTemplate(t).printedMarks).toBe(12);
  expect(validateTemplate(t).effectiveMarks).toBe(6);
  const plan = compileTemplate(t);
  expect(plan.parts.map(p => [p.parentId, p.questionNumber])).toEqual([["1", "1(a)"], ["1", "1(b)"], ["2", "2"]]);
  expect(plan.choiceSections).toEqual([{ id: "section", title: "Core concepts", answerCount: 1, parentIds: ["1", "2"] }]);
  t.sections[0].groups[1].parts[0].marks = 5;
  expect(templateAchievableMarks(t)).toBeNull();
  expect(() => validateTemplate(t)).toThrow(/equal/);
  t.sections[0].answerCount = 3;
  expect(() => compileTemplate(t)).toThrow(/exceeds available alternatives/);
});

const historyTemplate = (): ProfileTemplate => ({
  ...templateFixture(),
  identity: {
    country: "UK", educationSystem: "England", stage: "Secondary", qualification: "A-level", subject: "History",
    organisation: "AQA", course: "7042", component: "1E", specificationVersion: "1.6", tier: "not_tiered",
  },
  mode: "full_mock", marks: 80, durationMinutes: 150, topics: ["Russian government"],
  sections: [{ id: "a", title: "Section A — interpretations", groups: [{ id: "a1", parts: [
    { id: "a1p", topic: "Russian government", marks: 30, response: "long_form", demand: "AO3", resource: "passage", passageCount: 3 },
  ] }] }, { id: "b", title: "Section B — essays", answerCount: 2, groups: [1, 2, 3].map(n => ({ id: `b${n}`, parts: [
    { id: `b${n}p`, topic: "Russian government", marks: 25, response: "long_form", demand: "AO1", resource: "none" },
  ] })) }],
  designDecisions: [],
});

it("checks the 105 printed marks separately from the 80 achievable marks and preserves every History alternative", () => {
  const template = historyTemplate(), plan = compileTemplate(template);
  const tasks = [
    "Assess how convincing the provided interpretations in Booklet Extract A, Booklet Extract B and Booklet Extract C are about imperial administration.",
    "Evaluate the significance of naval reform under Peter I.",
    "Assess the effectiveness of the Emancipation proposals under Catherine II.",
    "Discuss the influence of provincial officials on the collection of taxation.",
  ];
  const rows = plan.parts.map((part, i) => ({
    question_number: part.questionNumber, root_question_number: part.parentId, parent_question_number: part.parentId,
    marks: part.marks, question_type: "long_form", question_text: tasks[i], topic_tag: part.topic,
    correct_answer: "Credit relevant knowledge, a reasoned judgement and specific supporting evidence.",
  }));
  expect(templateAchievableMarks(template)).toBe(80);
  expect(achievablePlanMarks(plan)).toBe(80);
  expect(printedPlanMarks(plan)).toBe(105);
  expect(plan.choiceSections).toEqual([{ id: "b", title: "Section B — essays", answerCount: 2, parentIds: ["2", "3", "4"] }]);
  expect(plan.parts[0]).toMatchObject({ resource: "passage", passageCount: 3 });
  expect(templateInstructions(plan)).toContain("The whole printed question pool contains 105 marks.");
  const sharedResources = [
    "Local government remained in the hands of provincial elites.",
    "Central officials introduced new rules for provincial administration.",
    "The impact of taxation varied between provinces.",
  ].map((text, i) => ({
    type: "text_extract", displayLabel: "Booklet Extract " + "ABC"[i], paragraphs: [text],
    stimulusVersion: 1, stimulusPartIds: [plan.parts[0].partId],
  }));
  const options = { plan, sharedResources, expectedTotalMarks: 80, expectedPartCount: 4, checkRepetition: false };
  expect(validateQuestionCandidates(rows, { ...options, sharedResources: sharedResources.slice(0, 2) }).defects)
    .toContainEqual(expect.objectContaining({ code: "missing_required_resource", partId: "1" }));
  expect(validateQuestionCandidates(rows, options).defects).toEqual([]);
  expect(validateQuestionCandidates(rows.slice(0, 3), options).ok).toBe(false);
  const wrongGroup = rows.map((row, i) => i === 1 ? { ...row, root_question_number: "1" } : row);
  expect(validateQuestionCandidates(wrongGroup, options).defects).toEqual(expect.arrayContaining([
    expect.objectContaining({ detail: "Question group differs from the saved choice plan." }),
  ]));
  const repeatedParent = { ...plan, choiceSections: [{ ...plan.choiceSections![0], parentIds: ["2", "2", "4"] }] };
  expect(() => achievablePlanMarks(repeatedParent)).toThrow(/more than one choice section/);
  expect(() => achievablePlanMarks({ ...plan, choiceSections: [] })).toThrow(/planned choice sections/);
});

it("flags missing topic groups for new mocks while preserving previous choice and extract snapshots", async () => {
  const template = historyTemplate();
  const evidence = await ownerEvidence();
  evidence.identity = template.identity;
  const choice = "Section B — two from three essays (2 × 25 marks).";
  const compulsory = "Section A — one compulsory question (30 marks).";
  const passages = "Three written extracts will be provided.";
  const brief = evidence.documents[0];
  brief.version = template.identity.specificationVersion;
  brief.locations[0].text = ["Untiered. 80 marks in 150 minutes. Russian government. No calculator allowed.",
    compulsory, passages, choice].join("\n");
  evidence.facts = { ...evidence.facts, marks: 80, durationMinutes: 150, topics: template.topics,
    selection: "optional", formats: ["long_form"] };
  evidence.claims = [["marks", "80 marks"], ["durationMinutes", "150 minutes"], ["tier", "untiered"],
    ["topics", "Russian government"], ["calculator", "No calculator allowed"], ["formats", "essays"],
    ["selection", choice], ["assessment_layout", compulsory], ["assessment_layout", passages]].map(([field, quote]) => ({
      field, quote, documentId: brief.id, locationId: "brief", rule: "mandatory",
    }));
  const p = { ...proposal(), template, evidence, evidenceVersion: await evidenceFingerprint(evidence),
    origin: "source_backed_ai" as const };
  const save = prepareProfileSave(p, template);
  const profile = { ...save.settings, profile_template: save.context };
  expect(() => snapshotTemplate(profile)).toThrow(/Review this profile.*Part one and Part two/);
  // Practice preserves the same snapshot format as a previous attempt.
  const snapshot = snapshotTemplate(profile, { practice: true })!;
  expect(JSON.stringify(snapshot)).not.toContain(choice);
  expect(JSON.stringify(snapshot)).not.toContain(passages);
  expect(JSON.stringify(snapshot)).not.toContain(brief.title);
  expect(templateSnapshotPlan(JSON.parse(JSON.stringify(snapshot)))?.totalMarks).toBe(80);
  const changedRules = structuredClone(snapshot);
  changedRules.context.evidence!.choiceSections![0].answerCount = 1;
  expect(() => templateSnapshotPlan(changedRules)).toThrow(/Frozen evidence binding/);
  const renamed = structuredClone(snapshot);
  renamed.context.template.sections[1].title = "Section C — essays";
  renamed.plan = compileTemplate(renamed.context.template);
  expect(() => templateSnapshotPlan(renamed)).toThrow(/choice counts/);
});
it.each(["marks", "topic", "id", "resource"] as const)(
  "blocks invalid edited %s",
  (field) => {
    const t = templateFixture(),
      p = t.sections[0].groups[0].parts[0];
    if (field === "marks") p.marks = 0;
    if (field === "topic") p.topic = "Unstudied genetics";
    if (field === "id") p.id = "enzymes";
    if (field === "resource") p.resource = "diagram";
    expect(() => compileTemplate(t)).toThrow();
  },
);
it("respects the existing database fifty-part bound", () => {
  const t = templateFixture();
  t.marks = 51;
  t.sections[0].groups = Array.from({ length: 6 }, (_, g) => ({
    id: "g" + g,
    parts: Array.from({ length: g === 5 ? 1 : 10 }, (_, i) => ({
      id: `p${g}-${i}`,
      topic: t.topics[0],
      marks: 1,
      response: "short_answer" as const,
      demand: "AO1" as const,
      resource: "none" as const,
    })),
  }));
  expect(() => compileTemplate(t)).toThrow(/50/);
});
it("blocks missing, repeated and invented planned parts without renumbering", () => {
  const rows = genericRows(),
    plan = compileTemplate(templateFixture());
  expect(
    validateGenericPlan(rows.slice(0, 1), plan).some((d) =>
      d.detail.includes("Missing planned"),
    ),
  ).toBe(true);
  expect(
    validateGenericPlan([rows[0], rows[0], rows[1]], plan).some((d) =>
      d.detail.includes("duplicate"),
    ),
  ).toBe(true);
  expect(
    validateGenericPlan([{ ...rows[0], question_number: "99" }, rows[1]], plan)
      .length,
  ).toBeGreaterThan(0);
});
it("reuses a frozen snapshot despite later profile changes; stale settings must be reviewed", () => {
  const save = prepareProfileSave(proposal(), templateFixture()),
    profile = {
      ...save.settings,
      id: "p",
      subject_name: "Biology",
      profile_template: save.context,
    },
    snapshot = snapshotTemplate(profile)!;
  expect(() => snapshotTemplate({ ...profile, time_limit_minutes: 31 })).toThrow(/Settings changed/);
  expect(templateSnapshotPlan(snapshot)?.durationMinutes).toBe(30);
  snapshot.plan!.durationMinutes = 40;
  expect(() => templateSnapshotPlan(snapshot)).toThrow(/differs/);
});
it("owns context resolution and integrates practice, marking and cache scope", async () => {
  const save = prepareProfileSave(proposal(), templateFixture()),
    profile = {
      ...save.settings,
      id: "p",
      subject_name: "Biology",
      profile_template: save.context,
    },
    db = {
      from: () => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({ data: profile, error: null }),
      }),
    };
  const context = toStoredGenerationContext(
    await resolveProfileContext(db, {
      userId: "owner",
      subjectName: "Biology",
      profileId: "p",
    }),
  );
  expect(paperPlanForAttempt(context)?.totalMarks).toBe(6);
  expect(biologyPracticeInstructions(context)).toContain(
    "preserve the requested count",
  );
  assertBiologyPractice(
    genericRows().map((r) => ({ ...r, subtopic: r.topic_tag })),
    context,
  );
  expect(() =>
    assertBiologyPractice(
      genericRows().map((r) => ({ ...r, subtopic: "Unstudied" })),
      context,
    ),
  ).toThrow(/scope/);
  expect(biologyMarkingInstructions(context)).toContain(
    "Failed marking remains ungraded",
  );
  expect(biologyQuestionResourceContext(context, genericRows()[1])).toContain(
    "Activity",
  );
  expect(biologyPracticeCacheVersion(context)).not.toEqual(
    biologyPracticeCacheVersion({
      ...context,
      profile_template: { ...(context.profile_template as any), version: 2 },
    }),
  );
});
it("refuses an absent owned profile before any AI work", async () => {
  const db = {
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: null, error: null }),
    }),
  };
  await expect(
    resolveProfileContext(db, {
      userId: "foreign",
      subjectName: "Biology",
      profileId: "p",
    }),
  ).rejects.toThrow(/not found/);
});

it('keeps private syllabus spans and titles out of shareable attempt snapshots while freezing evidence versions',async()=>{
  const {ownerEvidence}=await import('./profile-builder-fixtures');
  const {evidenceFingerprint}=await import('../functions/_shared/profile-evidence');
  const evidence=await ownerEvidence(),p={...proposal(),origin:'source_backed_ai' as const,evidence,evidenceVersion:await evidenceFingerprint(evidence)};
  const saved=prepareProfileSave(p,p.template),snapshot=snapshotTemplate({...saved.settings,profile_template:saved.context})!;
  expect(JSON.stringify(saved.context)).toContain('Private module brief');
  expect(JSON.stringify(snapshot)).not.toContain('Private module brief');
  expect(JSON.stringify(snapshot)).not.toContain('award founder approval');
  expect(templateSnapshotPlan(snapshot)?.totalMarks).toBe(6);
  (snapshot.context.evidence as any).facts.marks=7;
  expect(()=>templateSnapshotPlan(snapshot)).toThrow(/binding changed/);
});
