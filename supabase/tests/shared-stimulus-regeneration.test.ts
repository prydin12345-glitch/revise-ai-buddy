// @vitest-environment node
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { beforeAll, expect, it } from 'vitest';
import { compileTemplate } from '../functions/_shared/profile-template';
import { parseGuidedStimulus, planGuidedStimulus } from '../functions/_shared/guided-stimulus';
import { prepareProfileSave } from '../functions/_shared/profile-builder-service';
import { snapshotTemplate } from '../functions/_shared/profile-template-context';
import { evidenceFingerprint } from '../functions/_shared/profile-evidence';
import { ownerEvidence, templateFixture } from './profile-builder-fixtures';

let code: string;
beforeAll(async () => {
  const bundle = await build({
    entryPoints: ['supabase/functions/regenerate-question/index.ts'],
    bundle: true, write: false, platform: 'node', format: 'cjs',
    plugins: [{ name: 'test-runtime', setup(plugin) {
      plugin.onResolve({ filter: /^https:\/\// }, (args) => ({ path: args.path, namespace: 'test' }));
      plugin.onLoad({ filter: /.*/, namespace: 'test' }, (args) => ({
        loader: 'js',
        contents: args.path.includes('supabase-js') ? 'export const createClient = () => globalThis.client;'
          : 'export const serve = (handler) => { globalThis.handler = handler; };',
      }));
    } }],
  });
  code = bundle.outputFiles[0].text;
});

function setup(owned: boolean, output: Record<string, unknown>, choice = false, status = 'draft') {
  const template = templateFixture();
  template.identity = { ...template.identity, subject: 'Geography', course: 'GEO', component: 'Practical geography' };
  template.mode = 'short_practice';
  template.marks = 4;
  template.topics = ['Fieldwork'];
  template.sections = [{ id: 'fieldwork', title: 'Fieldwork investigation', groups: [{ id: 'sample', parts: [
    { id: 'first', topic: 'Fieldwork', marks: 2, response: 'short_answer', demand: 'AO2', resource: 'none' },
    { id: 'second', topic: 'Fieldwork', marks: 2, response: 'short_answer', demand: 'AO2', resource: 'none' },
  ] }] }];
  if (choice) {
    template.marks += 3;
    template.sections.push({ id: 'application', title: 'Section B', answerCount: 1,
      groups: [1, 2].map(n => ({ id: `group${n}`, parts: [{ id: `option${n}`, topic: 'Fieldwork',
        marks: 3, response: 'short_answer', demand: 'AO2', resource: 'none' }] })) });
  }
  const plan = compileTemplate(template);
  const slots = planGuidedStimulus(plan, template);
  const booklet = choice ? [] : parseGuidedStimulus({ stimuli: [{
    slotId: slots[0].slotId, type: 'data_table', title: 'North Beck field readings',
    columns: ['Site', 'Depth (cm)'], rows: [['North', 34], ['Centre', 42], ['South', 19]],
  }] }, slots);
  const draft = {
    id: 'draft-question', exam_id: 'exam', question_number: '1(a)', parent_question_number: '1',
    marks: 2, topic_tag: 'Fieldwork', question_type: 'short_answer',
    question_text: choice ? 'Describe two methods for measuring river depth.'
      : 'Using Booklet Investigation A, describe how the depth varies across the three sites.',
    root_question_number: '1',
    correct_answer: 'The centre is deepest and the south is shallowest.',
  };
  const exam = {
    id: 'exam', owner: owned ? 'owner' : 'other', extraction_status: 'completed',
    status,
    insert_figures: booklet, subject_id: 'Geography',
    generation_context: {
      context_version: 2, resolved_by: 'server',
      profile_template: { version: 1, plan, context: { resolved_by: 'server', origin: 'model_knowledge_ai', template } },
    },
  };
  const neighbours: unknown[] = [];
  const writes: unknown[] = [];
  const calls: any[] = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner',app_metadata:{examly_qa:['curriculum','reference','classes']} } } }) },
    rpc: async () => ({ data: { allowed: true } }),
    from(table: string) {
      const filters = new Map<string, string>();
      let update: unknown;
      return {
        select() { return this; },
        eq(column: string, value: string) { filters.set(column, value); return this; },
        update(value: unknown) { update = value; return this; },
        then(resolve: (value: unknown) => unknown) {
          expect(filters.get('exam_id')).toBe(draft.exam_id);
          return resolve({ data: [draft, ...neighbours], error: null });
        },
        async maybeSingle() {
          if (table === 'exams') return { data: filters.get('user_id') === exam.owner ? exam : null };
          if (!update) return { data: draft };
          if (filters.get('exam_id') !== draft.exam_id || filters.get('question_text') !== draft.question_text)
            return { data: null };
          writes.push(update);
          return { data: { id: draft.id } };
        },
      };
    },
  };
  const runtime: any = {
    client, Request, Response, AbortSignal, TextEncoder, crypto, Deno: { env: { get: () => 'test-only' } },
    console: { log() {}, error() {} },
    fetch: async (_url: string, request: RequestInit) => {
      calls.push(JSON.parse(String(request.body)));
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output) } }] });
    },
  };
  runInNewContext(code, runtime);
  const run = () => runtime.handler(new Request('https://example.test', {
    method: 'POST', headers: { Authorization: 'Bearer test' },
    body: JSON.stringify({ questionId: draft.id, originalText: 'Client text should stay out of the prompt.' }),
  })) as Promise<Response>;
  return { run, calls, writes, draft, exam, neighbours };
}

const good = {
  question_text: 'Using Booklet Investigation A, compare the depth of the centre with the southern site.',
  correct_answer: 'The centre is deeper than the south (42 cm compared to 19 cm).',
};

it('regenerates a shared-booklet question with its saved material and matching private key', async () => {
  const { run, calls, writes } = setup(true, good);
  expect((await run()).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(calls[0].messages[1].content).toContain('North Beck field readings');
  expect(calls[0].messages[1].content).not.toContain('Client text should stay out');
  expect(writes).toEqual([{ ...good, question_latex: null, generation_status: 'ai_generated' }]);
});

it('keeps the owned draft when a replacement loses or invents its booklet citation', async () => {
  for (const question_text of ['Describe how the depth varies.', 'Using Booklet Investigation B, describe how the depth varies.']) {
    const { run, writes } = setup(true, { ...good, question_text });
    expect((await run()).status).toBe(422);
    expect(writes).toEqual([]);
  }
});

it('requires exam ownership before sending any question material to the model', async () => {
  const { run, calls, writes } = setup(false, good);
  expect((await run()).status).toBe(404);
  expect(calls).toEqual([]);
  expect(writes).toEqual([]);
});

it('validates a replacement within its saved question without treating other alternatives as absent', async () => {
  const output = {
    question_text: 'Explain how you could compare river depth at two chosen fieldwork sites.',
    correct_answer: 'Measure depth at comparable locations in the channel and record the conditions at each site.',
  };
  const { run, calls, writes } = setup(true, output, true);
  expect((await run()).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(writes).toEqual([{ ...output, question_latex: null, generation_status: 'ai_generated' }]);
});

it.each(['published', 'archived'])('prevents regenerating a %s choice paper before any provider call', async status => {
  const { run, calls, writes } = setup(true, good, true, status);
  expect((await run()).status).toBe(409);
  expect(calls).toHaveLength(0);
  expect(writes).toHaveLength(0);
});

it('checks verified spans on a compulsory essay replacement even without a choice or booklet', async () => {
  const template = templateFixture();
  template.identity = { ...template.identity, subject: 'Geography', course: 'GEO', component: 'Changes in land use' };
  template.topics = ['Rural land use'];
  template.mode = 'full_mock';
  template.sections = [{ id: 'land', title: 'Section A', groups: [{ id: 'essay', parts: [
    { id: 'change', topic: template.topics[0], marks: 6, response: 'long_form', demand: 'AO1', resource: 'none' },
  ] }] }];
  const evidence = await ownerEvidence();
  evidence.identity = template.identity;
  evidence.facts.topics = template.topics;
  evidence.facts.formats = ['long_form'];
  const directions = 'Section A: Each essay must cover at least 30 years.';
  evidence.documents[0].locations[0].text =
    'Untiered. Rural land use. 6 marks. 30 minutes. No calculator allowed. Answer all questions. Essay questions.\n' + directions;
  for (const claim of evidence.claims) {
    if (claim.field === 'topics') claim.quote = template.topics[0];
    if (claim.field === 'formats') claim.quote = 'Essay questions';
  }
  evidence.claims.push({ field: 'assessment_layout', documentId: 'owner-doc', locationId: 'brief',
    quote: directions, rule: 'mandatory' });
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1, origin: 'source_backed_ai', template,
    evidence, evidenceVersion: await evidenceFingerprint(evidence), presetId: null, profileSettings: null }, template);
  const snapshot = snapshotTemplate({ ...saved.settings, profile_template: saved.context })!;
  for (const [end, status] of [[2001, 422], [2030, 200]]) {
    const { run, calls, writes, draft, exam } = setup(true, {
      question_text: 'Assess how rural land use changed from 2000 to ' + end + '.',
      correct_answer: 'Weigh changes in farming practice against the growing demand for housing.',
    });
    Object.assign(exam.generation_context, { profile_template: snapshot });
    exam.insert_figures = [];
    Object.assign(draft, { question_number: '1', question_type: 'long_form', marks: 6, topic_tag: template.topics[0],
      question_text: 'Evaluate trends in farming from 1970 to 2000.' });
    const response = await run();
    expect(response.status, await response.clone().text()).toBe(status);
    expect(calls[0].messages[1].content).toContain('at least 30 years');
    expect(writes).toHaveLength(status === 200 ? 1 : 0);
  }
});

it('checks a replacement against other groups before saving, without another model call', async () => {
  const {run, calls, writes, neighbours} = setup(true, {
    question_text: 'The answer to Q2 is 37. Describe two methods for measuring river depth.',
    correct_answer: 'Use a depth gauge and a graduated pole.',
  }, true);
  neighbours.push({ id: 'other', question_number: '2', marks: 1, question_text: 'Calculate the mean flow.', correct_answer: '37' });
  const response = await run();
  expect(response.status).toBe(422);
  expect(await response.text()).toContain('give away');
  expect(calls).toHaveLength(1);
  expect(writes).toHaveLength(0);
});

it('regenerates a legacy task and private answer together, refusing a phantom visual or missing key', async () => {
  const valid = { question_text: 'Describe a method for measuring river depth.', correct_answer: 'Lower a graduated pole vertically to the bed and read the depth at water level.' };
  for (const output of [valid, { question_text: valid.question_text }, { ...valid, question_text: 'The diagram shows a river. Explain how its width varies.' }]) {
    const { run, writes, calls, exam, draft } = setup(true, output);
    Object.assign(exam, { generation_context: null, insert_figures: [] });
    draft.question_text = 'State two ways to measure depth.';
    expect((await run()).status).toBe(output === valid ? 200 : 422);
    expect(calls).toHaveLength(1);
    expect(writes).toEqual(output === valid ? [{ ...valid, question_latex: null, generation_status: 'ai_generated' }] : []);
  }
});
