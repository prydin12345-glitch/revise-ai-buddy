// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hasAssessedTask, normalizeRepairPart, validateQuestionCandidates } from "../functions/_shared/question-contract-validator.ts";

describe("assessed instructions across languages", () => {
  it.each([
    "Recopier et compléter le tableau des effectifs.",
    "Recopier et compléter : $3 + 4 = \\ldots$.",
    "Recopiez puis complétez la phrase avec le verbe qui convient.".normalize("NFD"),
    "À partir du graphique, conjecturer la limite de la suite.",
    "Conjecturez que la suite est une progression géométrique.",
    "Dresser le tableau de variations de f sur [0 ; 4].",
    "Dressez un bilan des échanges.",
    "Simplifier l’expression $2x + 4x$.",
    "Simplifiez : $2x+3x$.",
    "Simplifier :\n$3x + 4x$.",
    "Calculer puis simplifier la fraction obtenue.",
    "Déterminer y en fonction de x.",
    "En déduire que la somme est un entier.",
    "Cochez la bonne réponse.",
    "Selecciona la respuesta correcta.",
    "Copie y complete la tabla de datos.",
    "Conjeture el signo de la función.",
    "Simplificar la expresión $3a+2a$.",
    "Simplifique la fracción.",
    "Simplify the expression $x + x$.",
    "Copy and complete the paragraph.",
    "Vrai ou faux : la somme de deux entiers pairs est paire.",
    "Vrai ou faux : le nombre 11 est premier.",
    "Vrai ou faux ? $3^2 = 6$.",
    "¿Verdadero o falso? La Tierra es un planeta.",
    "True or false: the two lines are parallel.",
    "La suite est croissante. Vrai ou faux ?",
    "Indiquer si la proposition est vraie ou fausse.",
  ])("accepts a complete task through validation and repair: %s", task => {
    const diagram_config = /du graphique/.test(task)
      ? { type: "line_chart", datasets: [{label: "Suite", data: [{x: 0, y: 1}, {x: 1, y: 0.5}]}] }
      : /tableau des effectifs|tabla de datos/.test(task)
      ? { type: "data_table", headers: ["x", "n"], rows: [[1, 4], [2, "?"]] }
      : undefined;
    const row = { question_number: "2a", marks: 2, task, correct_answer: "Synthetic key", diagram_config };
    expect(hasAssessedTask(task)).toBe(true);
    expect(validateQuestionCandidates([row]).defects).toEqual([]);
    if (diagram_config) {
      expect(validateQuestionCandidates([{ ...row, diagram_config: null }]).defects.map(d => d.code))
        .toEqual(["missing_required_resource"]);
    }
    expect(normalizeRepairPart(row)).not.toBeNull();
  });

  it.each([
    "Recopier et compléter.",
    "Recopier et compléter…",
    "Recopiez puis complétez le",
    "Recopier et compléter :",
    "Conjecturer que",
    "Conjecturer…",
    "Dresser le tableau de",
    "Simplifier.",
    "Simplifier :",
    "Simplifier l’expression suivante :",
    "Simplifier $3x +$.",
    "Simplifier \\(x +\\).",
    "Simplify the",
    "Copie y complete.",
    "Simplificar la expresión de",
    "Conjecturer est une activité courante.",
    "Dresser le tableau de variations permet de comparer les valeurs.",
    "Recopier et compléter une phrase est un exercice fréquent.",
    "Simplifier une expression est une compétence.",
    "Simplifier cette fraction est possible.",
    "Copy of Figure 3.",
    "On peut simplifier cette expression.",
    "El alumno puede simplificar la fracción.",
    "La consigne était de recopier et compléter le tableau.",
    "Vrai ou faux ?",
    "Vrai ou faux : la suite est",
    "Vrai ou faux : la proposition suivante.",
    "Vrai ou faux : énoncé de la question.",
    "Vrai ou faux : = 3.",
    "¿Verdadero o falso?",
    "True or false: $2x =$.",
    "Vrai ou faux est le nom d’un jeu.",
  ])("rejects narrative and incomplete instructions: %s", task => {
    const row = { question_number: "2a", marks: 2, task, correct_answer: "Synthetic key" };
    expect(hasAssessedTask(task)).toBe(false);
    expect(validateQuestionCandidates([row]).defects).toContainEqual(expect.objectContaining({ code: "missing_task" }));
    expect(normalizeRepairPart(row)).toBeNull();
  });

  it("preserves the independent resource and answer checks", () => {
    const result = validateQuestionCandidates([{
      question_number: "2a", marks: 2, task: "Recopier et compléter le tableau.", requires_resource: true,
    }]);
    expect(result.defects.map(d => d.code)).toEqual(["missing_answer", "missing_required_resource"]);
  });

  it("accepts a true/false proposition split across displayed context and task", () => {
    const row = { question_number: "1(b)", question_type: "mcq", marks: 1,
      context: "Le nombre 11 est premier.", task: "Vrai ou faux ?", correct_answer: "Vrai", options: ["Vrai", "Faux"] };
    expect(validateQuestionCandidates([row], {binaryRepair: true}).ok).toBe(true);
    expect(normalizeRepairPart(row)?.questionText).toContain(row.context);
    for (const context of ["", "La suite est", "La proposition suivante.", "Énoncé de la question."]) {
      expect(validateQuestionCandidates([{ ...row, context }], {binaryRepair: true}).defects)
        .toContainEqual(expect.objectContaining({code: "missing_task"}));
      expect(normalizeRepairPart({ ...row, context })).toBeNull();
    }
    expect(validateQuestionCandidates([{ ...row, task: "Vrai ou faux : la suite est" }], {binaryRepair: true}).ok).toBe(false);
    expect(validateQuestionCandidates([row]).defects).toContainEqual(expect.objectContaining({code: "invalid_options"}));
  });
});
