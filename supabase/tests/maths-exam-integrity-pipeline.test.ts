// @vitest-environment node
import { expect, it } from 'vitest';
import { boundaryHandler, extract } from './aqa-alevel-runtime';
import { ownerEvidence, templateFixture } from './profile-builder-fixtures';
import { prepareProfileSave } from '../functions/_shared/profile-builder-service';
import { evidenceFingerprint } from '../functions/_shared/profile-evidence';
import { checksum, compileTemplate } from '../functions/_shared/profile-template';
import { snapshotTemplate } from '../functions/_shared/profile-template-context';

const givens = 'The positions of two particles at time $t$ are $p=(10-3t,5-5t)$ and $q=(0,0)$.';
const distance = (linear: number) => `Show that the squared distance between the particles is $d^2=34t^2-${linear}t+125$.`;
const followUp = 'Hence find the time when the squared distance is smallest.';

async function mathsFixture(topic = 'Vectors', graph = false) {
  const template = templateFixture();
  template.mode = 'full_mock';
  template.identity = { country: 'GB', educationSystem: 'UK', stage: 'Secondary', qualification: 'A-level',
    subject: 'Mathematics', organisation: 'Pearson Edexcel', course: '9MA0', component: '9MA0/02',
    specificationVersion: 'Issue 4', tier: 'not_tiered' };
  template.topics = [topic];
  template.sections[0].groups[0].parts.forEach((part, i) => { part.topic = topic; part.resource = graph && i === 1 ? 'graph' : 'none'; });
  const evidence = await ownerEvidence();
  evidence.identity = template.identity;
  evidence.facts.topics = template.topics;
  const document = evidence.documents[0];
  const location = document.locations[0];
  location.text = location.text.replace('BIO101 Final.', 'Pearson Edexcel A-level Mathematics 9MA0/02.').replace('Cells and Enzymes', topic);
  document.checksum = await checksum(location.text);
  document.version = template.identity.specificationVersion;
  evidence.claims.find(claim => claim.field === 'topics')!.quote = topic;
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1,
    origin: 'source_backed_ai', template, evidence, evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null, profileSettings: null }, template);
  const plan = compileTemplate(template);
  const rows = plan.parts.map((part, index) => ({ question_number: part.questionNumber,
    parent_question_number: part.parentId, root_question_number: part.parentId,
    marks: part.marks, topic_tag: part.topic, question_type: 'short_answer', has_math: true,
    context: index ? '' : givens, task: index ? followUp : distance(90),
    question_text: index ? followUp : `${givens}\n\n${distance(90)}`,
    correct_answer: index ? '$t=45/34$.' : 'Square both components and add to obtain $34t^2-90t+125$.',
  }));
  const snapshot = { context_version: 2, resolved_by: 'server', profile_id: 'maths-profile',
    subject_name: 'Mathematics', exam_board: 'Pearson Edexcel', educational_tier: 'A-level', assessment_tier: 'not_tiered',
    course_id: plan.courseId, paper_id: plan.paperId, component_code: '9MA0/02', paper_contract: null,
    profile_template: snapshotTemplate({ ...saved.settings, profile_template: saved.context }) };
  return { rows, snapshot, subject: 'Mathematics' };
}

it('recomputes vector givens before publishing and uses one complete group repair', async () => {
  const fixture = await mathsFixture();
  const prior = await boundaryHandler('publish-exam', fixture.rows, 'full_mock', 'paper_2', fixture.snapshot);
  const blocked = await prior.run({ draftId: 'exam' });
  expect(blocked.status).toBe(422);
  expect(await blocked.json()).toMatchObject({ defects: [expect.objectContaining({
    code: 'invalid_calculation', detail: expect.stringContaining('-110'),
  })] });
  expect(prior.writes.some(write => write.table === 'exam_questions' || write.table === 'commit_generated_responses')).toBe(false);

  const result = await extract({ repair: (_request, questions) => ({ parts: questions.map((row, index) => ({
    question_number: row.question_number, context: index ? '' : givens, task: index ? followUp : distance(110),
    correct_answer: index ? '$t=55/34$.' : 'Square both components and add to obtain $34t^2-110t+125$.',
  })) }) }, 'full_mock', 'paper_2', fixture);
  expect(String(result.error ?? '')).toBe('');
  expect(result.exam.extraction_status).toBe('completed');
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(1);
  expect(result.drafts[0].question_text).toContain('34t^2-110t+125');
  expect(result.drafts[1].correct_answer).toContain('55/34');
  expect(result.drafts.reduce((sum, row) => sum + row.marks, 0)).toBe(6);
  const publication = await boundaryHandler('publish-exam', result.drafts, 'full_mock', 'paper_2', fixture.snapshot);
  expect((await publication.run({ draftId: 'exam' })).status).toBe(200);
});

it('rejects a natural-log step with the original prefactor as its intercept', async () => {
  const { rows, snapshot } = await mathsFixture('Exponentials and logarithms');
  rows[0] = { ...rows[0], context: 'The model is $C=80e^{-0.25t}$.',
    task: String.raw`Show that $\ln C=80-0.25t$.`,
    question_text: String.raw`The model is $C=80e^{-0.25t}$. Show that $\ln C=80-0.25t$.`,
    correct_answer: String.raw`$\ln C=80-0.25t$`,
  };
  rows[1] = { ...rows[1], question_text: 'State the gradient of the linear model.',
    task: 'State the gradient of the linear model.', correct_answer: 'The gradient is −0.25.' };
  const prior = await boundaryHandler('publish-exam', rows, 'full_mock', 'paper_2', snapshot);
  const blocked = await prior.run({ draftId: 'exam' });
  expect(blocked.status).toBe(422);
  expect(await blocked.json()).toMatchObject({ defects: [expect.objectContaining({
    code: 'invalid_calculation', detail: expect.stringContaining('natural-log equation'),
  })] });
});

it('repairs a phantom diagram and truncated comparison graph as one linked group, then checks the stored paper again', async () => {
  const fixture = await mathsFixture('Graphs', true);
  const dataset = (end: number) => ({
    label: 'y = x^2 - 6x + 2', data: Array.from({ length: end + 1 }, (_, x) => ({ x, y: x*x - 6*x + 2 })),
  });
  const chart = { type: 'line_chart', xAxisLabel: 'x', yAxisLabel: 'y', datasets: [dataset(6)] };
  const full = { ...chart, datasets: [dataset(7), { label: 'y = x - 3', data: [{ x: 0, y: -3 }, { x: 7, y: 4 }] }] };
  const first = { context: 'A straight line has equation y = x - 3.', task: 'State its gradient.', correct_answer: 'The gradient is 1.' };
  const next = { context: 'The graph plots the curve and the line from part (a).',
    task: 'Use the graph to estimate the solutions of x² − 7x + 5 = 0.', correct_answer: 'x ≈ 0.81 and x ≈ 6.19.', diagram_config: full };
  for (const [i, row] of fixture.rows.entries()) {
    const context = i ? 'A graph of y = x² − 6x + 2 is plotted for 0 ≤ x ≤ 6.' : 'The diagram represents a straight line y = x - 3.';
    const task = i ? 'By drawing an appropriate straight line on the graph, find estimates for the solutions to the equation x² − 7x + 5 = 0.' : first.task;
    Object.assign(row, { context, task, question_text: context + '\n\n' + task, diagram_config: i ? chart : null, correct_answer: i ? next.correct_answer : first.correct_answer });
  }
  const result = await extract({ repair: (_request, rows) => ({ parts: rows.map((row, i) => ({
    question_number: row.question_number, ...(i ? next : first),
  })) }) }, 'full_mock', 'paper_2', fixture);
  expect(String(result.error ?? '')).toBe('');
  expect(result.generationCalls).toHaveLength(1);
  expect(result.repairCalls).toHaveLength(1);
  expect(result.drafts.map(q => q.marks)).toEqual(fixture.rows.map(q => q.marks));
  expect(result.drafts[0].question_text).not.toContain('diagram');
  expect(result.drafts[1].question_text).not.toContain('drawing');
  expect(result.drafts[1].diagram_config.datasets).toEqual(full.datasets);
  for (const [index, defect] of [['valid', {}], ['edited', { diagram_config: chart }]] as const) {
    const rows = result.drafts.map((row, i) => i ? { ...row, ...defect } : row);
    const publication = await boundaryHandler('publish-exam', rows, 'full_mock', 'paper_2', fixture.snapshot);
    const response = await publication.run({ draftId: 'exam' });
    expect(response.status, JSON.stringify(await response.json())).toBe(index === 'valid' ? 200 : 422);
    if (index === 'edited') expect(publication.writes.some(write => write.table === 'exam_questions' || write.table === 'commit_generated_responses')).toBe(false);
  }
});
