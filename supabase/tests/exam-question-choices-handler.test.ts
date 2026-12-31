// @vitest-environment node
import { beforeAll, expect, it } from 'vitest';
import { build } from 'esbuild';
import vm from 'node:vm';
import { compileTemplate, type ProfileTemplate } from '../functions/_shared/profile-template';
import { responseParent as exam, responseUser as user } from './response-foundation-fixtures';
import { templateFixture } from './profile-builder-fixtures';
import { frenchPaper, mixedFrenchPaper } from './international-french-fixture';

const template = templateFixture();
template.mode = 'custom';
template.identity = {
  country: 'GB', educationSystem: 'UK', stage: 'Secondary', qualification: 'A-level',
  subject: 'History', organisation: 'AQA', course: '7042', component: '1E',
  specificationVersion: '1.6', tier: 'not_tiered',
};
template.topics = ['Absolutism'];
template.calculator = 'unknown';
template.marks = 80;
template.durationMinutes = 150;
const parts = (root: number, marks: number[]): ProfileTemplate['sections'][number]['groups'][number] => ({
  id: `group-${root}`,
  parts: marks.map((mark, index) => ({
    id: `part-${root}-${index}`, topic: 'Absolutism', marks: mark, response: 'long_form', demand: 'AO2', resource: 'none',
  })),
});
template.sections = [
  { id: 'section-a', title: 'Section A', groups: [parts(1, [30])] },
  { id: 'section-b', title: 'Section B', answerCount: 2, groups: [parts(2, [10, 15]), parts(3, [25]), parts(4, [25])] },
];
const plan = compileTemplate(template);
const questionRows = (paper: ReturnType<typeof compileTemplate>) => paper.parts.map(part => ({
  id: part.partId, exam_id: exam, root_question_number: part.parentId, question_number: part.questionNumber,
  question_text: `Evaluate the distinct evidence for Question ${part.questionNumber}.`, marks: part.marks,
  question_type: 'long_form', correct_answer: 'Award marks against the supported interpretation.',
}));
const questions = questionRows(plan);
const names = ['question-response', 'get-exam-questions', 'submit-exam', 'generate-student-pdf'] as const;
const modules = new Map<string, string>();
beforeAll(async () => {
  await Promise.all(names.map(async (name) => {
    const built = await build({
      entryPoints: [`supabase/functions/${name}/index.ts`], bundle: true, write: false, platform: 'node', format: 'cjs',
      plugins: [{ name: 'runtime', setup(bundle) {
        bundle.onResolve({filter:/^https:\/\//}, request => ({ path: request.path, namespace: 'runtime' }));
        bundle.onLoad({filter:/.*/,namespace:'runtime'}, request => ({ loader:'js', contents:
          request.path.includes('supabase-js') ? 'export const createClient=()=>globalThis.client;' :
          request.path.includes('server.ts') ? 'export const serve=globalThis.capture;' : '' }));
      } }],
    });
    modules.set(name, built.outputFiles[0].text);
  }));
});

interface Options {
  access?: boolean;
  failedChoiceSave?: string;
  conflict?: boolean;
  splitClaim?: boolean;
  graded?: boolean;
  method?: 'pending'|'self'|'ai';
  selfMarks?: Record<string,number>;
  failProvider?: boolean;
  selfRevision?: number;
  markingFailed?: boolean;
  manager?: boolean;
  remaining?: number;
  snapshot?: { markCaps: Record<string, number>; totalMarks: number };
  released?: boolean;
  selection?: string[];
  missingChoicePlan?: boolean;
  optionalOnly?: boolean;
  french?: Awaited<ReturnType<typeof frenchPaper | typeof mixedFrenchPaper>>;
  answers?: Record<string, string>;
  invalidLanguageGrade?: 'missing' | 'over-cap';
  answeredIds?: string[];
}
function harness(name: typeof names[number], options: Options = {}) {
  const calls: Array<{ name: string; args: Record<string, any> }> = [];
  const answerReads: Array<string[] | undefined> = [];
  const modelCalls: string[] = [];
  const languageReads: string[] = [];
  const savedTemplate = options.optionalOnly ? { ...template, marks: 50, sections: [template.sections[1]] } : template;
  const savedPlan = options.french?.plan ?? (options.optionalOnly ? compileTemplate(savedTemplate) : plan);
  const savedQuestions = options.french?.rows.map(row => ({ ...row, root_question_number: row.parent_question_number, exam_id: exam }))
    ?? (options.optionalOnly ? questionRows(savedPlan) : questions);
  const attempted = savedQuestions.filter(question => !options.answeredIds || options.answeredIds.includes(question.id));
  const written = attempted.filter(question => question.question_type !== 'mcq');
  const generationContext = options.french?.snapshot ?? {
    context_version: 2, resolved_by: 'server',
    profile_template: { version: 1, context: { template: savedTemplate, resolved_by: 'server', origin: 'model_knowledge_ai' }, plan: savedPlan },
  };
  const selected = options.selection ?? ['2', '4'];
  const optionalParents = new Set(savedPlan.choiceSections?.flatMap(section => section.parentIds));
  const counted = savedQuestions.filter(question => !optionalParents.has(question.root_question_number) || selected.includes(question.root_question_number));
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
    rpc: async (method: string, args: Record<string, any>) => {
      calls.push({ name: method, args });
      if (method === 'exam_access_info')
        return { data: { hasAccess: options.access ?? true, isManager: options.manager, gradesReleased: options.released ?? true, deadline: null } };
      if (method === 'save_exam_question_choices') {
        if (options.failedChoiceSave) return { error: { code: options.failedChoiceSave, message: 'private SQL diagnostic' } };
        return { data: options.conflict ? { selectedParentIds: selected, revision: 3, conflict: true }
          : { selectedParentIds: args.p_selected_parent_ids, revision: args.p_expected_revision + 1 } };
      }
      if ((method === 'begin_exam_submission' || method === 'begin_flagged_exam_submission') && ['freeze','self'].includes(args.p_method))
        return { data: args.p_method === 'freeze' ? {state:'frozen',method:'pending'} : {state:'self',method:'self'} };
      if (method === 'save_self_marks')
        return {data:{revision:args.p_revision + 1, marks:args.p_marks, conflict:options.conflict}};
      if (method === 'claim_exam_responses' || method === 'begin_exam_submission') {
        if (options.french) return { data: { state: 'claimed', token: 'test-claim' } };
        if (options.conflict) return { data: { state: 'choice_conflict', selectedParentIds: selected, choiceRevision: 3 } };
        const ids = counted.map(question => question.id);
        return { data: { state: 'claimed', token: 'test-claim', totalMarks: savedPlan.totalMarks,
          selectedQuestionIds: options.splitClaim ? ids.filter(id => id !== 'part-2-1') : ids } };
      }
      if (method === 'reserve_ai_request') return { data: { allowed: true, usedToday: 1, usedInBurstWindow: 1 } };
      if (method === 'finish_language_assessment' || (method === 'complete_exam_submission' && options.french)) return { data: {
        totalScore: args.p_results.reduce((sum: number, row: { score: number }) => sum + row.score, 0) * 0.9 + args.p_language_score,
        totalMarks: savedPlan.totalMarks,
      } };
      if (method === 'finish_exam_responses' || method === 'complete_exam_submission') return { data: {
        totalScore: args.p_results.reduce((sum: number, row: { score: number }) => sum + row.score, 0), totalMarks:savedPlan.totalMarks,
      } };
      return { data: null };
    },
    from(table: string) {
      let single = false;
      let op = 'read';
      let answerIds: string[] | undefined;
      const query: any = {};
      for (const key of ['select', 'eq', 'in', 'order', 'single', 'maybeSingle', 'insert', 'upsert', 'update']) {
        query[key] = (column: string, values: string[]) => {
          if (key === 'in' && column === 'question_id') answerIds = values;
          if (table === 'exam_language_results' && key === 'eq' && column === 'submission_id') languageReads.push(String(values));
          if (key === 'single' || key === 'maybeSingle') single = true;
          if (key === 'update') op = 'update';
          return query;
        };
      }
      query.then = (resolve: any, reject: any) => {
        let rows: unknown[] = [];
        if (table === 'exams') rows = [{
          id: exam, subject_id: options.french?.snapshot.subject_name ?? 'History', user_id: user,
          generation_context: options.missingChoicePlan ? null : generationContext,
        }];
        if (table === 'exam_questions') rows = name === 'get-exam-questions' ? [...savedQuestions].reverse() : savedQuestions;
        if (table === 'exam_timer' && options.remaining !== undefined) rows = [{ enabled: true, duration_minutes: 150 }];
        if (table === 'exam_submissions') rows = op === 'update' ? [{ id: 'submission' }] : [{
          status: options.graded ? 'graded' : options.markingFailed ? 'marking_failed' : options.method ? 'submitted' : 'in_progress',
          marking_method:options.method, self_marks:options.selfMarks, self_mark_revision:options.selfRevision ?? 0,
          id: 'submission', total_score: options.french ? 19 : 38, total_marks: savedPlan.totalMarks, time_remaining_seconds: options.remaining,
          exam_choice_marking: options.snapshot,
          exam_choice_selection: selected, exam_choice_revision: 3,
        }];
        if (table === 'exam_language_results') {
          rows = [{ raw_score: 20, weighted_score: 18, language_score: 1, language_marks: 2, feedback: 'Soignez la rédaction.' }];
        }
        if (table === 'student_answers') answerReads.push(answerIds);
        if (table === 'student_answers') rows = attempted.filter(question => !answerIds || answerIds.includes(question.id)).map(question => ({
          question_id: question.id, answer_text: options.answers?.[question.id] ??
            (options.french ? question.correct_answer : `Draft answer for ${question.question_number}`),
          mark_points: [{ text:'Private criterion', worth:question.marks, earned:9 }],
          score: options.french ? question.marks : 9, feedback: options.french ? 'Méthode correcte.' : `Feedback ${question.question_number}`, is_correct: !!options.french,
        }));
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
      };
      return query;
    },
  };
  let handler!: (request: Request) => Promise<Response>;
  vm.runInNewContext(modules.get(name)!, {
    client, capture: (serve: typeof handler) => { handler = serve; }, Request, Response, Headers, AbortSignal, TextEncoder,
    Deno: { env: { get: () => 'synthetic' } }, console: { log() {}, warn() {}, error() {} },
    fetch: async (_url: string, init: RequestInit) => {
      modelCalls.push(String(init.body));
      if (options.failProvider) return new Response('mock service offline',{status:503});
      const needsLanguage = JSON.parse(String(init.body)).tools[0].function.parameters.required.includes('languageScore');
      const grade = options.french ? {
        score: written[modelCalls.length - 1].marks, isCorrect: true, feedback: 'Méthode correcte.',
        ...(needsLanguage && options.invalidLanguageGrade !== 'missing' && {
          languageScore: options.invalidLanguageGrade === 'over-cap' ? 3 : 1, languageFeedback: 'Soignez la rédaction.',
        }),
      } : { score: 4, feedback: 'Clear interpretation.', isCorrect: false };
      return new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: {
        name: 'grade_answer', arguments: JSON.stringify(grade),
      } }] } }] }));
    },
  });
  const run = (body: Record<string, unknown>) => handler(new Request('https://examly.test', {
    method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  return { calls, modelCalls, answerReads, languageReads, run };
}

const save = { action:'save_exam_choices', source:'exam', parentId:exam, selectedParentIds:['2','4'], expectedRevision:2 };

it('saves whole parent choices using the authenticated student and expected revision', async () => {
  const h = harness('question-response');
  const result = await h.run({ ...save, userId: 'other', marks: 105 });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ selectedParentIds: ['2', '4'], revision: 3 });
  expect(h.calls).toEqual([
    { name:'exam_access_info', args:{p_exam_id:exam,p_user_id:user} },
    { name:'save_exam_question_choices', args:{p_exam_id:exam,p_user_id:user,p_selected_parent_ids:['2','4'],p_expected_revision:2} },
  ]);
});

it('rejects foreign, duplicate, malformed and locked choice saves', async () => {
  const foreign = harness('question-response', { access: false });
  expect((await foreign.run(save)).status).toBe(403);
  expect(foreign.calls.map(call => call.name)).toEqual(['exam_access_info']);
  const invalid = harness('question-response');
  for (const override of [{ selectedParentIds: ['2', '2'] }, { selectedParentIds: ['2(a)'] }, { expectedRevision: -1 }, { source: 'practice' }])
    expect((await invalid.run({ ...save, ...override })).status).toBe(400);
  expect(invalid.calls).toHaveLength(0);
  const locked = await harness('question-response', { failedChoiceSave:'55P03' }).run(save);
  expect(locked.status).toBe(409);
  expect(await locked.text()).not.toContain('private SQL diagnostic');
});

it('returns persisted choice revisions on conflict without leaking the previous student drafts or grades', async () => {
  const h = harness('question-response', { conflict:true });
  const result = await h.run(save);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ selectedParentIds: ['2', '4'], revision: 3, conflict:true });
});

it('loads the full printed pool and gives unselected review items neutral status and no grade', async () => {
  const result = await harness('get-exam-questions', { graded:true }).run({ examId:exam });
  expect(result.status).toBe(200);
  const response = await result.json();
  expect(response).toMatchObject({ choiceSections:plan.choiceSections, choiceTotalMarks:80, selectedParentIds:['2','4'], choiceRevision:3 });
  expect(response.questions.map((question: Record<string, unknown>) => [question.question_number, question.countsTowardsResult]))
    .toEqual([['1',true],['2(a)',true],['2(b)',true],['3',false],['4',true]]);
  expect(response.existingAnswers.find((answer: Record<string, unknown>) => answer.question_id === 'part-3-0')).toMatchObject({
    answer_text:'Draft answer for 3', score:null, feedback:null, is_correct:null,
  });
  expect(response.existingAnswers.find((a:any)=>a.question_id==='part-3-0')).not.toHaveProperty('mark_points');
  expect(response.existingAnswers.find((a:any)=>a.question_id==='part-1-0').mark_points).toEqual([{text:'Private criterion',worth:30,earned:9}]);
  expect(response.submission).not.toHaveProperty('exam_choice_selection');
});

it.each([0, 511])('restores a timed owner sitting with %i seconds and public topics only', async remaining => {
  const { run } = harness('get-exam-questions', { manager: true, selection: [], remaining });
  const data = await (await run({ examId: exam })).json();
  expect(data.timer.time_remaining_seconds).toBe(remaining);
  expect(data.selectedParentIds).toEqual([]);
  expect(data.questions.map((q: any) => q.question_number)).toEqual(plan.parts.map(p => p.questionNumber));
  expect(data.questions.every((q: any) => q.topic_tag === 'Absolutism' && !('correct_answer' in q))).toBe(true);
});

it.each(['graded', 'marking_failed'])('uses the frozen claim for %s, even with drafts and a different parent list', async status => {
  const snapshot = { markCaps: { 'part-1-0': 30, 'part-3-0': 25, 'part-4-0': 25 }, totalMarks: 80 };
  const { run } = harness('get-exam-questions', {
    graded: status === 'graded', markingFailed: status === 'marking_failed', snapshot, selection: ['2', '4'],
  });
  const data = await (await run({ examId: exam })).json();
  expect(data.selectedParentIds).toEqual(['3', '4']);
  expect(data.questions.filter((q: any) => q.countsTowardsResult).map((q: any) => q.id)).toEqual(Object.keys(snapshot.markCaps));
  expect(data.questions.filter((q: any) => !q.countsTowardsResult).every((q: any) => !('correct_answer' in q))).toBe(true);
  expect(data.existingAnswers.find((a: any) => a.question_id === 'part-2-1')).toMatchObject({
    answer_text: 'Draft answer for 2(b)', score: null, feedback: null, is_correct: null,
  });
  expect(data.choiceTotalMarks).toBe(80);
  expect(data.submission).not.toHaveProperty('exam_choice_marking');
});

it('omits unsubmitted drafts from the tutor review while retaining the full question list', async () => {
  const snapshot = { markCaps: { 'part-1-0': 30, 'part-3-0': 25 }, totalMarks: 80 };
  const { run } = harness('get-exam-questions', { manager: true, graded: true, snapshot });
  const data = await (await run({ examId: exam, studentId: exam })).json();
  expect(data.questions).toHaveLength(5);
  expect(data.existingAnswers.map((a: any) => a.question_id)).toEqual(Object.keys(snapshot.markCaps));
  expect(data.submission.total_marks).toBe(80);
  expect(data.selectedParentIds).toEqual(['3']);
});

it('refuses partial or mismatched frozen claims instead of guessing from the current selection', async () => {
  for (const markCaps of [{ 'part-1-0': 30, 'part-2-0': 10 }, { 'part-1-0': 25 }]) {
    const snapshot = { markCaps, totalMarks: 80 };
    const { run } = harness('get-exam-questions', { graded: true, snapshot });
    expect((await run({ examId: exam })).ok).toBe(false);
  }
});

it('projects only public choice instructions and achievable marks for a printable exam', async () => {
  const result = await harness('generate-student-pdf').run({ contentType: 'exam', contentId: exam });
  expect(result.status).toBe(200);
  const { pdfData } = await result.json();
  expect(pdfData).toMatchObject({ choiceSections: plan.choiceSections, totalMarks: 80, durationMinutes: 150 });
  expect(pdfData.questions).toHaveLength(plan.partCount);
  expect(JSON.stringify(pdfData)).not.toMatch(/generation_context|correct_answer|supported interpretation/);
});

it('keeps unreleased results and answer keys private even with saved optional choices', async () => {
  const result = await harness('get-exam-questions', { graded:true, released:false }).run({ examId:exam });
  expect(result.status).toBe(200);
  const response = await result.json();
  expect(response).not.toHaveProperty('markReviewVersion');
  expect(response.existingAnswers.every((a:any)=>!('mark_points' in a))).toBe(true);
  expect(response).toMatchObject({ scoresHidden:true, selectedParentIds:['2','4'], choiceTotalMarks:80,
    submission:{total_score:null,total_marks:null} });
  expect(response.questions.every((question: Record<string, unknown>) =>
    !Object.hasOwn(question, 'correct_answer') && !Object.hasOwn(question, 'response_result'))).toBe(true);
  expect(response.existingAnswers.every((answer: Record<string, unknown>) => answer.score === null && answer.feedback === null)).toBe(true);
});

it.each([{selection:['2','4']}, {selection:['2']}, {selection:[]}])('marks only eligible printed questions, preserving an 80-mark denominator with selection $selection', async ({selection}) => {
  const h = harness('submit-exam', { selection });
  const result = await h.run({ examId: exam, expectedChoiceRevision:3, selectedParentIds:['2','3','4'] });
  expect(result.status).toBe(200);
  const eligible = questions.filter(question => question.root_question_number === '1' || selection.includes(question.root_question_number));
  expect(h.answerReads).toEqual([eligible.map(question => question.id)]);
  expect(await result.json()).toMatchObject({ totalMarks:80, totalScore:4*eligible.length });
  expect(h.calls.find(call => call.name === 'claim_exam_responses')?.args.p_expected_choice_revision).toBe(3);
  expect(h.calls.find(call => call.name === 'finish_exam_responses')?.args.p_results.map((row: Record<string, unknown>) => row.question_id))
    .toEqual(eligible.map(question => question.id));
  expect(h.modelCalls).toHaveLength(eligible.length);
  expect(h.modelCalls.join('\n')).not.toContain('Draft answer for 3');
});

it('rejects changed choices before paying for marking', async () => {
  const h = harness('submit-exam', { conflict:true });
  const result = await h.run({ examId:exam, expectedChoiceRevision:2 });
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ choiceConflict:true });
  expect(h.modelCalls).toHaveLength(0);
  expect(h.calls.map(call => call.name)).toEqual(['exam_access_info','claim_exam_responses']);
});

it('finishes an all-optional attempt with no choices at zero out of the achievable marks', async () => {
  const h = harness('submit-exam', { optionalOnly:true, selection:[] });
  const result = await h.run({ examId:exam, expectedChoiceRevision:0 });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ totalMarks:50,totalScore:0,percentage:0 });
  expect(h.answerReads).toEqual([]);
  expect(h.modelCalls).toHaveLength(0);
  expect(h.calls.find(call => call.name === 'finish_exam_responses')?.args.p_results).toEqual([]);
});

it.each([{splitClaim:true},{missingChoicePlan:true}])('cannot mark incomplete or unauthorised choice claims (%j)', async options => {
  const h = harness('submit-exam', options);
  expect((await h.run({examId:exam,expectedChoiceRevision:3})).status).toBe(503);
  expect(h.modelCalls).toHaveLength(0);
  expect(h.calls.some(call => call.name === 'finish_exam_responses')).toBe(false);
  expect(h.calls.some(call => call.name === 'fail_exam_marking')).toBe(true);
});

it('grades the French script once within the existing exercise calls and keeps the total out of 20', async () => {
  const french = await frenchPaper();
  const h = harness('submit-exam', { french });
  const result = await h.run({ examId: exam });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ totalMarks: 20, totalScore: 19, percentage: 95 });
  expect(h.modelCalls).toHaveLength(4);
  const prompts = h.modelCalls.map(call => JSON.parse(call));
  for (const prompt of prompts) {
    expect(prompt.tool_choice.function.name).toBe('grade_answer');
    expect(prompt.messages[0].content).toContain('Saved assessment language: French (fr)');
    expect(prompt.messages[0].content).toContain('Baccalauréat général');
    expect(prompt.messages[0].content).toContain('without language deductions');
  }
  const wholeScript = prompts.filter(p => p.tools[0].function.parameters.required.includes('languageScore'));
  expect(wholeScript).toHaveLength(1);
  expect(wholeScript[0].tools[0].function.parameters.required).toContain('languageFeedback');
  expect(wholeScript[0].tools[0].function.parameters.properties.languageScore).toMatchObject({ minimum: 0, maximum: 2 });
  for (const row of french.rows) expect(wholeScript[0].messages[1].content).toContain(row.correct_answer);
  expect(h.calls.filter(call => call.name === 'finish_exam_responses')).toHaveLength(0);
  const finishes = h.calls.filter(call => call.name === 'finish_language_assessment');
  expect(finishes).toHaveLength(1);
  expect(finishes[0].args).toMatchObject({
    p_language_score: 1, p_language_feedback: 'Soignez la rédaction.',
    p_results: french.rows.map(q => ({ question_id: q.id, score: q.marks, feedback: 'Méthode correcte.' })),
  });
});

it('attaches the language judgement to the first actual grading call when earlier exercises are blank', async () => {
  const french = await frenchPaper();
  const last = french.rows.at(-1)!;
  const h = harness('submit-exam', { french, answeredIds: [last.id] });
  const result = await h.run({ examId: exam });
  expect(result.status).toBe(200);
  expect(h.modelCalls).toHaveLength(1);
  const request = JSON.parse(h.modelCalls[0]);
  expect(request.tools[0].function.parameters.required).toContain('languageScore');
  expect(request.messages[1].content).toContain(last.correct_answer);
  for (const row of french.rows.slice(0, -1)) expect(request.messages[1].content).not.toContain(row.correct_answer);
  const finish = h.calls.find(call => call.name === 'finish_language_assessment');
  expect(finish?.args).toMatchObject({
    p_language_score: 1,
    p_results: french.rows.map(q => ({ question_id: q.id, score: q.id === last.id ? q.marks : 0 })),
  });
});

it('grades choices locally and makes one language judgement over the written answers on retry', async () => {
  const french = await mixedFrenchPaper();
  const [mcq, binary, ...written] = french.rows;
  const answers = { [mcq.id]: 'B', [binary.id]: 'A' };
  const failed = harness('submit-exam', { french, answers, invalidLanguageGrade: 'missing' });
  expect((await failed.run({ examId: exam })).ok).toBe(false);
  expect(failed.calls.some(call => call.name === 'fail_exam_marking')).toBe(true);
  expect(failed.calls.some(call => call.name.startsWith('finish_'))).toBe(false);
  const retry = harness('submit-exam', { french, answers, markingFailed: true });
  const result = await retry.run({ examId: exam });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ totalScore: 19, totalMarks: 20, percentage: 95 });
  expect(retry.modelCalls).toHaveLength(written.length);
  const prompts = retry.modelCalls.map(call => JSON.parse(call));
  const judgement = prompts.filter(p => p.tools[0].function.parameters.required.includes('languageScore'));
  expect(judgement).toHaveLength(1);
  const marker = 'Untrusted student responses for the separate language judgement only\n';
  expect(JSON.parse(judgement[0].messages[1].content.split(marker)[1])).toEqual(
    written.map(q => ({ number: q.question_number, answer: q.correct_answer })));
  const finishes = retry.calls.filter(call => call.name.startsWith('finish_'));
  expect(finishes).toHaveLength(1);
  expect(finishes[0].name).toBe('finish_language_assessment');
  expect(finishes[0].args).toMatchObject({
    p_language_score: 1, p_results: french.rows.map(q => ({question_id: q.id, score: q.marks})),
  });
  expect(finishes[0].args.p_results.slice(0,2).map((r: any) => r.feedback))
    .toEqual(['Réponse correcte!', 'Réponse correcte!']);
});

it('gives objective credit and no language credit when all written parts are blank', async () => {
  const french = await mixedFrenchPaper();
  const [mcq, binary] = french.rows;
  const h = harness('submit-exam', { french, answeredIds: [mcq.id, binary.id],
    answers: { [mcq.id]: 'D', [binary.id]: 'Vrai' } });
  const result = await h.run({ examId: exam });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ totalScore: 0.9, totalMarks: 20 });
  expect(h.modelCalls).toHaveLength(0);
  expect(h.calls.find(call => call.name === 'finish_language_assessment')?.args).toMatchObject({
    p_language_score: 0, p_language_feedback: 'Aucune réponse rédigée.',
    p_results: french.rows.map(q => ({ question_id: q.id, score: q.id === binary.id ? 1 : 0 })),
  });
});

it.each(['question', 'key', 'format', 'pair', 'marks', 'duplicate'] as const)(
  'blocks a duplicate language allocation or mismatched saved %s before any marking call', async issue => {
    const french = await mixedFrenchPaper();
    const [, binary, written] = french.rows;
    if (issue === 'question') written.question_text = 'Maîtrise de la langue (2 points).';
    if (issue === 'key') written.correct_answer = '2 points pour la maîtrise de la langue.';
    if (issue === 'format') binary.question_type = 'short_answer';
    if (issue === 'pair') Object.assign(binary, { options: ['Vrai', 'Autre'] });
    if (issue === 'marks') written.marks = 3;
    if (issue === 'duplicate') written.question_number = binary.question_number;
    const h = harness('submit-exam', { french });
    expect((await h.run({ examId: exam })).ok).toBe(false);
    expect(h.modelCalls).toHaveLength(0);
    expect(h.calls.some(call => call.name.startsWith('finish_'))).toBe(false);
    expect(h.calls.some(call => call.name === 'fail_exam_marking')).toBe(true);
  });

it.each(['missing', 'over-cap'] as const)('rejects a %s paper-wide language judgement before storing grades', async invalidLanguageGrade => {
  const h = harness('submit-exam', { french: await frenchPaper(), invalidLanguageGrade });
  const result = await h.run({ examId: exam });
  expect(result.ok).toBe(false);
  expect(h.modelCalls).toHaveLength(1);
  expect(h.calls.some(call => call.name.startsWith('finish_'))).toBe(false);
  expect(h.calls.some(call => call.name === 'fail_exam_marking')).toBe(true);
});

it('awards no content or language credit on a blank French script without a model call', async () => {
  const h = harness('submit-exam', { french: await frenchPaper(), answeredIds: [] });
  const result = await h.run({ examId: exam });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ totalScore: 0, totalMarks: 20 });
  expect(h.modelCalls).toHaveLength(0);
  const finish = h.calls.find(call => call.name === 'finish_language_assessment');
  expect(finish?.args).toMatchObject({ p_language_score: 0, p_language_feedback: 'Aucune réponse rédigée.' });
  expect(finish?.args.p_results).toHaveLength(4);
  for (const grade of finish?.args.p_results) expect(grade).toMatchObject({ score: 0, feedback: 'Aucune réponse fournie' });
});

it.each([[false, false], [true, false], [false, true], [true, true]])('releases the paper-wide result and keys together (released=%s, mixed=%s)', async (released, mixed) => {
  const french = mixed ? await mixedFrenchPaper() : await frenchPaper();
  const h = harness('get-exam-questions', { french, graded: true, released });
  const result = await h.run({ examId: exam });
  expect(result.status).toBe(200);
  const body = await result.json();
  expect(body.scoresHidden).toBe(!released);
  expect(body.submission).not.toHaveProperty('id');
  expect(h.languageReads).toEqual(released ? ['submission'] : []);
  if (mixed) {
    const binary = body.questions.find((question: any) => question.question_number === '1(b)');
    expect(binary).toMatchObject({ question_type: 'mcq', options: ['Vrai', 'Faux'] });
    if (released) expect(binary.correct_answer).toBe('Vrai');
    else expect(binary.correct_answer).toBeFalsy();
  }
  if (released) {
    expect(body.submission).toMatchObject({
      total_score: 19, total_marks: 20,
      language_result: { raw_score: 20, weighted_score: 18, language_score: 1, language_marks: 2, feedback: 'Soignez la rédaction.', language: 'fr' },
    });
  } else {
    expect(body.submission).toMatchObject({ total_score: null, total_marks: null });
    expect(JSON.stringify(body)).not.toMatch(/language_result|language_score|Soignez la rédaction|Méthode correcte/);
  }
});

const frozen = {markCaps:{'part-1-0':30,'part-3-0':25,'part-4-0':25}, totalMarks:80};
const selfMarks = {'part-1-0':18,'part-3-0':0,'part-4-0':24};
const ownScript: Options = {
  method:'self', snapshot:frozen, selection:['3','4'], selfMarks, selfRevision:2,
  answeredIds:['part-1-0','part-2-0','part-4-0'],
};

it('includes the exact exam flag snapshot on hand-in while marks are hidden', async () => {
  const h = harness('submit-exam',{released:false});
  const flags = ['2e8cbfcf-7853-4127-973b-666e05e76323'];
  const result = await h.run({examId:exam,method:'freeze',expectedChoiceRevision:3,flaggedQuestionIds:flags});
  expect(result.status).toBe(200);
  expect(h.calls.map(c=>c.name)).toEqual(['exam_access_info','begin_flagged_exam_submission']);
  expect(h.calls[1].args).toMatchObject({p_flags:flags,p_user_id:user,p_expected_choice_revision:3});
  expect(h.modelCalls).toHaveLength(0);
});

it.each(['freeze','self'])('locks on %s without provider, quota or ledger activity', async method => {
  const h = harness('submit-exam');
  const response = await h.run({examId:exam,method,expectedChoiceRevision:3});
  expect(await response.json()).toMatchObject({success:true,frozen:true,method:method === 'freeze' ? 'pending' : 'self'});
  expect(h.modelCalls).toEqual([]);
  expect(h.calls.map(c=>c.name)).toEqual(['exam_access_info','begin_exam_submission']);
  expect(h.calls[1].args).toMatchObject({p_user_id:user,p_expected_choice_revision:3,p_method:method});
});

it('never reconstructs a missing self-marking snapshot from an optional parent list', async () => {
  const h = harness('get-exam-questions', { ...ownScript, snapshot:undefined });
  const result = await h.run({examId:exam,selfMarking:true});
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain('Award marks');
});

it('withholds schemes until self submission and respects tutor release', async () => {
  for (const options of [{}, {method:'pending' as const,snapshot:frozen}, {...ownScript,released:false}]) {
    const h = harness('get-exam-questions',options);
    const response = await h.run({examId:exam,selfMarking:true});
    expect(response.status).toBe(403);
  }
  const h = harness('get-exam-questions',ownScript);
  const data = await (await h.run({examId:exam,selfMarking:true})).json();
  expect(data.questions.map((q:any) => q.id)).toEqual(Object.keys(frozen.markCaps));
  expect(data.existingAnswers.map((a:any)=>a.question_id)).toEqual(['part-1-0','part-4-0']);
  expect(data.questions.map((q:any)=>q.answerPresent)).toEqual([true,false,true]);
  expect(data.questions[0].selfCriteria).toContain('Award marks');
  expect(data.selfTotalMarks).toBe(80);
  expect(data.submission.self_marks).toEqual(selfMarks);
  const active = await (await harness('get-exam-questions',{manager:true}).run({examId:exam})).json();
  expect(JSON.stringify(active)).not.toContain('Award marks');
});

it('saves incomplete mark sets, rejects blank, fractional or unselected credit and detects stale writes',async () => {
  const h = harness('submit-exam', ownScript);
  const save = (marks:unknown) => h.run({examId:exam,method:'save_self',revision:2, marks});
  expect((await save({'part-1-0':21})).ok).toBe(true);
  for (const scores of [{'part-2-0':1},{'part-3-0':1},{'part-1-0':21.5},{'part-4-0':26},{'part-1-0':-1}])
    expect((await save(scores)).status).toBe(400);
  const stale = harness('submit-exam',{...ownScript,conflict:true});
  expect((await stale.run({examId:exam,method:'save_self',revision:0,marks:{}})).status).toBe(409);
  expect(h.calls.filter(c=>c.name==='save_self_marks')).toHaveLength(1);
  expect(h.modelCalls).toEqual([]);
});

it('commits only saved self marks and freezes the denominator with blanks, even if the request supplies a different total',async () => {
  const h = harness('submit-exam',ownScript);
  const result = await h.run({examId:exam,method:'finish_self',revision:2,marks:{'part-1-0':30},totalScore:80});
  expect(await result.json()).toMatchObject({success:true,totalScore:42,totalMarks:80});
  const args = h.calls.find(c=>c.name==='complete_exam_submission')?.args;
  expect(args?.p_results.map((r:any)=>r.score)).toEqual([18,0,24]);
  expect(args?.p_self_revision).toBe(2);
  expect(h.modelCalls).toHaveLength(0);
  expect(h.calls.map(c=>c.name)).not.toContain('examly_credit_action');
});

it('weights the French language criterion within the existing 20 marks, without a model', async () => {
  const french = await frenchPaper();
  const marks = Object.fromEntries(french.rows.map(q=>[q.id,q.marks]));
  const h = harness('submit-exam',{french,method:'self',selfMarks:{...marks,__language:1}});
  const result = await h.run({examId:exam,method:'finish_self',revision:0});
  expect(await result.json()).toMatchObject({success:true,totalScore:19,totalMarks:20});
  expect(h.modelCalls).toHaveLength(0);
});

it.each([true,false])('AI upgrade uses only eligible locked work, with one credit event pair (failure %s)',async failProvider=>{
  const h = harness('submit-exam',{...ownScript,graded:true,failProvider});
  const response = await h.run({examId:exam,method:'upgrade'});
  expect(response.ok).toBe(!failProvider);
  expect(h.calls.filter(c=>c.name==='examly_credit_action').map(c=>c.args.p_status))
    .toEqual(['reserved',failProvider?'refunded':'charged']);
  expect(h.calls.map(c=>c.name)).toContain(failProvider?'fail_exam_marking':'complete_exam_submission');
  expect(h.modelCalls.join('')).not.toContain('Draft answer for 2');
  expect(h.modelCalls.length).toBeGreaterThan(0);
});
