// @vitest-environment node
import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {responseFixture,responseUser as user,responseOther as other} from './response-foundation-fixtures';
import {markResponse} from '../functions/_shared/response-marking';
let db:PGlite;let serial=0;
const id=()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`;
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('request.jwt.claim.sub',true)::uuid$$;
 CREATE TABLE exams(id uuid PRIMARY KEY,user_id uuid,generation_context jsonb);
 CREATE TABLE exam_questions(id uuid PRIMARY KEY,exam_id uuid REFERENCES exams,marks integer,question_number text,root_question_number text);
 CREATE TABLE exam_submissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),exam_id uuid,student_id uuid,status text,
  submitted_at timestamptz,marking_token uuid,marking_started_at timestamptz,marking_error text,total_score numeric,total_marks integer,
  time_taken_seconds integer,time_remaining_seconds integer,is_late boolean,exam_started_at timestamptz,last_accessed_at timestamptz,
  UNIQUE(exam_id,student_id));
 CREATE TABLE student_answers(exam_id uuid,question_id uuid,student_id uuid,answer_text text,answer_latex text,answer_format text,
  table_answers jsonb,score numeric,is_correct boolean,feedback text,submitted_at timestamptz,UNIQUE(question_id,student_id));
 CREATE TABLE practice_question_sets(id uuid PRIMARY KEY,user_id uuid);
 CREATE TABLE practice_questions(id uuid PRIMARY KEY,set_id uuid REFERENCES practice_question_sets,marks integer);
 CREATE TABLE practice_question_answers(user_id uuid,set_id uuid,question_id uuid,answer_text text,score numeric,is_correct boolean,
  feedback text,submitted_at timestamptz,updated_at timestamptz,UNIQUE(user_id,question_id));
 CREATE TABLE practice_set_progress(user_id uuid,set_id uuid,questions_attempted integer,questions_correct integer,
  last_accessed_at timestamptz,updated_at timestamptz,UNIQUE(user_id,set_id));
 ALTER TABLE practice_question_answers ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT,UPDATE,DELETE ON practice_question_answers TO authenticated;
 GRANT USAGE ON SCHEMA auth TO authenticated;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
 CREATE POLICY owner_answers ON practice_question_answers TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
 CREATE FUNCTION exam_access_info(p_exam_id uuid,p_user_id uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('hasAccess',exists(SELECT 1 FROM exams WHERE id=p_exam_id AND user_id=p_user_id))$$;
 INSERT INTO auth.users VALUES('${user}'),('${other}');
 SELECT set_config('request.jwt.claim.sub','${user}',false);
 `);
 const foundations=readFileSync('supabase/migrations/20260913090000_launch_foundations.sql','utf8');
 // Run the real pre-existing lock/claim/finalisation code, not a test stub.
 await db.exec(foundations.slice(foundations.indexOf('CREATE OR REPLACE FUNCTION public.guard_exam_answer_write'),foundations.indexOf('CREATE OR REPLACE FUNCTION public.save_exam_progress_secure')));
 await db.exec(readFileSync('docs/pending-migrations/20261001090000_response_foundation.sql','utf8'));
 await db.exec(readFileSync('docs/pending-migrations/20261001150000_response_formats.sql','utf8'));
 await db.exec(readFileSync('drizzle/migrations/0010_exam_question_choices.sql','utf8'));
 await db.exec(readFileSync('drizzle/migrations/0014_paper_language_result.sql','utf8'));
});
afterAll(async()=>db?.close());
async function roleQuery(role:string,sql:string,args:any[]=[]){await db.exec(`SET ROLE ${role}`);try{return await db.query(sql,args);}finally{await db.exec('RESET ROLE');}}
async function rpc(name:string,args:any[]){const r=await roleQuery('service_role',`SELECT ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args);return (r.rows[0] as any).result;}
async function setup(source:'exam'|'practice'='practice',kind:Parameters<typeof responseFixture>[0]='choice'){
 const parent=id(),q=id(),c=id(),f=responseFixture(kind);f.envelope.questionId=q;
 await db.query(`INSERT INTO ${source==='exam'?'exams':'practice_question_sets'}(id,user_id) VALUES($1,$2)`,[parent,user]);
 await db.query(`INSERT INTO ${source==='exam'?'exam_questions(id,exam_id,marks)':'practice_questions(id,set_id,marks)'} VALUES($1,$2,2)`,[q,parent]);
 await db.query(`INSERT INTO question_response_contracts(id,${source==='exam'?'exam_question_id':'practice_question_id'},definition,marking_key) VALUES($1,$2,$3,$4)`,[c,q,JSON.stringify(f.definition),JSON.stringify(f.key)]);
 const save=(rev=0,envelope=f.envelope)=>rpc('save_question_response_draft',[c,user,JSON.stringify(envelope),rev,id()]);
 const result=await markResponse({questionId:q,marks:2,definition:f.definition,key:f.key,response:f.envelope},async()=>({units:[{unitId:'u1',score:1,feedback:'Partial.'}]}));
 return {...f,parent,q,c,save,result};
}
it.each(['anon','authenticated'])('keeps private results and all marking RPCs inaccessible to %s',async role=>{
 await expect(roleQuery(role,'SELECT * FROM question_response_results')).rejects.toThrow(/permission denied/);
 for(const sql of ['SELECT * FROM exam_language_results','SELECT finish_language_assessment(NULL,NULL,NULL,NULL,false,NULL,NULL)','SELECT claim_exam_responses(NULL,NULL,0)','SELECT claim_exam_responses(NULL,NULL,0,0)','SELECT save_exam_question_choices(NULL,NULL,NULL,0)','SELECT exam_choice_snapshot(NULL,NULL)','SELECT finish_exam_responses(NULL,NULL,NULL,NULL,false)','SELECT claim_practice_response(NULL,NULL,0)','SELECT finish_practice_response(NULL,NULL,NULL,NULL)','SELECT fail_practice_response(NULL,NULL,NULL)'])await expect(roleQuery(role,sql)).rejects.toThrow(/permission denied/);
});
it('blocks forged practice scores, clearing and rebinding while preserving the legacy write path',async()=>{
 const s=await setup();
 await expect(roleQuery('authenticated','INSERT INTO practice_question_answers(user_id,set_id,question_id,score) VALUES($1,$2,$3,2)',[user,s.parent,s.q])).rejects.toThrow(/row-level security/);
 await s.save();const claim=await rpc('claim_practice_response',[s.c,user,1]);await rpc('finish_practice_response',[s.c,user,claim.token,s.result]);
 await roleQuery('authenticated','UPDATE practice_question_answers SET score=0 WHERE question_id=$1',[s.q]);
 await roleQuery('authenticated','DELETE FROM practice_question_answers WHERE question_id=$1',[s.q]);
 expect(Number((await db.query('SELECT score FROM practice_question_answers WHERE question_id=$1',[s.q])).rows[0].score)).toBe(2);
 const legacy=id();await db.query('INSERT INTO practice_questions VALUES($1,$2,2)',[legacy,s.parent]);
 await roleQuery('authenticated','INSERT INTO practice_question_answers(user_id,set_id,question_id,score) VALUES($1,$2,$3,1)',[user,s.parent,legacy]);
 await expect(roleQuery('authenticated','UPDATE practice_question_answers SET question_id=$1 WHERE question_id=$2',[s.q,legacy])).rejects.toThrow();
 expect((await db.query('SELECT count(*)::int n FROM practice_question_answers WHERE set_id=$1',[s.parent])).rows[0].n).toBe(2);
});
it('claims the exact saved practice revision, serialises duplicate marking and locks late saves',async()=>{
 const s=await setup();await s.save();
 await expect(rpc('claim_practice_response',[s.c,other,1])).rejects.toThrow(/access denied/);
 await expect(rpc('claim_practice_response',[s.c,user,0])).rejects.toThrow(/revision/);
 const claim=await rpc('claim_practice_response',[s.c,user,1]);expect(claim.response).toEqual(s.envelope);
 expect((await rpc('claim_practice_response',[s.c,user,1])).state).toBe('busy');
 await expect(s.save(1)).rejects.toThrow(/locked/);
 await expect(rpc('finish_practice_response',[s.c,user,id(),s.result])).rejects.toThrow(/expired/);
});
it('failed practice marking creates no grade; a saved response can be retried and committed once',async()=>{
 const s=await setup();await s.save();const first=await rpc('claim_practice_response',[s.c,user,1]);
 await rpc('fail_practice_response',[s.c,user,first.token]);
 expect((await db.query('SELECT * FROM practice_question_answers WHERE question_id=$1',[s.q])).rows).toHaveLength(0);
 await s.save(1);const next=await rpc('claim_practice_response',[s.c,user,2]);
 await rpc('finish_practice_response',[s.c,user,next.token,s.result]);
 expect(await rpc('claim_practice_response',[s.c,user,2])).toEqual({state:'graded',result:s.result});
 expect((await db.query('SELECT count(*)::int n FROM practice_question_answers WHERE question_id=$1',[s.q])).rows[0].n).toBe(1);
 expect((await db.query('SELECT questions_attempted,questions_correct FROM practice_set_progress WHERE set_id=$1',[s.parent])).rows[0]).toEqual({questions_attempted:1,questions_correct:1});
 await expect(s.save(2)).rejects.toThrow(/marked/);
});
it('an expired practice lease cannot overwrite the replacement result',async()=>{
 const s=await setup();await s.save();const old=await rpc('claim_practice_response',[s.c,user,1]);
 await db.query("UPDATE question_response_results SET marking_started_at=now()-interval '6 minutes' WHERE contract_id=$1",[s.c]);
 const active=await rpc('claim_practice_response',[s.c,user,1]);expect(active.token).not.toBe(old.token);
 await rpc('fail_practice_response',[s.c,user,old.token]);
 await expect(rpc('finish_practice_response',[s.c,user,old.token,s.result])).rejects.toThrow(/expired/);
 await rpc('finish_practice_response',[s.c,user,active.token,s.result]);
});
it('rolls back practice result, score and progress together on a storage failure',async()=>{
 const s=await setup();await s.save();const claim=await rpc('claim_practice_response',[s.c,user,1]);
 await db.exec("ALTER TABLE practice_set_progress ADD CONSTRAINT test_failure CHECK(questions_attempted<0) NOT VALID");
 try{await expect(rpc('finish_practice_response',[s.c,user,claim.token,s.result])).rejects.toThrow();}finally{await db.exec('ALTER TABLE practice_set_progress DROP CONSTRAINT test_failure');}
 expect((await db.query('SELECT * FROM practice_question_answers WHERE question_id=$1',[s.q])).rows).toHaveLength(0);
 expect((await db.query('SELECT status,result FROM question_response_results WHERE contract_id=$1',[s.c])).rows[0]).toEqual({status:'marking',result:null});
});
it.each(['choice','grid','cloze','fields'] as const)('marks an exam %s as one existing answer row and one private result',async kind=>{
 const s=await setup('exam',kind);await s.save();
 const claim=await rpc('claim_exam_responses',[s.parent,user,42]);expect(claim.state).toBe('claimed');
 const before=(await db.query('SELECT score,answer_text FROM student_answers WHERE question_id=$1',[s.q])).rows[0];expect(before.score).toBeNull();expect(JSON.parse(before.answer_text as string)).toEqual(s.envelope);
 await expect(s.save(1)).rejects.toThrow(/locked/);
 const results=[{question_id:s.q,score:2,is_correct:true,feedback:'2/2',response_result:s.result}];
 expect(await rpc('finish_exam_responses',[s.parent,user,claim.token,results,false])).toEqual({totalScore:2,totalMarks:2});
 expect((await db.query('SELECT status,total_score FROM exam_submissions WHERE exam_id=$1',[s.parent])).rows[0]).toEqual({status:'graded',total_score:'2'});
 expect((await db.query('SELECT count(*)::int n FROM student_answers WHERE question_id=$1',[s.q])).rows[0].n).toBe(1);
 expect((await db.query('SELECT result FROM question_response_results WHERE contract_id=$1',[s.c])).rows[0].result).toEqual(s.result);
 expect((await rpc('claim_exam_responses',[s.parent,user,0])).state).toBe('graded');
});
it('rolls back native exam grades if the structured result is missing',async()=>{
 const s=await setup('exam');await s.save();const claim=await rpc('claim_exam_responses',[s.parent,user,1]);
 await expect(rpc('finish_exam_responses',[s.parent,user,claim.token,[{question_id:s.q,score:2,is_correct:true,feedback:'2/2'}],false])).rejects.toThrow(/Incomplete structured/);
 expect((await db.query('SELECT status,total_score FROM exam_submissions WHERE exam_id=$1',[s.parent])).rows[0]).toEqual({status:'marking',total_score:null});
 expect((await db.query('SELECT score FROM student_answers WHERE question_id=$1',[s.q])).rows[0].score).toBeNull();
 await rpc('fail_exam_marking',[s.parent,user,claim.token]);
 expect((await db.query('SELECT status FROM exam_submissions WHERE exam_id=$1',[s.parent])).rows[0].status).toBe('marking_failed');
});
it('preserves the frozen answer when reclaiming an expired exam marking lease',async()=>{
 const s=await setup('exam');await s.save();const first=await rpc('claim_exam_responses',[s.parent,user,1]);
 await db.query("UPDATE exam_submissions SET marking_started_at=now()-interval '6 minutes' WHERE exam_id=$1",[s.parent]);
 const second=await rpc('claim_exam_responses',[s.parent,user,1]);expect(second.token).not.toBe(first.token);
 expect(JSON.parse((await db.query('SELECT answer_text FROM student_answers WHERE question_id=$1',[s.q])).rows[0].answer_text as string)).toEqual(s.envelope);
});

async function setupOptionalExam(allOptional = false) {
 const sections = [{ id: 'B', title: 'Section B', answerCount: 2, parentIds: ['2', '3', '4'] }];
 const parts = [
  { parentId: '1', questionNumber: '1', marks: 30 },
  { parentId: '2', questionNumber: '2(a)', marks: 10 },
  { parentId: '2', questionNumber: '2(b)', marks: 15 },
  { parentId: '3', questionNumber: '3', marks: 25 },
  { parentId: '4', questionNumber: '4', marks: 25 },
 ].slice(allOptional ? 1 : 0);
 return setupChoicePlan({ totalMarks: allOptional ? 50 : 80, choiceSections: sections, parts });
}

async function setupChoicePlan(plan: {
 totalMarks: number;
 mode?: string; exercises?: { languageMarks: number };
 choiceSections?: { id: string; title: string; answerCount: number; parentIds: string[] }[];
 parts: { parentId: string; questionNumber: string; marks: number }[];
}) {
 const exam = id();
 const context = { context_version: 2, resolved_by: 'server', profile_template: { plan } };
 await db.query('INSERT INTO exams(id,user_id,generation_context) VALUES($1,$2,$3)', [exam, user, JSON.stringify(context)]);
 const questions = [];
 for (const part of plan.parts) {
  const questionId = id();
  await db.query('INSERT INTO exam_questions(id,exam_id,marks,question_number,root_question_number) VALUES($1,$2,$3,$4,$5)',
   [questionId, exam, part.marks, part.questionNumber, part.parentId]);
  questions.push({ ...part, questionId });
 }
 const save = (parentIds: string[], revision: number) => rpc('save_exam_question_choices', [exam, user, parentIds, revision]);
 const claim = (revision: number) => rpc('claim_exam_responses', [exam, user, 42, revision]);
 const result = (question: typeof questions[number], score = question.marks) => ({
  question_id: question.questionId, score, is_correct: score === question.marks, feedback: 'Graded.',
 });
 return { exam, questions, save, claim, result };
}

it.each(['3', '4'])('freezes Geography Q1, Q%s and Q6 across retries, even when the first draft was Q3', async finalOption => {
 const exam = await setupChoicePlan({
  totalMarks: 120,
  choiceSections: [
   { id: 'B', title: 'Section B', answerCount: 1, parentIds: ['2', '3', '4'] },
   { id: 'C', title: 'Section C', answerCount: 1, parentIds: ['5', '6'] },
  ],
  parts: ['1', '2', '3', '4', '5', '6'].flatMap(parentId =>
   (['5', '6'].includes(parentId) ? [8, 20, 20] : [4, 6, 6, 20]).map((marks, i) => ({
    parentId, questionNumber: `${parentId}(${'abcd'[i]})`, marks,
   }))),
 });
 expect(await exam.save(['3'], 0)).toEqual({ selectedParentIds: ['3'], revision: 1 });
 expect(await exam.save(['3', '6'], 1)).toEqual({ selectedParentIds: ['3', '6'], revision: 2 });
 const draft = exam.questions.find(q => q.questionNumber === '3(a)')!;
 await db.query('INSERT INTO student_answers(exam_id,question_id,student_id,answer_text) VALUES($1,$2,$3,$4)',
  [exam.exam, draft.questionId, user, 'First draft']);
 let revision = 2;
 if (finalOption === '4') {
  for (const option of ['4', '3', '4']) {
   expect(await exam.save([option, '6'], revision)).toEqual({ selectedParentIds: [option, '6'], revision: revision + 1 });
   revision++;
  }
  // A delayed save and a stale submit must both leave the new choice intact.
  expect(await exam.save(['3', '6'], 3)).toEqual({ selectedParentIds: ['4', '6'], revision, conflict: true });
  expect(await exam.claim(3)).toMatchObject({ state: 'choice_conflict', choiceRevision: revision });
 }
 const counted = exam.questions.filter(q => ['1', finalOption, '6'].includes(q.parentId));
 const expected = { state: 'claimed', selectedQuestionIds: counted.map(q => q.questionId).sort(), totalMarks: 120 };
 const first = await exam.claim(revision);
 expect(first).toMatchObject(expected);
 await rpc('fail_exam_marking', [exam.exam, user, first.token]);
 await expect(exam.save(['2', '5'], revision)).rejects.toThrow(/locked/i);
 const retry = await exam.claim(revision);
 expect(retry).toMatchObject(expected);
 const results = counted.map(q => exam.result(q, q.questionId === draft.questionId ? 4 : 0));
 expect(await rpc('finish_exam_responses', [exam.exam, user, retry.token, results, false]))
  .toEqual({ totalMarks: 120, totalScore: finalOption === '3' ? 4 : 0 });
 expect((await db.query('SELECT answer_text, score FROM student_answers WHERE question_id=$1', [draft.questionId])).rows)
  .toEqual([{ answer_text: 'First draft', score: finalOption === '3' ? '4' : null }]);
});

it('freezes only selected whole questions at a verified revision and excludes other responses from the 80-mark result', async () => {
 const exam = await setupOptionalExam();
 const skipped = exam.questions[4];
 const compulsory = exam.questions[0];
 await db.query('INSERT INTO student_answers(exam_id,question_id,student_id,answer_text) VALUES($1,$2,$3,$4)',
  [exam.exam, skipped.questionId, user, 'A draft for a question I did not select.']);
 await db.query('INSERT INTO student_answers(exam_id,question_id,student_id,answer_text) VALUES($1,$2,$3,$4)',
  [exam.exam, compulsory.questionId, user, 'The submitted compulsory response.']);
 await expect(rpc('save_exam_question_choices', [exam.exam, other, ['2'], 0])).rejects.toThrow(/forbidden/i);
 await expect(exam.save(['2', '3', '4'], 0)).rejects.toThrow(/too many questions/i);
 await expect(exam.save(['1'], 0)).rejects.toThrow(/distinct optional questions/i);
 await expect(exam.save(['2', '2'], 0)).rejects.toThrow(/distinct optional questions/i);
 expect(await exam.save(['3', '2'], 0)).toEqual({ selectedParentIds: ['2', '3'], revision: 1 });
 expect(await exam.save(['2', '3'], 0)).toEqual({ selectedParentIds: ['2', '3'], revision: 1 });
 expect(await exam.save(['2', '4'], 0)).toEqual({ selectedParentIds: ['2', '3'], revision: 1, conflict: true });
 const conflict = { state: 'choice_conflict', selectedParentIds: ['2', '3'], choiceRevision: 1 };
 expect(await rpc('claim_exam_responses', [exam.exam, user, 42])).toEqual(conflict);
 expect(await exam.claim(0)).toEqual(conflict);
 expect((await db.query('SELECT status,exam_started_at,exam_choice_marking FROM exam_submissions WHERE exam_id=$1', [exam.exam])).rows[0])
  .toEqual({ status: 'in_progress', exam_started_at: expect.any(Date), exam_choice_marking: null });

 const counted = exam.questions.slice(0, 4);
 const expected = { state: 'claimed', selectedQuestionIds: counted.map(question => question.questionId).sort(), totalMarks: 80 };
 const first = await exam.claim(1);
 expect(first).toMatchObject(expected);
 expect(await exam.claim(1)).toEqual({ state: 'busy' });
 await rpc('fail_exam_marking', [exam.exam, user, first.token]);
 await expect(exam.save(['3', '4'], 1)).rejects.toThrow(/locked/i);
 await expect(db.query('UPDATE student_answers SET answer_text=$1 WHERE question_id=$2',
  ['A late change.', compulsory.questionId])).rejects.toThrow(/locked/i);
 const retry = await exam.claim(1);
 expect(retry).toMatchObject(expected);
 expect(retry.token).not.toBe(first.token);
 const finish = (token: string, rows: ReturnType<typeof exam.result>[]) => rpc('finish_exam_responses', [exam.exam, user, token, rows, false]);
 const scores = counted.map((question, index) => exam.result(question, index === 0 ? 24 : question.marks));
 await expect(finish(first.token, scores)).rejects.toThrow(/expired/i);
 await expect(finish(retry.token, [...scores.slice(0, 3), exam.result(skipped)])).rejects.toThrow(/invalid marking result/i);
 expect(await finish(retry.token, scores)).toEqual({ totalScore: 74, totalMarks: 80 });
 expect((await db.query('SELECT answer_text,score FROM student_answers WHERE question_id=$1', [compulsory.questionId])).rows[0])
  .toEqual({ answer_text: 'The submitted compulsory response.', score: '24' });
 expect((await db.query('SELECT score,feedback FROM student_answers WHERE question_id=$1', [skipped.questionId])).rows[0])
  .toEqual({ score: null, feedback: null });
});

it('keeps the achievable total when a timer expires with fewer selected questions', async () => {
 const exam = await setupOptionalExam();
 await exam.save(['4'], 0);
 const claim = await exam.claim(1);
 const attempted = [exam.questions[0], exam.questions[4]];
 expect(claim).toMatchObject({ state: 'claimed', selectedQuestionIds: attempted.map(question => question.questionId).sort(), totalMarks: 80 });
 expect(await rpc('finish_exam_responses', [exam.exam, user, claim.token, attempted.map(question => exam.result(question)), true]))
  .toEqual({ totalScore: 55, totalMarks: 80 });
});

it('freezes and records private structured responses only for the selected alternatives', async () => {
 const exam = await setupOptionalExam();
 const selected = exam.questions[3];
 const skipped = exam.questions[4];
 const contracts = new Map<string, string>();
 for (const question of [selected, skipped]) {
  const contract = id();
  const { definition, key, envelope } = responseFixture('choice');
  await db.query('INSERT INTO question_response_contracts(id,exam_question_id,definition,marking_key) VALUES($1,$2,$3,$4)',
   [contract, question.questionId, definition, key]);
  await rpc('save_question_response_draft', [contract, user, { ...envelope, questionId: question.questionId }, 0, id()]);
  contracts.set(question.questionId, contract);
 }
 await exam.save(['3'], 0);
 const claim = await exam.claim(1);
 expect((await db.query('SELECT question_id FROM student_answers WHERE exam_id=$1', [exam.exam])).rows)
  .toEqual([{ question_id: selected.questionId }]);
 await rpc('fail_exam_marking', [exam.exam, user, claim.token]);
 const { envelope } = responseFixture('choice');
 await expect(rpc('save_question_response_draft', [contracts.get(selected.questionId), user,
  { ...envelope, questionId: selected.questionId, value: { selectedIds: ['a', 'c'] } }, 1, id()])).rejects.toThrow(/locked/i);
 const retry = await exam.claim(1);
 expect(JSON.parse((await db.query('SELECT answer_text FROM student_answers WHERE question_id=$1', [selected.questionId])).rows[0].answer_text as string))
  .toEqual({ ...envelope, questionId: selected.questionId });
 const revision = responseFixture('choice').definition.revision;
 const rows = [exam.result(exam.questions[0], 0), {
  ...exam.result(selected, 18), response_result: { version: 1, definitionRevision: revision, score: 18, maxMarks: 25 },
 }];
 expect(await rpc('finish_exam_responses', [exam.exam, user, retry.token, rows, false])).toEqual({ totalScore: 18, totalMarks: 80 });
 expect((await db.query('SELECT contract_id FROM question_response_results WHERE contract_id=ANY($1::uuid[])', [[...contracts.values()]])).rows)
  .toEqual([{ contract_id: contracts.get(selected.questionId) }]);
 expect((await db.query('SELECT count(*)::int AS drafts FROM question_response_drafts WHERE contract_id=$1', [contracts.get(skipped.questionId)])).rows[0])
  .toEqual({ drafts: 1 });
});

it('can complete an entirely optional paper at zero without grading unselected questions', async () => {
 const exam = await setupOptionalExam(true);
 const claim = await exam.claim(0);
 expect(claim).toMatchObject({ state: 'claimed', selectedQuestionIds: [], totalMarks: 50 });
 expect(await rpc('finish_exam_responses', [exam.exam, user, claim.token, [], true])).toEqual({ totalScore: 0, totalMarks: 50 });
});

it('refuses to claim an optional paper whose printed question root no longer matches the plan', async () => {
 const exam = await setupOptionalExam();
 await db.query("UPDATE exam_questions SET root_question_number='3' WHERE id=$1", [exam.questions[1].questionId]);
 await expect(exam.claim(0)).rejects.toThrow(/saved exam questions no longer match their choice plan/i);
});

it('weights a mixed paper once after a failed marking lease, including both objective marks', async () => {
 const exam = await setupChoicePlan({
  totalMarks: 20, mode: 'full_mock', exercises: { languageMarks: 2 },
  parts: [
   { parentId: '1', questionNumber: '1(a)', marks: 1 },
   { parentId: '1', questionNumber: '1(b)', marks: 1 },
   { parentId: '1', questionNumber: '1(c)', marks: 2 },
   { parentId: '2', questionNumber: '2', marks: 5 },
   { parentId: '3', questionNumber: '3', marks: 5 },
   { parentId: '4', questionNumber: '4', marks: 6 },
  ],
 });
 const first = await rpc('claim_exam_responses', [exam.exam, user, 60]);
 await rpc('fail_exam_marking', [exam.exam, user, first.token]);
 const retry = await rpc('claim_exam_responses', [exam.exam, user, 60]);
 const grades = exam.questions.map((q, i) => exam.result(q, i === 4 ? 3 : q.marks));
 const finish = (token: string) => rpc('finish_language_assessment',
   [exam.exam, user, token, grades, false, 1, 'Rédaction précise.']);
 await expect(finish(first.token)).rejects.toThrow();
 expect(await finish(retry.token)).toEqual({ totalMarks: 20, totalScore: 17.2 });
 await expect(finish(retry.token)).rejects.toThrow();
 const {rows} = await db.query('SELECT raw_score,weighted_score,language_score,total_score FROM exam_submissions JOIN exam_language_results ON submission_id=id WHERE exam_id=$1', [exam.exam]);
 expect(rows).toHaveLength(1);
 expect(Object.values(rows[0]).map(Number)).toEqual([18, 16.2, 1, 17.2]);
});

it.each([[4,16.4],[5,20]])('includes language inside the total in one atomic marking transaction (raw %i per exercise)', async (score, expected) => {
 const exam = await setupChoicePlan({
  totalMarks:20, mode:'full_mock', exercises:{languageMarks:2},
  parts:['1','2','3','4'].map(n=>({parentId:n,questionNumber:n,marks:5})),
 });
 const claim=await rpc('claim_exam_responses',[exam.exam,user,60]);
 const args=[exam.exam,user,claim.token,exam.questions.map(q=>exam.result(q,score)),false];
 await expect(rpc('finish_language_assessment',[...args,3,'Invalid'])).rejects.toThrow(/Invalid paper/);
 expect((await db.query('SELECT total_score FROM exam_submissions WHERE exam_id=$1',[exam.exam])).rows[0].total_score).toBeNull();
 expect(await rpc('finish_language_assessment',[...args,2,'Rédaction précise.'])).toEqual({totalMarks:20,totalScore:expected});
 const {rows}=await db.query('SELECT total_score,raw_score,weighted_score,language_score,feedback FROM exam_submissions JOIN exam_language_results ON submission_id=id WHERE exam_id=$1',[exam.exam]);
 expect(rows[0]).toMatchObject({language_score:2, feedback:'Rédaction précise.'});
 expect(Number(rows[0].total_score)).toBe(expected);
 expect(Number(rows[0].weighted_score)).toBeCloseTo(expected-2);
 expect(Number(rows[0].raw_score)).toBe(score*4);
 await expect(rpc('finish_language_assessment',[...args,1,'Late'])).rejects.toThrow();
});
