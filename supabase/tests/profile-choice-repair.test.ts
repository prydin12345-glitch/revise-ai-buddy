// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { achievablePlanMarks, printedPlanMarks, type PaperPlan } from '../functions/_shared/paper-contract-types';
import { guidedStimulusInstructions, guidedStimulusPaperIssues, planGuidedStimulus, type GuidedStimulus } from '../functions/_shared/guided-stimulus';
import { buildQuestionRepairPrompt, requestQuestionRepair, type RepairRequest } from '../functions/_shared/question-repair';
import { validateQuestionCandidates } from '../functions/_shared/question-contract-validator';

const scope = { subject: 'History', examBoard: 'AQA', educationalLevel: 'A-level' };
const tasks = [
  'Using your understanding of the historical context, assess how convincing the arguments in Booklet Extract A, Booklet Extract B and Booklet Extract C are about the survival of the Crusader states.',
  'Assess the significance of religious devotion in the development of crusading from 1071 to 1099.',
  'Evaluate the impact of trade on the economy of the Crusader states between 1099 and 1149.',
  'Assess the extent of political change in the eastern Mediterranean between 1149 and 1204.',
];
const plan: PaperPlan = {
  courseId: 'profile_template:7042', paperId: '1A', label: 'History', mode: 'full_mock',
  tier: 'not_tiered', contractVersion: 1, totalMarks: 80, durationMinutes: 150, parentCount: 4, partCount: 4,
  choiceSections: [{ id: 'b', title: 'Section B', answerCount: 2, parentIds: ['2', '3', '4'] }],
  parts: tasks.map((_, index) => ({
    questionNumber: String(index + 1), parentId: String(index + 1), partId: 'part-' + index,
    topic: 'The Age of the Crusades', responseType: 'long_form', marks: index ? 25 : 30,
    demand: index ? 'AO1' : 'AO3', resource: index ? 'none' : 'passage',
    ...(index ? { assessmentRule: { minimumYears: 20, excludeSingleEvent: true } }
      : { passageCount: 3, assessmentRule: { taskFamily: 'interpretation_evaluation' as const } }),
  })),
};
const rows = plan.parts.map((part, i) => ({
  question_number: part.questionNumber, root_question_number: part.parentId, question_type: 'long_form', diagram_config: null,
  marks: part.marks, topic_tag: part.topic, question_text: tasks[i], correct_answer: 'Consider alternative explanations and reach a supported judgement.',
}));
const booklet: GuidedStimulus[] = planGuidedStimulus(plan).map((slot, i) => ({
  stimulusVersion: 1, stimulusScope: slot.scope, stimulusPartIds: slot.partIds,
  displayLabel: slot.displayLabel, figureNumber: String(i + 1), type: 'text_extract',
  title: 'Interpretation ' + (i + 1), sourceLine: 'Original practice extract written for Examly',
  paragraphs: ['An interpretation of the role of ' + ['trade', 'government', 'religion'][i] + ' in the region.'],
}));

function requestFor(index: number, mode: RepairRequest['mode']): RepairRequest {
  const part = plan.parts[index];
  return {
    subject: scope.subject, scope, plan, mode, targetNumbers: new Set([part.questionNumber]),
    group: [{ ...rows[index], question_text: 'The Crusader states faced a variety of pressures.' }],
    defects: mode === 'task_only' ? 'missing_task' : 'missing_answer',
    sharedStimulus: guidedStimulusInstructions(booklet, [part]),
  };
}

function replyFor(index: number, task = tasks[index]) {
  const { question_number, correct_answer } = rows[index];
  const reply = { parts: [{ question_number, task, correct_answer }] };
  return vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
}

it.each([
  [0, 'full_group'], [0, 'task_only'], [1, 'full_group'], [1, 'task_only'],
] as const)('repairs part %i in %s mode without requiring the other choices or a local booklet', async (index, mode) => {
  const input = requestFor(index, mode);
  const { question_number } = rows[index];
  const mock = replyFor(index);
  const result = await requestQuestionRepair(input, 'offline-test', mock);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(result.diagnostics).toEqual([]);
  expect(Object.keys(result.replacements)).toEqual([question_number]);
  expect(result.replacements[question_number].diagram_config).toBeNull();
  const merged = rows.map(row => result.replacements[row.question_number] ?? row);
  expect(guidedStimulusPaperIssues(booklet, plan, merged)).toEqual([]);
  expect(validateQuestionCandidates(merged, { plan, scope }).defects).toEqual([]);
  expect(validateQuestionCandidates(merged.slice(0, -1), { plan, scope }).ok).toBe(false);
  expect(printedPlanMarks(plan)).toBe(105);
  expect(achievablePlanMarks(plan)).toBe(80);
});

it.each(['full_group', 'task_only'] as const)('uses the saved booklet and scoped part rules in %s prompts', mode => {
  const compulsory = buildQuestionRepairPrompt(requestFor(0, mode));
  expect(compulsory).toContain('Booklet Extract C');
  expect(compulsory).toMatch(/how convincing/i);
  expect(compulsory).not.toMatch(/biology_comprehension|Store one coherent results table|at least 20 years/);
  const option = buildQuestionRepairPrompt(requestFor(1, mode));
  expect(option).toContain('at least 20 years');
  expect(option).not.toMatch(/how convincing|Booklet Extract A|Store one coherent results table/i);
});

it.each([
  [0, 'full_group', 'Assess the value of Booklet Extract A, Booklet Extract B and Booklet Extract C to an historian studying the Crusader states.'],
  [1, 'task_only', 'Assess the significance of religion between 1095 and 1099.'],
] as const)('blocks a replacement that still violates the rule for part %i', async (index, mode, task) => {
  const result = await requestQuestionRepair(requestFor(index, mode), 'offline-test', replyFor(index, task));
  expect(result.replacements).toEqual({});
  expect(result.diagnostics).toContainEqual(expect.objectContaining({
    code: 'assessment_rule_mismatch', partNumber: rows[index].question_number,
  }));
});

it('continues to require a planned local table even when a booklet is provided', async () => {
  const input = requestFor(0, 'full_group');
  input.plan = structuredClone(plan);
  input.plan.parts[0].resource = 'data_table';
  delete input.plan.parts[0].passageCount;
  const result = await requestQuestionRepair(input, 'offline-test', replyFor(0));
  expect(result.replacements).toEqual({});
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: 'missing_required_resource', partNumber: '1' }));
});
