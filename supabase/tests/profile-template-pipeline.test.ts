// @vitest-environment node
import { it, expect } from "vitest";
import { extract, boundaryHandler, practice } from "./aqa-alevel-runtime";
import { templateFixture, genericRows, ownerEvidence } from "./profile-builder-fixtures";
import {
  prepareProfileSave,
  type BuilderProposal,
} from "../functions/_shared/profile-builder-service";
import { snapshotTemplate } from "../functions/_shared/profile-template-context";
import { compileTemplate } from "../functions/_shared/profile-template";
import { canonical } from "../functions/_shared/profile-template";
import { fingerprint } from "../functions/_shared/profile-fingerprint";
const template = templateFixture(),
  proposal: BuilderProposal = {
    proposalVersion: 1,
    promptVersion: 1,
    template,
    origin: "model_knowledge_ai",
    evidence: null,
    evidenceVersion: null,
    presetId: null,
    profileSettings: null,
  };
function fixture() {
  const saved = prepareProfileSave(proposal, template),
    profile = { ...saved.settings, profile_template: saved.context },
    plan = compileTemplate(template);
  return {
    plan,
    rows: genericRows(),
    snapshot: {
      context_version: 2,
      resolved_by: "server",
      profile_id: "profile",
      subject_name: "Biology",
      exam_board: template.identity.organisation,
      educational_tier: template.identity.qualification,
      assessment_tier: "not_tiered",
      course_id: plan.courseId,
      paper_id: plan.paperId,
      component_code: plan.componentCode,
      paper_contract: null,
      profile_template: snapshotTemplate(profile),
    },
  };
}
it("the actual full-paper generator retains distinct detailed topic tags within one syllabus section", async () => {
  const detailed = templateFixture();
  detailed.mode = "full_mock";
  detailed.topics = ["1.1.1 Cell membranes", "1.1.2 Enzyme activity"];
  detailed.sections[0].groups[0].parts.forEach((part, index) => { part.topic = detailed.topics[index]; });
  const evidence = await ownerEvidence();
  evidence.facts.topics = detailed.topics;
  evidence.topicDetails = detailed.topics.map(topic => ({ topic,
    path: ["1 Biology", "1.1 Cells and enzymes"], sources: [{
      documentId: evidence.documents[0].id, page: 2,
      text: `${topic}\na) Synthetic syllabus learning point, retained only in the owned profile.`,
    }],
  }));
  const saved = prepareProfileSave({ ...proposal, template: detailed, origin: "source_backed_ai",
    evidence, evidenceVersion: fingerprint(canonical(evidence)) }, detailed);
  const original = fixture();
  const sourceSnapshot = { ...original.snapshot, profile_template: snapshotTemplate({ ...saved.settings, profile_template: saved.context }) };
  const rows = genericRows().map((row, index) => ({ ...row, topic_tag: detailed.topics[index] }));
  const result = await extract(false, "full_mock", "paper_1", { rows, snapshot: sourceSnapshot });
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.drafts.map(row => row.topic_tag)).toEqual(detailed.topics);
  expect(result.generationCalls).toHaveLength(1);
  const prompt = result.generationCalls[0].messages.map((message: any) => message.content).join("\n");
  for (const topic of detailed.topics) expect(prompt).toContain(topic);
  expect(prompt).not.toContain("retained only in the owned profile");
});
it("a saved generic template drives the actual bounded exam generator and publication gate", async () => {
  const f = fixture(),
    result = await extract(false, "short_practice", "paper_1", f);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.drafts.map((q) => q.question_number)).toEqual(
    f.plan.parts.map((p) => p.questionNumber),
  );
  expect(result.drafts.reduce((n, q) => n + q.marks, 0)).toBe(6);
  expect(result.generationCalls).toHaveLength(1);
  expect(
    result.generationCalls[0].messages.map((m: any) => m.content).join("\n"),
  ).toContain("SAVED TEMPLATE SCOPE");
  const publication = await boundaryHandler(
    "publish-exam",
    result.drafts,
    "short_practice",
    "paper_1",
    f.snapshot,
  );
  expect((await publication.run({ draftId: "exam" })).status).toBe(200);
});
it("persists complete mathematics in generated written questions and their keys", async () => {
  const maths = templateFixture();
  maths.identity = { ...maths.identity, subject: "Mathematics", course: "MATH101", module: "Functions" };
  maths.topics = ["Trigonometry", "Exponentials and logarithms"];
  maths.sections[0].groups[0].parts.forEach((part, index) => {
    part.topic = maths.topics[index];
    part.resource = "none";
  });
  const original = fixture();
  const saved = prepareProfileSave({ ...proposal, template: maths }, maths);
  const plan = compileTemplate(maths);
  const snapshot = {
    ...original.snapshot,
    subject_name: maths.identity.subject,
    course_id: plan.courseId,
    paper_id: plan.paperId,
    component_code: plan.componentCode,
    profile_template: snapshotTemplate({ ...saved.settings, profile_template: saved.context }),
  };
  const stems = [
    String.raw`Evaluate $\sin 5\theta - \cos 12\theta$ at $\theta = \pi/2$.`,
    String.raw`Write $\ln C$ in terms of $t$ given $C = 40e^{-0.3t}$.`,
  ];
  const answers = [
    String.raw`$\sin (5\pi/2) - \cos (6\pi) = 1 - 1 = 0$`,
    String.raw`$\ln C = \ln 40 - 0.3t$`,
  ];
  const rows = plan.parts.map((part, index) => ({
    question_number: part.questionNumber, root_question_number: part.parentId,
    question_type: "short_answer", topic_tag: part.topic, marks: part.marks, has_math: true,
    task: stems[index], question_text: stems[index], correct_answer: answers[index],
  }));
  const result = await extract(false, "short_practice", "paper_1", { rows, snapshot, subject: maths.identity.subject });
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.drafts.map(draft => draft.question_text)).toEqual(stems);
  expect(result.drafts.map(draft => draft.correct_answer)).toEqual(answers);
  const publication = await boundaryHandler("publish-exam", result.drafts, "short_practice", "paper_1", snapshot,
    [], false, { subject_id: maths.identity.subject });
  expect((await publication.run({ draftId: "exam" })).status).toBe(200);
  const stored = publication.writes.find(write => write.table === "exam_questions")?.value;
  expect(stored?.map((row: { question_text: string }) => row.question_text)).toEqual(stems);
  expect(stored?.map((row: { correct_answer: string }) => row.correct_answer)).toEqual(answers);
});
it.each([
  { label: "missing", correctAnswer: null, reason: "correct answer is missing" },
  { label: "mismatched", correctAnswer: "An unlisted answer", reason: "does not match the provided options" },
])("flags a $label multiple-choice answer for review in the actual generator", async ({ correctAnswer, reason }) => {
  const f = fixture();
  const result = await extract({
    mutate: questions => {
      questions[0] = {
        ...questions[0],
        question_text: "Which cell structure controls movement across the membrane?",
        task: "Which cell structure controls movement across the membrane?",
        question_type: "mcq",
        options: ["Cell wall", "Cell membrane", "Nucleus", "Ribosome"],
        correct_answer: correctAnswer,
      };
    },
  }, "short_practice", "paper_1", f);
  expect(result.drafts[0]).toMatchObject({ is_flagged: true });
  expect(result.drafts[0].flag_reason).toContain(reason);
  expect(result.exam.extraction_status).not.toBe("completed");
});

it("missing generic required resources remain blocked after bounded repairs", async () => {
  const f = fixture(),
    result = await extract(
      {
        mutate: (q) => {
          delete q[1].chart_data;
        },
      },
      "short_practice",
      "paper_1",
      f,
    );
  expect(String(result.error)).toContain("missing_required_resource");
  expect(result.repairCalls.length).toBeLessThanOrEqual(8);
  expect(result.exam.extraction_status).not.toBe("completed");
});
it.each(["generate-practice-questions", "get-practice-questions"])(
  "%s preserves ordinary quiz shape and never reads or writes a builder global cache",
  async (name) => {
    const f = fixture(),
      questions = genericRows().map((r, i) => ({
        ...r,
        question_number: String(i + 1),
        subtopic: r.topic_tag,
        difficulty_level: "medium",
        diagram_config: null,
        question_text:
          "Describe a function of " + r.topic_tag.toLowerCase() + ".",
        task: "Describe a function of " + r.topic_tag.toLowerCase() + ".",
      })),
      result = await practice(name, true, false, "paper_1", {
        snapshot: f.snapshot,
        questions,
        topics: template.topics,
      });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe(
      "completed",
    );
    expect(result.writes.some((w) => w.table === "practice_questions")).toBe(
      true,
    );
    expect(result.reads).not.toContain("question_generation_cache");
    expect(result.reads).not.toContain("student_cache_slots");
    expect(
      result.writes.some((w) => w.table === "question_generation_cache"),
    ).toBe(false);
  },
);
