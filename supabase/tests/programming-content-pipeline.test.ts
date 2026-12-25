// @vitest-environment node
import { expect, it } from "vitest";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import { frenchPaper, identity } from "./international-french-fixture";
import { removeAnswerLeaks } from "../functions/_shared/answer-leak-validator";
import { assembledModelText, normalizeGeneratedQuestion } from "../functions/_shared/model-question-normalization";
import { analyseGroupRepair } from "../functions/_shared/prepare-group-repair";
import { sanitiseQuestionText } from "../functions/_shared/plain-notation";
import { sanitiseFeedback } from "../functions/_shared/sanitise-feedback";
import { resolveQuestionResources } from "../functions/_shared/question-resources";
import { splitMultiPartQuestions } from "../functions/_shared/question-postprocessor";
import { scrubBrokenDiagramReferences } from "../functions/_shared/question-text-scrubber";
import { markSingleChoice } from "../functions/_shared/single-choice-marking";

const program = [
  "```python",
  "def somme(n):",
  "    total = 0",
  "    for k in range(n):",
  "        total += k**2",
  "    return total",
  "```",
].join("\n");
const context = "On considère la fonction suivante.";
const task = "Déterminer la valeur renvoyée par somme(3).";
const displayed = [context, program, task].join("\n\n");

it("retains a program in the complete stem through simulated French generation, draft storage and publication", async () => {
  const { rows, snapshot } = await frenchPaper();
  // Both structured fields are present but only the complete stem carries the program.
  Object.assign(rows[3], { context, task, question_text: displayed, correct_answer: "Le résultat vaut 5." });
  const result = await extract({}, "full_mock", "paper_1", { subject: identity.subject, rows, snapshot });
  expect(result.error).toBeFalsy();
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(0);
  expect(result.drafts[3].question_text).toBe(displayed);
  const handler = await boundaryHandler("publish-exam", result.drafts, "full_mock", "paper_1", snapshot, [], false, {
    status: "draft", subject_id: identity.subject,
  });
  const response = await handler.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(handler.writes.find(w => w.table === "exam_questions")!.value[3].question_text).toBe(displayed);
});

it("uses structured context over an incompatible program alias and keeps ordinary prose and notation intact", () => {
  expect(assembledModelText({ context: program, task, question_text: displayed.replace("k**2", "k**3") }))
    .toBe(program + "\n\n" + task);
  expect(assembledModelText({ context, task, question_text: displayed.replace(context, "Autre contexte.") }))
    .toBe(context + "\n\n" + task);
  const legacy = "def bits(x):\n\treturn x^2";
  const question = ["Area in m^2.", legacy, "Explain $x^2$."].join("\n\n");
  expect(sanitiseQuestionText(question)).toBe(question.replace("m^2", "m²"));
  expect(sanitiseFeedback(question)).toBe(question.replace("m^2", "m²").replace("$x^2$", "x^2"));
});

it("keeps literal escape sequences, operators, blank lines, and example tables through resource cleanup", () => {
  const markup = "<table><tr><th>A</th></tr><tr><td>3</td></tr></table>";
  const code = [
    "```javascript",
    "function render(x) {",
    '    const template = "' + markup + '";',
    '    const note = "[Table showing results] (Answer: abc) \\alpha";', "", "",
    "    return x^2;",
    "}",
    "```",
  ].join("\r\n");
  const question = { question_text: "[Table showing results]\n\n" + code + "\n\nExplain the function. (Answer: abc)",
    table_data: { headers: ["A"], rows: [[3]] } };
  const clean = resolveQuestionResources(question);
  expect(clean.issues).toEqual([]);
  question.question_text = clean.text;
  expect(question.question_text.trim()).toBe(code + "\n\nExplain the function. (Answer: abc)");
  expect(removeAnswerLeaks([question]).totalLeaksFixed).toBe(1);
  expect(sanitiseQuestionText(question.question_text).trim()).toBe(code + "\n\nExplain the function.");
  expect(sanitiseFeedback(code)).toBe(code);
  expect(scrubBrokenDiagramReferences("Refer to the diagram below.\n\n" + code)).toContain(code);
});

it("does not mistake function calls for subparts, and can still split genuine parts", () => {
  const code = "```rust\nfn program() {\n    f(a);\n    f(b);\n}\n```";
  const row = { question_number: "4", marks: 4, question_type: "short_answer", question_text: code };
  expect(splitMultiPartQuestions([row])).toEqual([row]);
  const parts = splitMultiPartQuestions([{...row, question_text: code + "\n\n(a) State the inputs. (b) Explain the output."}]);
  expect(parts.map(q => q.question_text)).toEqual([code + "\n\nState the inputs.", "Explain the output."]);
});

it("does not treat a changed indentation level as a harmless task-only repair", () => {
  const row = { question_number: "4(a)", marks: 3, question_type: "short_answer", question_text: program };
  const repair = (context: string) => analyseGroupRepair([row], [{ question_number: row.question_number,
    context, task, correct_answer: "Le résultat vaut 5." }], {}, new Set(), new Set([row.question_number]), "task_only");
  expect(repair(program).replacements["4(a)"].question_text).toBe(program + "\n\n" + task);
  expect(repair(program.replace("    return", "        return")).diagnostics[0].code).toBe("source_changed");
});

it("keeps one-mark choices differing by meaningful indentation distinct through marking", () => {
  const options = [program, program.replace("    return", "        return"), program.replace("k**2","k**3"), program.replace("k**2","k")];
  const row = normalizeGeneratedQuestion({question_type: "mcq", question_text: "Choose the function.", options, correct_answer: "B"});
  expect(row.correct_answer).toBe(options[1]);
  expect(markSingleChoice(row, options[0]).score).toBe(0);
  expect(markSingleChoice(row, options[1]).score).toBe(1);
});

import { hasAssessedTask, referencesResource, validateQuestionCandidates } from "../functions/_shared/question-contract-validator";
import { damagedProgram, splitProgrammingContent } from "../functions/_shared/programming-content";
it("does not interpret literal instructions or diagram labels in code as a question", () => {
  const code = "```text\nCalculate the total for Figure 1.\n```";
  expect(hasAssessedTask(code)).toBe(false);
  expect(referencesResource(code)).toBe(false);
  expect(hasAssessedTask(code+"\nExplain the output.")).toBe(true);
});
it("requests existing repair for unmistakably broken programs without guessing missing lines", () => {
  for (const broken of ["def somme(n): x = 0 for i in range(n): x += i return x", "def f(x):\nreturn x", "```rust\nfn test() {}"]) {
    const result = validateQuestionCandidates([{ question_number:"4(a)", marks:2, question_text:broken+"\nExplain the function.", correct_answer:"Private." }]);
    expect(result.defects.map(d=>d.code)).toContain("damaged_code");
  }
  for (const valid of [program, "def f(x): return x", "Debug this indentation error:\ndef f(x):\nreturn x", "function f(a) { return a; }"]) {
    expect(damagedProgram(valid)).toBe(false);
  }
});
it("does not turn adjacent expressions and indented prose into a program", () => {
  const text = "Given the function f(x)\nf(x) = x^2\ng(x) = x + 3\n\n    Explain its domain.";
  expect(splitProgrammingContent(text)).toEqual([{kind:"text",text}]);
  const intro = "For a function defined by:\nf(x) = x^2\n    calculate f(3).";
  expect(splitProgrammingContent(intro)).toEqual([{kind:"text",text:intro}]);
  const program = "def transform(x, power=2):\n    return x**power";
  expect(splitProgrammingContent(program)).toMatchObject([{kind:"code",text:program}]);
});

it("accepts a program inside the practice tool JSON on the first attempt and keeps plot() as code", async () => {
  const { alevelSnapshot } = await import("./aqa-alevel-fixtures");
  const { practice } = await import("./aqa-alevel-runtime");
  const code = "```r\nplot(x)\nprint(x)\n```";
  const questions = ["State what the following program prints.\n" + code, "State the purpose of a control."].map((text,i) => ({
    question_number: String(i+1), question_text: text, question_type:"short_answer", marks:1,
    subtopic:"Cells", difficulty_level:"easy", correct_answer:i ? "A comparison." : "The vector x.",
  }));
  const result = await practice("generate-practice-questions",false,false,"paper_1",{
    snapshot:alevelSnapshot("short_practice"),questions,topics:["Cells"],
  });
  expect(result.set.extraction_status,JSON.stringify(result.errors)).toBe("completed");
  expect(result.calls.filter(c=>c.tools)).toHaveLength(1);
  const stored = result.writes.find(w=>w.table==="practice_questions" && w.op==="insert").value;
  expect(stored[0].question_text).toContain(code);
  expect(stored[0].question_type).toBe("short_answer");
});
