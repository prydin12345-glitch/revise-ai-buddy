// @vitest-environment node
import { expect, vi } from "vitest";
import { advanceSourceJob, answerSourceJob, confirmSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";
import source from "./fixtures/international/written-maths.json";

const owner = "95100000-0000-4000-8000-000000000001";
export const identity = {
  country: "FR", educationSystem: "France", stage: "Secondary",
  qualification: "Terminale générale — Baccalauréat général", subject: "Mathématiques",
  organisation: "Ministère de l’Éducation nationale", course: "Terminale générale — Baccalauréat général Mathématiques",
  component: "Not verified", specificationVersion: "Not verified",
  tierApplicability: "not_applicable" as const, tier: null, sourceLanguage: "fr", outputLanguage: "fr",
};
const programme = Array.from({ length: 21 }, (_, i) => (source.programme as Record<string, string>)[String(i + 1)] ?? "");
export const exercises = { count: 4, minMarks: 4, maxMarks: 8, languageMarks: 2 };
export const written = "I. Épreuve écrite";
const totalQuote = "La note globale de l’épreuve est donnée sur 20 points.";
const durationQuote = "Durée : 4 heures";

type Upload = { id: string; checksum: string; pages: { page: number; text: string }[] };

// The reader supplies only short literal citations from the chunks the indexer actually returned.
// No response types, calculator policy, exercise layout or language weighting are supplied by the mock.
const respond: SourceJobDeps["model"] = async (_system, payload: any, _budget, stage) => {
  if (stage === "draft") {
    const topics = payload.evidence.facts.topics;
    const groups = [4, 5, 5, 6].map((marks, index) => ({
      id: `q${index + 1}`,
      parts: [{ id: `q${index + 1}-p1`, topic: topics[index], marks, response: "long_form", demand: "AO2", resource: "none" }],
    }));
    return { value: { schemaVersion: 1, identity: payload.identity, mode: "full_mock", marks: 20,
      durationMinutes: 240, calculator: "unknown", topics, warnings: [], designDecisions: [],
      sections: [{ id: "a", title: "Exercices", groups }] }, promptTokens: 1, completionTokens: 1 };
  }

  const evidence = await ownerEvidence();
  const base = evidence.documents[0];
  evidence.identity = payload.identity;
  evidence.documents = [];
  evidence.claims = [];
  evidence.facts = { ...evidence.facts, marks: null, durationMinutes: null, tier: null,
    calculator: "unknown", topics: [], selection: "unknown", formats: [] };
  for (const doc of payload.documents as Upload[]) {
    const curriculum = payload.curriculumOnlyDocumentIds?.includes(doc.id);
    const refs = curriculum ? source.topics.map(topic => ["topics", topic])
      : [["marks", totalQuote], ["durationMinutes", durationQuote]];
    const locations = refs.flatMap(([field, quote], i) => {
      const match = doc.pages.find(page => page.text.includes(quote) && (!curriculum || page.page > 1));
      if (!match) return [];
      if (field === "topics") evidence.facts.topics.push(quote);
      if (field === "marks") evidence.facts.marks = 20;
      if (field === "durationMinutes") evidence.facts.durationMinutes = 240;
      const id = `${doc.id}-loc-${i}`;
      evidence.claims.push({ field, quote, documentId: doc.id, locationId: id, rule: "mandatory" });
      return [{ id, page: match.page, section: curriculum ? "Programme" : written, text: quote }];
    });
    evidence.documents.push({ ...base, applicableCohort: "Session 2027", title: curriculum ? "Programme" : "Épreuves", id: doc.id, checksum: doc.checksum,
      kind: "specification", version: payload.identity.specificationVersion, locations });
  }
  return { value: { evidence, identityClaims: [] }, promptTokens: 1, completionTokens: 1 };
};

export async function prepareFrenchRequest(notice = source.notice) {
  const requestId = crypto.randomUUID();
  const memory = memoryJobStore();
  const model = vi.fn(respond);
  const deps: SourceJobDeps = {
    model, store: memory.store,
    parsePdf: async bytes => new TextDecoder().decode(bytes).includes("programme") ? programme : [notice],
  };
  const uploads = ["programme", "notice"].map(key => ({
    contentType: "application/pdf" as const, base64: Buffer.from(`%PDF-1.7 ${key}`).toString("base64"),
  }));
  const prepared = await prepareSourceJob(owner, { action: "prepare_source", requestId, identity,
    mode: "full_mock", specificationVersionIntent: "source", uploads, reviewAssessment: true }, deps);
  const option = prepared.assessmentChoices?.find(choice => choice.label === written);
  expect(option, JSON.stringify(prepared.assessmentChoices)).toBeDefined();
  const select = () => answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: option!.id } }, deps);
  return { owner, select, requestId, memory, model, deps };
}

export async function buildProfile(request?: Awaited<ReturnType<typeof prepareFrenchRequest>>) {
  const { select, requestId, memory, model, deps } = request ?? await prepareFrenchRequest();
  await select();
  const ready = await advanceSourceJob(owner, requestId, deps);
  const record = memory.records.get(ownerKey(owner, requestId))!;
  expect(ready.stage, JSON.stringify([ready.needs, ready.validationIssues, record.data.extractionError])).toBe("ready");
  expect(ready.identity).toMatchObject({ ...identity, component: written });
  const evidence = record.data.evidence!;
  expect(evidence.facts).toMatchObject({ marks: 20, durationMinutes: 240, topics: source.topics,
    tier: null, calculator: "unknown", formats: [] });
  expect(evidence.documents).toHaveLength(2);
  expect(evidence.documents.find(d => d.id === "upload-1")?.role).toBe("curriculum");
  expect(evidence.claims.filter(c => c.field === "topics" && c.documentId === "upload-1").map(c => c.quote)).toEqual(source.topics);
  expect(evidence.claims).toContainEqual(expect.objectContaining({ field: "durationMinutes", documentId: "upload-2", quote: durationQuote }));
  expect(evidence.claims).toContainEqual(expect.objectContaining({ field: "marks", documentId: "upload-2", quote: totalQuote }));
  await confirmSourceJob(owner, requestId, { identity: ready.identity!, mode: "full_mock" }, deps);
  const review = await advanceSourceJob(owner, requestId, deps);
  expect(review.stage, JSON.stringify([review.needs, review.validationIssues])).toBe("complete");
  expect(model.mock.calls.at(-1)?.[1]).toMatchObject({ verifiedExercises: exercises });
  const saved = prepareProfileSave(review.proposal!, review.proposal!.template);
  const snapshot = snapshotTemplate({ ...saved.settings, profile_template: saved.context });
  const plan = templateSnapshotPlan(snapshot)!;
  return { review, snapshot: snapshot!, plan, model };
}

function generationContext(profile: NonNullable<ReturnType<typeof snapshotTemplate>>, plan: NonNullable<ReturnType<typeof templateSnapshotPlan>>) {
  return {
    context_version: 2, resolved_by: "server", profile_id: "profile", subject_name: identity.subject,
    exam_board: identity.organisation, educational_tier: identity.qualification, assessment_tier: null,
    course_id: plan.courseId, paper_id: plan.paperId, component_code: plan.componentCode,
    paper_contract: null, profile_template: profile,
  };
}
const prompts = [
    ["Déterminer les coordonnées du milieu du segment qui relie A(2, 1) à B(4, 7).", "Le milieu est (3, 4) par moyenne des coordonnées."],
    ["Calculer la dérivée de la fonction définie par $f(x) = x^3 + 2x$.", "La dérivée est $3x^2 + 2$."],
    ["Calculer la probabilité d’obtenir deux fois pile en lançant deux fois une pièce équilibrée.", "Les lancers sont indépendants, donc la probabilité est de 0,25."],
    ["Déterminer le nombre de passages dans une boucle qui parcourt tous les entiers de 1 à 8 inclus.", "La boucle effectue huit passages."],
  ];
const writtenTasks = prompts.map(([task, correct_answer]) => ({ task, correct_answer }));

export async function frenchPaper() {
  const { snapshot: profile, plan } = await buildProfile();
  const snapshot = generationContext(profile, plan);
  const rows = plan.parts.map((part, index) => {
    const [task, answer] = prompts[index];
    return { id: part.partId, question_number: part.questionNumber, parent_question_number: part.parentId,
      task, question_text: task, correct_answer: answer, marks: part.marks, topic_tag: part.topic, question_type: part.responseType };
  });
  return { rows, snapshot, plan };
}

// A four-point exercise may combine one-mark selections and written work.
// This is a practice allocation. The notice does not prescribe question types.
export function mixFirstExercise(template: import("../functions/_shared/profile-template").ProfileTemplate) {
  const group = template.sections[0].groups[0];
  const part = group.parts[0];
  group.parts = [
    { ...part, id: "q1-a", response: "mcq_single", marks: 1 },
    { ...part, id: "q1-b", response: "mcq_single", mcqStyle: "true_false", marks: 1 },
    { ...part, id: "q1-c", topic: template.topics[4], response: "short_answer", marks: 2 },
  ];
}

export async function mixedFrenchPaper() {
  const job = await prepareFrenchRequest();
  const respond = job.model.getMockImplementation()!;
  job.model.mockImplementation(async (...args) => {
    const result = await respond(...args);
    if (args[3] === "draft") mixFirstExercise(result.value as Parameters<typeof mixFirstExercise>[0]);
    return result;
  });
  const built = await buildProfile(job);
  const { snapshot, plan } = built;
  const questions = [
    { task: "Choisir la valeur de 3 + 4.", options: ["5", "7", "9", "12"], correct_answer: "7" },
    { task: "Vrai ou faux : le nombre 11 est premier.", options: ["Vrai", "Faux"], correct_answer: "Vrai" },
    { task: "Déterminer l’intersection de {1, 2} et {2, 3}.", correct_answer: "Le seul élément commun est 2." },
  ];
  const rows = plan.parts.map((part,index) => {
    const question = questions[index] ?? writtenTasks[index - 2];
    return { id: part.partId, question_number: part.questionNumber, parent_question_number: part.parentId,
      root_question_number: part.parentId, ...question, question_text: question.task, marks: part.marks,
      topic_tag: part.topic, question_type: part.responseType === "mcq_single" ? "mcq" : part.responseType };
  });
  return { ...built, rows, snapshot: generationContext(snapshot, plan) };
}
