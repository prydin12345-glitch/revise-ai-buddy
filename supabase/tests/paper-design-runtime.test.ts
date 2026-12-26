// @vitest-environment node
import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import source from "./fixtures/gcse/edexcel-maths-1ma1.json";
import retained from "./fixtures/gcse/edexcel-maths-1h-reader-reply.json";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { evidenceFingerprint, validateEvidence } from "../functions/_shared/profile-evidence";
import { compileTemplate, type ProfileTemplate } from "../functions/_shared/profile-template";
import { snapshotTemplate } from "../functions/_shared/profile-template-context";
import { WRITTEN_PAPER_FIELD } from "../functions/_shared/profile-written-assessment";

// Reuse the actual assessment summary and the earlier reader fixture, with
// the same locked mark allocations as the reported mock. No source questions.
const tariffs = [[3],[3],[4],[3],[4],[4],[3],[2,3],[4],[4],[4],[4],[4],[2,3],[4],[4],[4],[5],[5],[4]];
const originalFormat = {
  difficulty_progression: "ascending", use_original_structure: false,
  short_answer_count: 22, mcq_count: 0, calculator_policy: "not_allowed",
};
const topicIndices = [0,2,5,1,3,4,0,1,2,3,5,0,4,1,3,2,0,1,3,1];
const tasks = [
  ["Write 84 as a product of prime factors.", "2 × 2 × 3 × 7"],
  ["Calculate each share when 36 tokens are split in the ratio 4:5.", "16 and 20"],
  ["Calculate the range and median of 4, 7, 8, 10, 11.", "Range 7, median 8"],
  ["Write 3(2x + 4) + 8x in its simplest expanded form.", "14x + 12"],
  ["Calculate the area of a triangle with base 12 cm and height 5 cm.", "30 square centimetres"],
  ["There are 10 counters in a bag. 7 of the counters are green. Two counters are drawn without replacement. Calculate the probability that both are green.", "7/10 × 6/9 = 7/15"],
  ["Find the lowest common multiple of 18 and 40.", "360"],
  ["Solve 4x + 2 = 30.", "x = 7"],
  ["Explain how to check your solution by substitution.", "Four times seven plus two equals thirty."],
  ["Calculate the average speed in km/h of a cyclist travelling 12 km in 40 minutes.", "18 km/h"],
  ["Find the perimeter of a square with area 169 square metres.", "52 metres"],
  ["A mean score of 8 is calculated for 12 people. One score of 19 is removed. Work out the new mean.", "77/11 = 7"],
  ["Explain how to round 5872 to the nearest hundred and state your result.", "5900 as the tens digit is 7."],
  ["There are only 7 red counters and 5 blue counters in a bag. A counter is drawn and not replaced, then another is drawn. Find the probability of two blue counters.", "5/12 × 4/11 = 5/33"],
  ["Find the next term of 15, 24, 33, 42 if the increase is constant.", "51"],
  ["Write down an expression for the nth term of this sequence.", "9n + 6"],
  ["Work out the volume of a cuboid measuring 3 cm by 7 cm by 5 cm.", "105 cubic centimetres"],
  ["A coat costs £42 after a reduction of 25%. Calculate the original price.", "£56"],
  ["Explain why the sum of two negative numbers cannot be positive.", "Adding a negative decreases a number already below zero."],
  ["Find the intersection of the lines y = 3x + 4 and y = x + 12.", "(4, 16)"],
  ["Determine whether a triangle with sides 8, 15 and 17 is right angled. Justify your answer.", "Yes as 64 + 225 = 289."],
  ["Prove that the sum of three consecutive whole numbers is divisible by 3.", "n + (n+1) + (n+2) = 3(n+1)"],
];

async function paper(tier: "higher" | "foundation") {
  const raw = structuredClone(retained.reply.evidence);
  const identity = { ...raw.identity, tier, tierApplicability: undefined, component: tier === "higher" ? "1MA1/1H" : "1MA1/1F" };
  const doc = raw.documents[0];
  const quote = source.pages["33"].split("\n").find(line => line.toLowerCase().includes(tier + " tier"))!;
  doc.locations.push({ id: "tier", page: 33, section: "Assessment summary", text: quote });
  const evidence = validateEvidence({
    ...raw, identity, facts: { ...raw.facts, tier },
    claims: [...raw.claims,
      { rule: "mandatory", field: "tier", documentId: doc.id, locationId: "tier", quote },
      { ...raw.claims[0], field: WRITTEN_PAPER_FIELD, quote: "Written examination" }],
  });
  const topics = evidence.facts.topics;
  const template: ProfileTemplate = {
    schemaVersion: 1, identity: evidence.identity, mode: "full_mock", calculator: "not_allowed",
    marks: 80, durationMinutes: 90, topics, warnings: [], designDecisions: [],
    sections: [{ id: "paper", title: "Paper 1", groups: tariffs.map((marks, i) => ({
      id: "q" + i, parts: marks.map((points, j) => ({
        id: "p" + i + "-" + j, marks: points, topic: topics[topicIndices[i]],
        response: "short_answer", demand: i === 19 ? "AO2" : "AO1", resource: "none",
      })),
    })) }],
  };
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1, template,
    origin: "source_backed_ai", evidence, evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null, profileSettings: null }, template);
  const plan = compileTemplate(template);
  const rows = plan.parts.map((p, index) => ({
    question_number: p.questionNumber, parent_question_number: p.parentId, root_question_number: p.parentId,
    topic_tag: p.topic, marks: p.marks, question_type: "short_answer", task: tasks[index][0],
    question_text: tasks[index][0], correct_answer: tasks[index][1], difficulty_level: "medium",
  }));
  const snapshot = {
    context_version: 2, resolved_by: "server", profile_id: "profile", subject_name: identity.subject,
    exam_board: identity.organisation, educational_tier: "GCSE", assessment_tier: tier, course_id: plan.courseId,
    paper_id: plan.paperId, component_code: plan.componentCode, paper_contract: null,
    profile_template: snapshotTemplate({ ...saved.settings, profile_template: saved.context }),
  };
  return { rows, snapshot, subject: identity.subject };
}

function prompt(request: { messages: { content: string }[] }) {
  return request.messages.map(m => m.content).join("\n");
}

function batchNumbers(text: string) {
  const parts = text.match(/Write ONLY these parts: (\[.*?\])\. Return JSON/)![1];
  return (JSON.parse(parts) as { questionNumber: string }[]).map(p => p.questionNumber);
}

// The shared runtime parses Biology's batch headings. For generic profiles,
// send back only the slots actually requested in the user-reviewed template.
function generationResponse(request: Parameters<typeof prompt>[0], rows: { question_number: string }[]) {
  const batch = batchNumbers(prompt(request));
  const questions = rows.filter(row => batch.includes(row.question_number));
  return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ questions }) } }] });
}

it.each(["higher", "foundation"] as const)("keeps the old %s 1MA1 layout, carrying targets and variety across all batches", async tier => {
  const fixture = await paper(tier);
  const result = await extract({ generationResponse, format: originalFormat }, "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.generationCalls).toHaveLength(3);
  expect(result.aiCalls).toHaveLength(3);
  const prompts = result.generationCalls.map(prompt);
  expect(prompts.flatMap(batchNumbers)).toEqual(fixture.rows.map(row => row.question_number));
  for (const text of prompts) {
    expect(text).toContain('"calculator":"not_allowed"');
    expect(text).toContain('"tier":"' + tier + '"');
    expect(text).toContain("Progression: ascending");
    expect(text).toMatch(/\["1",\s*"easy"/);
    expect(text).toMatch(/\["20",\s*"hard"/);
  }
  expect(prompts[1]).toContain("10 counters in a bag");
  expect(prompts[1]).not.toContain(tasks[5][1]);
  expect(result.exam.generation_context.paper_design).toMatchObject({
    version: 1, mode: "ascending", difficultyBasis: "intended",
    varietyWarnings: expect.arrayContaining([expect.stringMatching(/Q13.*Q6/)]),
  });
  expect(result.exam.generation_context.profile_template).toEqual(fixture.snapshot.profile_template);
  expect(fixture.snapshot.profile_template!.plan).toMatchObject({ totalMarks: 80, durationMinutes: 90, parentCount: 20, partCount: 22 });
  expect(result.drafts.map(row => row.marks)).toEqual(tariffs.flat());
  expect(result.drafts[0].difficulty_level).toBe("easy");
  expect(result.drafts.at(-1).difficulty_level).toBe("hard");
  const publish = await boundaryHandler("publish-exam", result.drafts, "full_mock", "paper_1",
    result.exam.generation_context, [], false, { subject_id: fixture.subject });
  expect((await publish.run({ draftId: "exam" })).status).toBe(200);
  const stored = publish.writes.find(write => write.table === "exam_questions")!.value;
  expect(stored.map((q: { difficulty_level: string }) => q.difficulty_level))
    .toEqual(result.drafts.map(q => q.difficulty_level));
});

it.each(["ascending", "descending", "mixed"])("honours the saved %s setting in the legacy generator", async mode => {
  const { rows, subject, snapshot } = await paper("higher");
  const format = { use_original_structure: false, short_answer_count: 6, mcq_count: 0,
    difficulty_progression: mode, calculator_policy: "not_allowed" };
  const result = await extract({ format, topics: retained.reply.evidence.facts.topics }, "full_mock", "paper_1", {
    subject, rows: rows.slice(0, 6), snapshot: {
      exam_board: snapshot.exam_board, subject_name: subject, educational_tier: "GCSE", assessment_tier: "higher",
    },
  });
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(1);
  expect(prompt(result.generationCalls[0])).toContain("Progression: " + mode);
  expect(prompt(result.generationCalls[0])).toContain("Calculator: NOT permitted");
  expect(result.exam.generation_context.paper_design.mode).toBe(mode);
  const targets = result.drafts.map(q => q.difficulty_level);
  expect(targets).toHaveLength(6);
  if (mode === "mixed") expect(new Set(targets).size).toBeGreaterThan(1);
  else expect([targets[0], targets.at(-1)]).toEqual(mode === "ascending" ? ["easy", "hard"] : ["hard", "easy"]);
});

it("keeps a guided preference through the existing repair instead of starting a fresh ramp", async () => {
  const fixture = await paper("higher");
  const broken = "A set of integers is listed on the board.";
  const first = fixture.rows[0];
  const result = await extract({
    generationResponse,
    format: { ...originalFormat, profile_metadata: { difficultyProgressionOverride: "descending" } },
    mutate: rows => { rows[0].question_text = rows[0].task = broken; },
    repair: () => ({ parts: [{ question_number: first.question_number, context: "",
      task: first.task, correct_answer: first.correct_answer }] }),
  }, "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  expect(result.generationCalls).toHaveLength(3);
  expect(result.repairCalls).toHaveLength(1);
  expect(result.aiCalls).toHaveLength(4);
  for (const text of result.aiCalls.map(prompt)) {
    expect(text).toContain("Progression: descending");
    expect(text).toMatch(/\["1",\s*"hard"/);
  }
  expect(result.exam.generation_context.paper_design).toMatchObject({ mode: "descending", basis: "preference" });
  expect(result.drafts[0]).toMatchObject({ difficulty_level: "hard", marks: first.marks, question_text: expect.stringContaining(first.task) });
  expect(result.drafts.at(-1).difficulty_level).toBe("easy");
});

it("resumes an old checkpoint without redrafting the opening or losing its setup", async () => {
  const fixture = await paper("higher");
  const { parts } = fixture.snapshot.profile_template!.plan!;
  // Reproduce the legacy layout-only digest independently of the current implementation.
  const layout = parts.map(p => [p.questionNumber, p.parentId, p.marks, p.topic, p.responseType, p.resource]);
  const plan_key = createHash("sha256").update(JSON.stringify(layout)).digest("hex");
  const checkpoint = { row: { plan_key, rows: fixture.rows.slice(0, 10), stimulus: [] } };
  const result = await extract({ checkpoint, generationResponse, format: originalFormat }, "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.aiCalls).toHaveLength(2);
  const next = prompt(result.generationCalls[0]);
  expect(batchNumbers(next)[0]).toBe("10");
  expect(next).toContain("10 counters in a bag");
  expect(next).toMatch(/\["10",\s*"medium"/);
  expect(result.drafts).toHaveLength(22);
  expect(result.drafts[0].question_text).toBe(tasks[0][0]);
  expect(result.drafts[0].difficulty_level).toBeNull();
  expect(result.drafts.at(-1).difficulty_level).toBe("hard");
  expect(result.exam.generation_context.paper_design.varietyWarnings)
    .toContainEqual(expect.stringMatching(/Q13.*Q6/));
  expect(checkpoint.row).toBeNull();
});

it("keeps the original intended levels if the format preference changes between workers", async () => {
  const fixture = await paper("higher");
  const clock = { offset: 0 }, checkpoint = { row: null as any };
  const stopped = await extract({ clock, checkpoint, format: { ...originalFormat,
    profile_metadata: { difficultyProgressionOverride: "descending" } },
    generationResponse: (request, rows, call) => {
      if (call === 1) return generationResponse(request, rows);
      clock.offset += 360_000;
      return new Response("busy", { status: 503 });
    },
  }, "full_mock", "paper_1", fixture);
  expect((stopped.error as Error)?.name).toBe("GenerationPausedError");
  expect(checkpoint.row.rows).toHaveLength(10);
  const result = await extract({ checkpoint, generationResponse, format: originalFormat }, "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  expect(result.aiCalls).toHaveLength(2);
  for (const call of result.generationCalls) expect(prompt(call)).toContain("Progression: descending");
  expect(result.drafts[0].difficulty_level).toBe("hard");
  expect(result.drafts.at(-1).difficulty_level).toBe("easy");
  expect(result.exam.generation_context.paper_design.basis).toBe("preference");
  expect(checkpoint.row).toBeNull();
});
