// @vitest-environment node
import { expect, it } from "vitest";
import { mixedFrenchPaper } from "./international-french-fixture";
import { runMarker } from "./marking-runtime-fixture";

it.each([
  ["numeric_entry", "100", "1e2", 1],
  ["numeric_entry", "100", "100.5", 0],
  ["numeric_entry", "100", "100abc", 0],
  ["text_entry", ["iron", "Fe"], " Fe ", 1],
  ["text_entry", ["iron", "Fe"], "iron oxide", 0],
] as const)("scores only the saved practice answers for %s (%s vs %s)", async (tableType, expected, input, score) => {
  const { grades, requests } = await runMarker("grade-practice-question", {
    rows: [{
      question_text: "Complete both rows.", question_type: "table_grid", marks: 2,
      correct_answer: JSON.stringify({ table_data: { tableType }, correctInputs: { r1: { 0: expected }, r2: { 0: "50" } } }),
      answer: JSON.stringify({ _type: "table_grid", version: 2, inputs: { r1: { 1: input } } }),
    }],
  });
  expect(grades[0]).toMatchObject({ score, is_correct: false });
  expect(requests).toHaveLength(0);
});

const tick = {
  question_type: "table_grid", marks: 1, question_text: "Tick the cells.",
  correct_answer: JSON.stringify({ correctAnswers: { row: [1, 2] } }),
  answer: JSON.stringify({ _type: "table_grid", answers: { row: [1, 1] } }),
};
it("deduplicates repeated ticks and preserves keyed legacy Markdown grids", async () => {
  const { grades, requests } = await runMarker("submit-exam", {
    rows: [
      tick,
      { ...tick, question_type: "short_answer", question_text: "Tick each match.\n| Item | A | B | C |\n| row | | | |" },
      { ...tick, question_text: "Tick once.\n| Item | True | False |\n| row | | |",
        correct_answer: JSON.stringify({ correctAnswers: { row: [1] } }),
        answer: JSON.stringify({ _type: "table_grid", answers: { row: [1, 2] } }) },
    ],
  });
  expect(grades.map(g => g.score)).toEqual([0.5, 0.5, 0]);
  expect(grades[0].feedback).toContain("0/1");
  expect(requests).toHaveLength(0);
});

it("a forged grid draft cannot change the marking contract on a written question", async () => {
  const { grades, requests } = await runMarker("submit-exam", {
    rows: [{ ...tick, question_type: "short_answer", question_text: "Explain the difference." }],
    grade: () => ({ score: 0, isCorrect: false, feedback: "No explanation provided." }),
  });
  expect(grades[0].score).toBe(0);
  expect(requests[0].messages[1].content).toContain("studentWork");
});

it("does not finalise a malformed AI fallback on a grid without a key", async () => {
  const { grades, requests, response } = await runMarker("submit-exam", {
    rows: [{ ...tick, correct_answer: null }],
    grade: () => ({ score: -1, isCorrect: false, feedback: "Wrong." }),
  });
  expect(requests).toHaveLength(1);
  expect(response.ok).toBe(false);
  expect(grades).toHaveLength(0);
});

it("provides only earlier work within the same parent for allowed follow-through", async () => {
  const base = { root_question_number: "2", marks: 2, question_text: "Calculate the rate.", correct_answer: "12" };
  const { requests, grades } = await runMarker("submit-exam", {
    rows: [
      { ...base, question_number: "1", root_question_number: "1", answer: "unrelated" },
      { ...base, question_number: "2(a)", answer: "prior result" },
      { ...base, question_number: "2(b)", question_text: "Using your answer to part (a), find the time.",
        correct_answer: "3. Allow ECF for a consistent method.", answer: "my substitution" },
      { ...base, question_number: "2(c)", answer: "later result" },
    ],
    grade: () => ({ score: 1, isCorrect: false, feedback: "Valid substitution." }),
  });
  expect(grades).toHaveLength(4);
  const prompt = requests.find(r => r.messages[1].content.includes("my substitution")).messages[1].content;
  expect(prompt).toContain("prior result");
  expect(prompt).not.toMatch(/later result|unrelated/);
  expect(requests.filter(r => r.messages[1].content.includes("Earlier student work"))).toHaveLength(1);
});

it("checks the practice headline against a separately saved worked solution", async () => {
  const { requests, grades } = await runMarker("grade-practice-question", {
    rows: [{ question_text: "Calculate the exact surface area.", correct_answer: "310 pi", marks: 4,
      worked_solution: "Total = 90π + 24π√73\nM3 A1", answer: "90π + 24π√73" }],
    grade: () => ({ score: 4, is_correct: true, feedback: "Correct.", method_marks: 3, accuracy_marks: 1 }),
  });
  expect(requests[0].messages[1].content).toContain("90π + 24π√73");
  expect(grades[0].feedback).toMatch(/^⚠ \[Examly\]/);
  expect(grades[0].feedback).toContain("Method: 3/3");
});

it("respects saved binary and four-option practice contracts without calling a model", async () => {
  const { rows, snapshot } = await mixedFrenchPaper();
  for (const [index, answer, score] of [[0, "B", 1], [1, "Vrai", 1], [1, "Vrai et Faux", 0]] as const) {
    const { requests, grades, response } = await runMarker("grade-practice-question", {
      context: snapshot, rows: [{ ...rows[index], answer }],
    });
    expect(requests).toHaveLength(0);
    expect(response.status, await response.text()).toBe(200);
    expect(grades[0]).toMatchObject({ score, is_correct: score === 1 });
  }
});

it('uses header indices for both formats of full-exam tick tables', async () => {
  const row = {...tick, correct_answer: JSON.stringify({correctAnswers:{row:[1]}}),
    question_text:'Tick once.\n| Item | True | False |\n| row | | |'};
  const {grades,requests}=await runMarker('submit-exam',{rows:[
    {...row,answer:JSON.stringify({_type:'table_grid',answers:{row:[1]}})},
    {...row,answer:JSON.stringify({_type:'table_grid',version:2,cells:{row:{2:true}}})},
  ]});
  expect(grades.map(g=>g.score)).toEqual([1,0]);
  expect(requests).toHaveLength(0);
});

it('uses only authentic criteria and reconciled awards in the existing grade call',async()=>{
  const row={question_text:'Describe osmosis in a plant cell.',marks:3,answer:'Water enters.',
    correct_answer:'Water enters (2). Cell becomes turgid (1).'};
  const {grades,requests}=await runMarker('submit-exam',{rows:[row,row,row,row],subject:'Biology',
    grade:(_req,i)=>({score:1,isCorrect:false,feedback:'Water enters.',pointAwards:[[1,0],[1,1],[0.5,0.5],['1',0]][i]})});
  expect(requests).toHaveLength(4);
  expect(requests[0].tools[0].function.parameters.required).toContain('pointAwards');
  expect(grades[0]).toMatchObject({score:1,feedback:'Water enters.',mark_points:[
    {text:'Water enters',worth:2,earned:1},{text:'Cell becomes turgid',worth:1,earned:0},
  ]});
  for(const grade of grades.slice(1)) {
    expect(grade).not.toHaveProperty('mark_points');
    expect(grade).toMatchObject({score:1,feedback:'Water enters.'});
  }
});
