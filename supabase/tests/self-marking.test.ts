// @vitest-environment node
import { describe, expect, it } from "vitest";
import { selfPolicy, validateSelfMarks } from "../functions/_shared/self-marking";
import { equation, joinAnswer, MIXED_FORMAT } from "../functions/_shared/math-response";
import { emptyResponse } from "../functions/_shared/response-marking";
import { responseFixture, responseQuestion } from "./response-foundation-fixtures";

const q = { id: responseQuestion, marks: 3, question_number: "1" };
const saved = { answer_text: "Partial working" };

describe("self-marking eligibility", () => {
  it("uses the saved marking increment, never the student's proposed precision", () => {
    const whole = selfPolicy(q, saved);
    const half = selfPolicy({...q, correct_answer:"Half marks are permitted."}, saved);
    const award = { [q.id]:1.5 };
    expect(() => validateSelfMarks(award, [whole], true)).toThrow();
    expect(validateSelfMarks(award, [half], true)).toEqual(award);
    for (const bad of [1.25, 1.5001, 3.5, -1, NaN, Infinity, "1"]) {
      expect(() => validateSelfMarks({[q.id]:bad}, [half], true)).toThrow();
    }
  });

  it("does not give credit for empty maths templates or ignore legitimate partial work", () => {
    const calc = (x:string) => selfPolicy(q, {answer_text:joinAnswer(equation(x), ""), answer_format:MIXED_FORMAT});
    const empty = calc(String.raw`\frac{\placeholder{}}{\placeholder{}}`);
    expect(empty.answerPresent).toBe(false);
    expect(() => validateSelfMarks({[q.id]:1}, [empty], true)).toThrow();
    expect(calc(String.raw`\frac{2}{\placeholder{}}`).answerPresent).toBe(true);
    expect(selfPolicy(q, {answer_text:"", answer_latex:"x^2", answer_format:"latex"}).answerPresent).toBe(true);
  });

  it.each([
    ["drawing:", false], ["drawing:data:image/png;base64,abc", true],
    [JSON.stringify({_type:"table_grid", answers:{"0":[]}}), false],
    [JSON.stringify({_type:"table_grid", answers:{"0":[0]}}), true],
    [JSON.stringify({_type:"graph_plotting", points:[]}), false],
    [JSON.stringify({_type:"graph_plotting", points:[{x:0, y:0}]}), true],
    [JSON.stringify({_type:"graph_interpretation", answers:{claim:false}}), true],
  ] as const)("reads stored response %s", (text, present) => {
    expect(selfPolicy(q, {answer_text:text}).answerPresent).toBe(present);
  });

  it("uses contract completeness to distinguish an empty grid from filled cells", () => {
    const f = responseFixture("grid");
    const check = (v:unknown) => selfPolicy({...q,marks:2}, {answer_text:JSON.stringify(v)}, f);
    expect(check(emptyResponse(f.definition, q.id)).answerPresent).toBe(false);
    expect(check(f.envelope).answerPresent).toBe(true);
  });

  it("allows partial saves and requires every applicable mark exactly once on finish", () => {
    const p = selfPolicy(q, saved);
    expect(validateSelfMarks({}, [p], false)).toEqual({});
    expect(() => validateSelfMarks({}, [p], true)).toThrow();
    expect(() => validateSelfMarks({other:0}, [p], false)).toThrow();
    const awards = {[q.id]:1, __language:1};
    expect(() => validateSelfMarks(awards, [p], true, {marks:2,written:false})).toThrow();
    expect(validateSelfMarks(awards, [p], true, {marks:2,written:true})).toEqual(awards);
  });
});
