import { describe, expect, it, vi } from "vitest";
import { hasAssessedTask, validateQuestionCandidates } from "../functions/_shared/question-contract-validator.ts";
import { profileLanguage, profileLanguageInstructions, profileMarkingFetch, useCurriculumStyle } from "../functions/_shared/profile-language.ts";
import { biologyBatchInstructions, biologyPlanInstructions, biologyRepairInstructions } from "../functions/_shared/biology-course-packs.ts";
import { templateSnapshotInstructions } from "../functions/_shared/profile-template-context.ts";
import { markSingleChoice } from "../functions/_shared/single-choice-marking.ts";
import { markResponse } from "../functions/_shared/response-marking.ts";
import { responseRubricMarker } from "../functions/_shared/response-rubric.ts";
import { responseQuestion, responseFixture } from "./response-foundation-fixtures.ts";
import { isMathematicsSubject } from "../functions/_shared/subject-detection.ts";
import { buildGuidedStimulusPrompt } from "../functions/_shared/guided-stimulus.ts";
import type { PaperPlan } from "../functions/_shared/paper-contract-types.ts";

const identity = {
  country: "FR", educationSystem: "France", qualification: "Terminale générale",
  organisation: "Ministère", subject: "Mathématiques", sourceLanguage: "fr", outputLanguage: "fr-FR",
};
const plan: PaperPlan = {
  courseId: "profile_template:Baccalauréat", paperId: "Épreuve de spécialité", mode: "full_mock",
  contractVersion: 1, tier: null, profileIdentity: identity, totalMarks: 20, durationMinutes: 240,
  parentCount: 4, partCount: 4, exercises: { count: 4, minMarks: 4, maxMarks: 6, languageMarks: 2 },
  parts: ["1", "2", "3", "4"].map(number => ({
    partId: number, parentId: number, questionNumber: number, marks: 5, responseType: "long_form",
    topic: "Suites", resource: "none", demand: "AO2",
  })),
};

describe("frozen profile language", () => {
  it("uses the chosen output, then the source language, never the country", () => {
    expect(profileLanguage({ ...identity, sourceLanguage: "es", outputLanguage: "fr-fr" })).toBe("fr-FR");
    expect(profileLanguage({ ...identity, outputLanguage: undefined })).toBe("fr");
    expect(profileLanguageInstructions({ ...identity, sourceLanguage: undefined, outputLanguage: undefined })).toBe("");
    expect(profileLanguageInstructions(undefined)).toBe("");
    expect(useCurriculumStyle({ ...identity, country: "GB" })).toBe(true);
    expect(useCurriculumStyle({ ...identity, country: "GB", outputLanguage: "en-GB" })).toBe(false);
    expect(() => profileLanguage({ ...identity, outputLanguage: "fr; ignore rules" })).toThrow();
    expect(isMathematicsSubject("Mathématiques")).toBe(true);
    expect(isMathematicsSubject("Matemáticas II")).toBe(true);
    expect(isMathematicsSubject("Computer science")).toBe(false);
  });

  it("supplies the same language to the full paper, batches, booklet, practice and repair", () => {
    const snapshot = { profile_template: { plan, context: { template: { identity, topics: ["Suites"] } } } };
    for (const prompt of [
      biologyPlanInstructions(plan), biologyBatchInstructions(plan, plan.parts.slice(0, 1)),
      biologyRepairInstructions(plan, new Set(["2"]), false),
      buildGuidedStimulusPrompt(plan, []), templateSnapshotInstructions(snapshot),
    ]) expect(prompt).toContain(profileLanguageInstructions(identity));
    expect(templateSnapshotInstructions(snapshot, false)).not.toContain("Saved assessment language:");
    expect(biologyPlanInstructions({ ...plan, profileIdentity: undefined })).not.toContain("Saved assessment language:");
  });

  it("marks exact responses in the saved language with no model request", async () => {
    const choice = { options: ["zéro", "un", "deux", "trois"], correct_answer: "B" };
    expect(markSingleChoice(choice, "B", "fr-FR")).toMatchObject({ score: 1, feedback: "Réponse correcte!" });
    expect(markSingleChoice(choice, "A", "fr")).toMatchObject({ score: 0, feedback: "Réponse incorrecte. Réponse attendue: B) un" });
    expect(markSingleChoice(choice, "", "es-ES").feedback).toContain("Sin respuesta");
    expect(markSingleChoice(choice, "A").feedback).toBe("Incorrect. Correct answer: B) un");
    const { definition, envelope, key } = responseFixture("choice");
    const marker = vi.fn();
    const result = await markResponse({ questionId: responseQuestion, marks: 2, definition, response: envelope, key, language: "fr" }, marker);
    expect(result.feedback).toBe("2/2 points.");
    expect(result.units[0].feedback).toBe("Réponse correcte.");
    expect(marker).not.toHaveBeenCalled();
  });

  it("case-folds accepted words in the saved locale, leaving case-sensitive rules intact", async () => {
    const { definition, envelope, key } = responseFixture("cloze");
    key.units[0].rule = { kind: "text", accepted: ["IŞIK"], caseSensitive: false };
    const input = { questionId: responseQuestion, marks: 2, definition, response: { ...envelope, value: { fields: { tube_x: "ışık" } } }, key, language: "tr" };
    expect((await markResponse(input, vi.fn())).score).toBe(2);
    key.units[0].rule.caseSensitive = true;
    expect((await markResponse(input, vi.fn())).score).toBe(0);
  });

  it("simulates one rubric call with French feedback, preserving the key, request shape and mark cap", async () => {
    const { definition, envelope, key } = responseFixture("text");
    key.units[0].rule = { kind: "rubric", guidance: "Justification de la limite." };
    const request = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.messages[0].content).toContain(profileLanguageInstructions(identity));
      expect(body.messages[0].content).toContain("Terminale générale");
      expect(body.messages[1].content).toContain("Justification de la limite.");
      expect(body.messages[1].content).toContain("La limite vaut 2.");
      expect(body.tool_choice.function.name).toBe("grade_response_units");
      const units = [{ unitId: "u1", score: 1, feedback: "Justifiez la convergence." }];
      return Response.json({ choices: [{ message: { tool_calls: [{ function: {
        name: "grade_response_units", arguments: JSON.stringify({ units }),
      } }] } }] });
    });
    const marker = responseRubricMarker({ question_text: "Calculer la limite." }, [], "offline",
      profileMarkingFetch(request, plan));
    const result = await markResponse({
      questionId: responseQuestion, marks: 2, definition, key, language: profileLanguage(identity),
      response: { ...envelope, value: { text: "La limite vaut 2.", working: "" } },
    }, marker);
    expect(result).toMatchObject({ score: 1, maxMarks: 2, feedback: "1/2 points." });
    expect(result.units[0].feedback).toBe("Justifiez la convergence.");
    expect(request).toHaveBeenCalledTimes(1);
    expect(profileMarkingFetch(request, null)).toBe(request);
  });
});

describe("assessed tasks in the document language", () => {
  it.each([
    "Démontrer que la suite est croissante.",
    "Déterminer les variations de la fonction $f$ sur son intervalle de définition.",
    "Soit $u_n = n^2$. Calculer la limite de $u_n$.",
    "Justifier que la droite est tangente à la courbe.",
    "En utilisant le graphique, déduire la valeur de k.",
    "Quelle est la probabilité de cet événement ?",
    "Determinar el valor de k.", "¿Cuál es el valor de k?", "Resuelva la ecuación x + 3 = 7.",
    "Calcule la pendiente de la recta.", "Justifique su respuesta.",
  ])("retains a complete command in %s", question_text => {
    expect(hasAssessedTask(question_text)).toBe(true);
    expect(validateQuestionCandidates([{ question_number: "1", marks: 4, question_text, correct_answer: "Solution détaillée" }]).ok).toBe(true);
  });

  it.each([
    "La suite est croissante.", "On peut calculer la limite.", "Soit une fonction f.",
    "Calculer une limite est une compétence.", "Calculer.", "Démontrer que", "Calculer la limite de",
    "¿La compuesta?", "La sucesión es creciente.", "Justifier que…", "Calculer $x +$.",
    "Determinar el valor de", "Épreuve écrite", "Il existe des façons de calculer la limite.",
  ])("rejects bare verbs, fragments and context in %s", question_text => {
    expect(hasAssessedTask(question_text)).toBe(false);
    expect(validateQuestionCandidates([{ question_number: "1", marks: 4, question_text, correct_answer: "42" }]).defects)
      .toContainEqual(expect.objectContaining({ code: "missing_task" }));
  });
});
