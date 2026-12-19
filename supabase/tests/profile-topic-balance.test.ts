// @vitest-environment node
import { expect, it } from "vitest";
import { balanceEssayTopics } from "../functions/_shared/profile-topic-balance";
import { compileTemplate, type ProfileTemplate } from "../functions/_shared/profile-template";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { resolveProfileContext } from "../functions/_shared/profile-context";
import { evidenceFingerprint } from "../functions/_shared/profile-evidence";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { validateGenericPlan } from "../functions/_shared/profile-template-plan-validator";
import { achievablePlanMarks, printedPlanMarks, type PaperPlan } from "../functions/_shared/paper-contract-types";
import { ownerEvidence, spain, templateFixture } from "./profile-builder-fixtures";

const topics = [
  "Part one: the Crusader states and Outremer, c1071–1149",
  "The origins of conflict and the First Crusade, c1071–c1099",
  "The foundation of new states and the Second Crusade, c1099–1149",
  "Part two: the revival of Islam and the later Crusades, 1149–1204",
  "The Muslim Counter-Crusade and Crusader states, 1149–1187",
  "The Third and Fourth Crusades, 1187–1204",
];
const rules = [{ section: "Section B", minimumYears: 20 }];

function draft(assigned = [0, 1, 2, 4], headings = topics): ProfileTemplate {
  const template = templateFixture();
  const groups: ProfileTemplate["sections"][number]["groups"] = assigned.map((index, i) => ({
    id: "group" + i,
    parts: [{
      id: "part" + i,
      topic: headings[index],
      response: "long_form",
      marks: i ? 25 : 30,
      demand: i ? "AO1" : "AO3",
      resource: i ? "none" : "passage",
      ...(i ? {} : { passageCount: 3 }),
    }],
  }));
  return {
    ...template,
    identity: { ...template.identity, subject: "History", organisation: "AQA", course: "7042", component: "1A" },
    mode: "full_mock",
    marks: 80,
    durationMinutes: 150,
    topics: [...headings],
    sections: [
      { id: "a", title: "Section A", groups: groups.slice(0, 1) },
      { id: "b", title: "Section B – Essays", answerCount: 2, groups: groups.slice(1) },
    ],
  };
}

it("offers the end of the course without requiring students to choose a particular period", () => {
  const original = draft();
  const balanced = balanceEssayTopics(original, rules);
  expect(original).toEqual(draft());
  expect(balanced).toEqual(draft([0, 1, 3, 4]));
  expect(balanceEssayTopics(balanced, rules)).toEqual(balanced);
  expect(compileTemplate(balanced)).toMatchObject({
    totalMarks: 80,
    choiceSections: [{ answerCount: 2, parentIds: ["2", "3", "4"] }],
  });
});

it("widens a short heading to the nearest eligible source heading and keeps one early choice", () => {
  expect(balanceEssayTopics(draft([0, 1, 4, 5]), rules)).toEqual(draft([0, 1, 4, 3]));
});

it("keeps the wider period when already assigned and avoids a duplicate or too-short essay", () => {
  expect(balanceEssayTopics(draft([0, 1, 3, 5]), rules)).toEqual(draft([0, 1, 3, 4]));
});

it("also works when the compulsory period comes last and the span differs", () => {
  const headings = ["Later, 1900-1970", "Trade, 1900-1930", "Industry, 1930-1970",
    "Early, 1800-1900", "Finance, 1830-1900", "Research, 1800-1830"];
  const original = draft([0, 1, 2, 4], headings);
  original.identity.organisation = "Example board";
  original.identity.subject = "Economic development";
  const balanced = balanceEssayTopics(original, [{ section: "Section B", minimumYears: 30 }]);
  expect(compileTemplate(balanced).parts.map(part => part.topic)).toEqual(
    [0, 1, 5, 4].map(index => headings[index]),
  );
});

it("keeps existing choices when evidence, period or section is ambiguous", () => {
  const original = draft();
  for (const unverified of [[], [{ section: "Section B" }], [{ section: "Section A", minimumYears: 20 }],
    [...rules, { section: "Section B", minimumYears: 30 }]]) {
    expect(balanceEssayTopics(original, unverified)).toEqual(original);
  }
  const ambiguous = draft();
  ambiguous.sections[0].title = "Section B";
  const mixed = draft();
  mixed.sections[1].groups[0].parts[0].resource = "graph";
  const unknown = draft();
  unknown.sections[1].groups[0].parts[0].topic = "Trade, 1071–1099 and 1150–1190";
  const missing = draft();
  missing.topics.splice(3, 1);
  for (const unchanged of [ambiguous, mixed, unknown, missing, { ...original, mode: "custom" as const }]) {
    expect(balanceEssayTopics(unchanged, rules)).toEqual(unchanged);
  }
});

async function savedOption(assigned: number[], headings = spain, source = headings, component = "7042/1B") {
  const template = draft(assigned, headings);
  template.identity = { ...template.identity, qualification: "A-level", component };
  const evidence = await ownerEvidence(), document = evidence.documents[0];
  evidence.identity = template.identity;
  document.kind = "specification";
  const choice = "Section B — two from three essays (2 × 25 marks).";
  const compulsory = "Section A — one compulsory question (30 marks).";
  const passages = "Three written extracts will be provided.";
  document.locations[0].text = ["Untiered. 80 marks in 150 minutes. No calculator allowed.",
    compulsory, passages, choice].join("\n");
  document.locations.push({ id: "option", section: component, page: 9, text: source.join("\n") });
  evidence.facts = { ...evidence.facts, marks: 80, durationMinutes: 150, topics: template.topics,
    selection: "optional", formats: ["long_form"] };
  evidence.claims = [["marks", "80 marks"], ["durationMinutes", "150 minutes"], ["tier", "untiered"],
    ["calculator", "No calculator allowed"], ["formats", "essays"], ["selection", choice],
    ["assessment_layout", compulsory], ["assessment_layout", passages], ...headings.map(t => ["topics", t])]
    .map(([field, quote]) => ({ field, quote, documentId: document.id,
      locationId: field === "topics" ? "option" : "brief", rule: "mandatory" }));
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1, origin: "source_backed_ai",
    presetId: null, profileSettings: null, template, evidence, evidenceVersion: await evidenceFingerprint(evidence) }, template);
  return { ...saved.settings, profile_template: { ...saved.context, evidence } };
}

function rowsFor(plan: PaperPlan) {
  return plan.parts.map(part => {
    const { start, end } = part.assessmentRule!.period!;
    const task = part.resource === "none" ? "Assess the development of royal authority" :
      "Using Booklet Extract A, Booklet Extract B and Booklet Extract C, assess how convincing the arguments are about royal power";
    return { question_number: part.questionNumber, marks: part.marks, question_type: "long_form",
      topic_tag: part.topic, question_text: task + " between " + start + " and " + end + "." };
  });
}

it("rejects the actual early/early/early/late Spain mix, including a correct tag hiding a wrong-period task", async () => {
  const row = await savedOption([1, 1, 2, 4]);
  const before = structuredClone(row);
  const snapshot = snapshotTemplate(row)!;
  const plan = templateSnapshotPlan(JSON.parse(JSON.stringify(snapshot)))!;
  expect(row).toEqual(before);
  expect(plan.parts.map(p => p.topic)).toEqual([1, 5, 2, 4].map(i => spain[i]));
  expect(balanceEssayTopics(row.profile_template.template, [], row.profile_template.evidence))
    .toEqual(snapshot.context.template);
  const observed = structuredClone(plan);
  observed.parts[1].topic = spain[1];
  observed.parts[1].assessmentRule!.period = observed.parts[0].assessmentRule!.period;
  expect(validateGenericPlan(rowsFor(observed), observed)).toMatchObject([{ partId: "paper", code: "plan_mismatch" }]);
  const drift = rowsFor(plan);
  drift[1].question_text = "Assess changes in royal authority under Ferdinand and Isabella from 1469 to 1516.";
  expect(validateGenericPlan(drift, plan)).toMatchObject([{ code: "assessment_rule_mismatch", repairable: true }]);
  const changed = structuredClone(snapshot);
  changed.context.evidence!.assessmentRules![1].rule.period!.boundary = 1533;
  expect(() => templateSnapshotPlan(changed)).toThrow(/Frozen evidence binding/);
});

it.each([
  { initial: [1, 1, 2, 3], groups: ["first", "second", "first", "second"] },
  { initial: [4, 1, 4, 5], groups: ["second", "first", "first", "second"] },
  { initial: [6, 0, 1, 2], groups: ["both", "first", "first", "second"] },
  { initial: [6, 1, 4, 5], groups: ["both", "first", "second", "second"] },
  { initial: [1, 6, 4, 5], groups: ["first", "both", "second", "second"] },
  { initial: [4, 6, 1, 2], groups: ["second", "both", "first", "first"] },
])("applies the scheme to all offered slots for Spain $initial", async ({ initial, groups }) => {
  const profile = await savedOption(initial);
  const plan = templateSnapshotPlan(snapshotTemplate(profile))!;
  expect(plan.parts.map(p => p.assessmentRule?.period?.group)).toEqual(groups);
  expect(plan.parts[0]).toMatchObject({ demand: "AO3", marks: 30, resource: "passage", passageCount: 3,
    assessmentRule: { taskFamily: "interpretation_evaluation" } });
  for (const p of plan.parts.slice(1)) expect(p).toMatchObject({ demand: "AO1", marks: 25,
    assessmentRule: { minimumYears: 20, excludeSingleEvent: true } });
  expect(plan.choiceSections).toMatchObject([{ answerCount: 2, parentIds: ["2", "3", "4"] }]);
  expect(printedPlanMarks(plan)).toBe(105);
  expect(achievablePlanMarks(plan)).toBe(80);
  const rows = rowsFor(plan);
  expect(validateGenericPlan(rows, plan)).toEqual([]);
  if (groups[0] === "both") {
    rows[0].question_text = rows[0].question_text.replace("1598", "1556");
    expect(validateGenericPlan(rows, plan)).toMatchObject([{ code: "assessment_rule_mismatch" }]);
  }
});

it("recovers dated divisions only in a v1 topic citation, retaining the exact canonical titles", async () => {
  const titles = [1, 2, 4, 5].map(i => spain[i].split(",")[0]);
  const source = spain.map(line => line.replace(", 1556", ",\n1556"));
  const profile = await savedOption([0, 0, 1, 2], titles, source);
  const snapshot = snapshotTemplate(profile)!;
  expect(templateSnapshotPlan(snapshot)?.parts.map(p => p.topic)).toEqual([0, 3, 1, 2].map(i => titles[i]));
  expect(JSON.stringify(snapshot)).not.toContain("Part two: Philip");
});

it.each([
  [spain[1], spain[2], spain[4], spain[5]],
  [...spain, "Part two: conflicting heading, 1540–1598"],
  [spain[0], spain[1], spain[2], spain[3]],
])("requests review before creating a mock with inadequate evidence %s", async (...headings) => {
  const row = await savedOption([1, 1, 2, 3], headings);
  const db = { from: () => ({ select() { return this; }, eq() { return this; },
    maybeSingle: async () => ({ data: row, error: null }) }) };
  const args = { userId: "owner", profileId: "profile", subjectName: "History" };
  await expect(resolveProfileContext(db, args)).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/Review this profile/) });
  expect(balanceEssayTopics(row.profile_template.template, [], row.profile_template.evidence).warnings).toContainEqual(expect.stringMatching(/Review this profile/));
  expect((await resolveProfileContext(db, { ...args, practice: true })).profileTemplate?.plan?.parts[0].assessmentRule).toBeUndefined();
});

it.each([
  { course: "7041", component: "1A", qualification: "AS" },
  { course: "7042", component: "7042/2B", qualification: "A-level" },
  { course: "9MA0", component: "9MA0/02", qualification: "A-level", organisation: "Pearson Edexcel", subject: "Mathematics" },
])("keeps the balance policy out of $course $component", async identity => {
  const profile = await savedOption([1, 1, 2, 3]);
  const template = profile.profile_template.template;
  Object.assign(template.identity, identity);
  expect(balanceEssayTopics(template, [], profile.profile_template.evidence)).toBe(template);
});

it("uses observed specification quotes and detailed paths while refusing contradictory membership", async () => {
  const titles = [1, 2, 4, 5].map(i => spain[i]);
  const row = await savedOption([0, 0, 1, 2], titles, spain);
  const evidence = row.profile_template.evidence!;
  for (const claim of evidence.claims) if (claim.field === "topics") claim.rule = "observed";
  // The full location contains the divisions, but these observed quotes do not.
  row.profile_template.evidenceVersion = await evidenceFingerprint(evidence);
  expect(() => snapshotTemplate(row)).toThrow(/Review this profile/);
  evidence.topicDetails = titles.map((topic, i) => ({
    topic, path: [i < 2 ? spain[0] : spain[3]],
    sources: [{ documentId: evidence.documents[0].id, page: 9, text: topic }],
  }));
  row.profile_template.evidenceVersion = await evidenceFingerprint(evidence);
  const plan = templateSnapshotPlan(snapshotTemplate(row))!;
  expect(plan.parts.map(p => p.assessmentRule?.period?.group)).toEqual(["first", "second", "first", "second"]);
  evidence.topicDetails[0].path = [spain[3]];
  row.profile_template.evidenceVersion = await evidenceFingerprint(evidence);
  expect(() => snapshotTemplate(row)).toThrow(/Review this profile/);
});

it("checks the relationship between the frozen labels and actual dates, independent of array order", async () => {
  const row = await savedOption([1, 1, 2, 4]);
  const plan = templateSnapshotPlan(snapshotTemplate(row))!;
  plan.parts.reverse();
  expect(validateGenericPlan(rowsFor(plan), plan)).toEqual([]);
  Object.assign(plan.parts[0].assessmentRule!.period!, { start: 1469, end: 1516 });
  expect(validateGenericPlan(rowsFor(plan), plan)).toMatchObject([{ partId: "paper", code: "plan_mismatch" }]);
});

it("keeps Component 2 utility tasks and narrower questions valid without a Part one/two allocation", async () => {
  const topics = ["The origins of conflict", "The reign of Edward IV", "The fall of Richard III", "Henry VII"];
  const row = await savedOption([0, 1, 2, 3], topics, topics, "7042/2B");
  const evidence = row.profile_template.evidence;
  const rule = "Section A: Students must assess the value of the three sources to an historian.";
  const document = evidence.documents[0];
  document.locations.push({ id: "depth", section: "Component 2", text: rule, page: 77 });
  evidence.claims.push({ field: "assessment_layout", documentId: document.id, locationId: "depth", quote: rule, rule: "mandatory" });
  row.profile_template.evidenceVersion = await evidenceFingerprint(evidence);
  const plan = templateSnapshotPlan(snapshotTemplate(row))!;
  expect(plan.parts.map(p => p.assessmentRule)).toEqual([{ taskFamily: "source_utility" }, undefined, undefined, undefined]);
  const tasks = [
    "Assess the value of these three sources to an historian studying the origins of the Wars of the Roses.",
    "Evaluate the importance of patronage to Edward IV.",
    "Assess the reasons for Richard III's defeat at the Battle of Bosworth in 1485.",
    "Assess the significance of royal finances to Henry VII between 1485 and 1499.",
  ];
  expect(validateGenericPlan(plan.parts.map((part, i) => ({
    question_number: part.questionNumber, marks: part.marks, question_type: "long_form",
    topic_tag: part.topic, question_text: tasks[i],
  })), plan)).toEqual([]);
});
