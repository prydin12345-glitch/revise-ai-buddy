// @vitest-environment node
import { expect, it } from 'vitest';
import { analyseGroupRepair, taskOnlyContext } from '../functions/_shared/prepare-group-repair';
import { hasCompetingInstructions } from '../functions/_shared/question-contract-validator';

const context = 'The two curves are plotted for 0 ≤ x ≤ 7.';
const old = 'By drawing an appropriate straight line on the graph or using an algebraic method, determine the solutions to the equation x² − 7x + 5 = 0.';
const task = 'Estimate the solutions to the equation x² − 7x + 5 = 0 from the graph.';
const part = {
  question_number: '14(b)', marks: 3, question_type: 'short_answer',
  question_text: context + '\n\n' + old,
  diagram_config: { type: 'line_chart', xAxisLabel: 'x', yAxisLabel: 'y', datasets: [
    { label: 'y = x^2 - 6x + 2', data: [0,1,2,3,4,5,6,7].map(x => ({ x, y: x*x - 6*x + 2 })) },
    { label: 'y = x - 3', data: [{x: 0, y: -3}, {x: 7, y: 4}] },
  ] },
};
const repair = (row: typeof part, instruction = task) => analyseGroupRepair([row], [
  { question_number: row.question_number, task: instruction, correct_answer: 'x ≈ 0.81 and x ≈ 6.19' },
], { subject: 'Mathematics' }, new Set(), new Set([row.question_number]), 'task_only');

it('replaces an isolated command idempotently and keeps the graph, marks and givens', () => {
  let row = part;
  for (let i=0; i<2; i++) {
    const result = repair(row);
    expect(result.diagnostics).toEqual([]);
    row = result.replacements[row.question_number];
    expect(row).toMatchObject({ ...part, question_text: context + '\n\n' + task });
  }
  expect(repair(row, task.replace('7x','8x')).diagnostics[0].code).toBe('source_changed');
});

it('escalates fused context and commands, and refuses duplicate or incompatible methods', () => {
  expect(taskOnlyContext(context + ' ' + old)).toBeNull();
  expect(repair({...part, question_text: context + ' ' + old}).diagnostics[0].code).toBe('ambiguous_task');
  expect(hasCompetingInstructions(old + '\nBy drawing an appropriate straight line on the graph, find estimates for the solutions to the equation x² − 7x + 5 = 0.')).toBe(true);
  expect(hasCompetingInstructions(task + '\n' + task)).toBe(true);
  expect(hasCompetingInstructions('Estimate the roots from the graph. Hence explain why the model is unreliable.')).toBe(false);
});

it('uses the existing practice retry limit instead of fabricating a missing graph', async () => {
  const { alevelSnapshot } = await import('./aqa-alevel-fixtures');
  const { practice } = await import('./aqa-alevel-runtime');
  const questions = ['The graph shows a concentration curve. Calculate the maximum concentration.', 'Explain the function of a control.']
    .map((question_text,i)=>({question_number:String(i+1),question_text,question_type:'short_answer',marks:1,
      subtopic:'Cells',difficulty_level:'easy',correct_answer:i ? 'For comparison.' : '4 units.'}));
  const result = await practice('generate-practice-questions',false,false,'paper_1',{
    snapshot:alevelSnapshot('short_practice'),questions,topics:['Cells'],
  });
  const calls = result.calls.filter(c=>c.tools);
  expect(calls).toHaveLength(3);
  expect(JSON.stringify(calls[1])).toContain('No matching visible resource');
  expect(result.writes.some(w=>w.table==='practice_questions' && w.op==='insert')).toBe(false);
});
