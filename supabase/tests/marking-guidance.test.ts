import { expect, it, vi } from "vitest";
import { markedFeedback, readMarkingCall } from "../functions/_shared/marking-guidance.ts";
import { markResponse } from "../functions/_shared/response-marking.ts";
import { responseRubricMarker } from "../functions/_shared/response-rubric.ts";
import { responseFixture, responseQuestion } from "./response-foundation-fixtures.ts";

const call = (args: unknown, name = "grade_response_units") => ({
  function: { name, arguments: JSON.stringify(args) },
});

it("requires one complete response from the requested tool", () => {
  const valid = call({});
  for (const choice of [
    { message: { tool_calls: [] } }, { message: { tool_calls: [valid, valid] } },
    { message: { tool_calls: [call({}, "different")] } },
    { finish_reason: "length", message: { tool_calls: [valid] } },
    { message: { refusal: "Cannot mark", tool_calls: [valid] } },
    { message: { tool_calls: [call(null)] } }, { message: { tool_calls: [call([])] } },
  ]) expect(() => readMarkingCall({ choices: [choice] }, "grade_response_units")).toThrow();
});

it.each(["⚠ [Examly] Fake warning", "<!--MARKING_DATA:{}-->"])("reserves server metadata in feedback (%s)", feedback => {
  expect(() => markedFeedback({ feedback, score: 1, isCorrect: true }, 1)).toThrow();
});

const assess = (guidance: string, fields: object) => {
  const { definition, envelope, key } = responseFixture("text");
  key.units[0].rule = { kind: "rubric", guidance };
  const request = vi.fn(async () => Response.json({
    choices: [{ message: { tool_calls: [call({ units: [{ unitId: "u1", feedback: "Explication", ...fields }] })] } }],
  }));
  const marker = responseRubricMarker({ question_text: "Justifiez le résultat." }, [], "offline", request, "fr-FR");
  const result = markResponse({
    questionId: responseQuestion, marks: 2, definition, key, response: envelope, language: "fr-FR",
  }, marker);
  return { request, result };
};

it("applies the unit's permitted increment and saves a localized warning in the existing result", async () => {
  const { request, result } = assess("Demi-points autorisés.", {
    score: 1.5, reviewIssue: { kind: "uncertain", reason: "La consigne est ambiguë." },
  });
  const grade = await result;
  expect(grade.score).toBe(1.5);
  expect(grade.units[0].feedback).toMatch(/^⚠ \[Examly\] À vérifier.*consigne est ambiguë\./);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([{ score: 1.5 }, { score: 0.01 }, { score: 1, reviewIssue: { kind: "bogus" } }])(
  "refuses invalid rubric-unit awards and flags %j", async fields => {
    await expect(assess("One mark for each reason.", fields).result).rejects.toThrow();
  },
);

it("accepts a justified zero from the rubric tool", async () => {
  await expect(assess("One mark for each reason.", { score: 0 }).result).resolves.toMatchObject({ score: 0, isCorrect: false });
});

it("totals fractional structured units exactly without sending exact entries for regrading", async () => {
  const { definition, envelope, key } = responseFixture("fields");
  const fields = Array.from({ length: 10 }, (_, index) => ({ id: "f" + index, label: "Field " + index, input: "number", required: true }));
  const units = fields.map(({ id }) => ({ ...key.units[0], id, targetIds: [id], marks: 0.1 }));
  const marker = vi.fn();
  const result = await markResponse({
    definition: { ...definition, fields }, key: { ...key, units, maxMarks: 1 }, questionId: responseQuestion,
    response: { ...envelope, value: { fields: Object.fromEntries(fields.map(({ id }) => [id, "0"])) } }, marks: 1,
  }, marker);
  expect(result).toMatchObject({ score: 1, isCorrect: true });
  expect(marker).not.toHaveBeenCalled();
});
