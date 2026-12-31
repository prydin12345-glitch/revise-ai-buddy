// @vitest-environment node
import { readFileSync } from 'node:fs';
import { randomUUID as id } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { responseFixture, responseUser as user, responseOther as pupil } from './response-foundation-fixtures';
import { markResponse } from '../functions/_shared/response-marking';

let db: PGlite;
const sql = (path: string) => readFileSync(path, 'utf8');

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('request.jwt.claim.sub',true)::uuid$$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    SELECT set_config('request.jwt.claim.sub','${user}',false);
    CREATE FUNCTION public.can_read_exam_solutions(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
    INSERT INTO auth.users VALUES ('${user}'),('${pupil}');
    CREATE TABLE exams(id uuid PRIMARY KEY, user_id uuid, generation_context jsonb, deadline timestamptz);
    CREATE TABLE exam_questions(id uuid PRIMARY KEY,exam_id uuid REFERENCES exams,marks integer,question_number text,root_question_number text);
    CREATE TABLE exam_submissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),exam_id uuid,student_id uuid,status text,
      submitted_at timestamptz,marking_token uuid,marking_started_at timestamptz,marking_error text,total_score numeric(5,2),total_marks integer,
      time_taken_seconds integer,time_remaining_seconds integer,is_late boolean,exam_started_at timestamptz,last_accessed_at timestamptz,
      UNIQUE(exam_id,student_id));
    CREATE TABLE student_answers(exam_id uuid,question_id uuid,student_id uuid,answer_text text,answer_latex text,answer_format text,
      table_answers jsonb,score numeric(5,2),is_correct boolean,feedback text,submitted_at timestamptz,UNIQUE(question_id,student_id));
    CREATE TABLE practice_question_sets(id uuid PRIMARY KEY,user_id uuid);
    CREATE TABLE practice_questions(id uuid PRIMARY KEY,set_id uuid REFERENCES practice_question_sets,marks integer);
    CREATE TABLE practice_question_answers(user_id uuid,set_id uuid,question_id uuid,answer_text text,score numeric,is_correct boolean,
      feedback text,submitted_at timestamptz,updated_at timestamptz,UNIQUE(user_id,question_id));
    CREATE TABLE practice_set_progress(user_id uuid,set_id uuid,questions_attempted integer,questions_correct integer,
      last_accessed_at timestamptz,updated_at timestamptz,UNIQUE(user_id,set_id));
    CREATE FUNCTION exam_access_info(p_exam_id uuid, p_user_id uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
      SELECT jsonb_build_object('hasAccess',p_user_id IN (user_id,'${pupil}'), 'isOwner',p_user_id=user_id,
        'gradesReleased',p_user_id=user_id, 'deadline',deadline) FROM public.exams WHERE id=p_exam_id
    $$;
  `);
  const foundations = sql('supabase/migrations/20260913090000_launch_foundations.sql');
  await db.exec(foundations.slice(foundations.indexOf('CREATE VIEW public.exam_question_metadata'),
    foundations.indexOf('ALTER TABLE public.exam_submissions ADD COLUMN marking_token')));
  await db.exec(foundations.slice(foundations.indexOf('CREATE OR REPLACE FUNCTION public.guard_exam_answer_write'),
    foundations.indexOf('COMMIT;\n',foundations.indexOf('CREATE OR REPLACE FUNCTION public.guard_exam_answer_write'))));
  for (const path of [
    'supabase/migrations/20261001131717_ee27d7cc-f2f3-45a6-9739-2d8aeff5ccc6.sql',
    'drizzle/migrations/0000_response_formats.sql',
    'drizzle/migrations/0010_exam_question_choices.sql',
    'drizzle/migrations/0014_paper_language_result.sql',
    'supabase/migrations/20261228030000_frozen_exam_marking.sql',
  ]) await db.exec(sql(path));
}, 90_000);
afterAll(async () => db?.close());

async function rpc(name: string, ...params: unknown[]) {
  await db.exec('SET ROLE service_role');
  try {
    const query = 'SELECT ' + name + '(' + params.map((_, i) => '$' + (i + 1)).join(',') + ') result';
    const { rows } = await db.query<{result: Record<string, any>}>(query, params);
    return rows[0].result;
  } finally {
    await db.exec('RESET ROLE');
  }
}

async function paper(kind: 'ordinary' | 'optional' | 'language' = 'ordinary') {
  const exam = id();
  const questions = [id(), ...(kind === 'optional' ? [id(),id()] : [])];
  const parts = questions.map((_, i) => ({parentId:String(i+1), questionNumber:String(i+1), marks:kind === 'language' ? 20 : 2}));
  const plan = kind === 'optional' ? {
    totalMarks:4, parts, choiceSections:[{id:'b',title:'Section B',parentIds:['2','3'],answerCount:1}],
  } : kind === 'language' ? {
    totalMarks:20, mode:'full_mock',exercises:{languageMarks:2}, parts,
  } : null;
  await db.query('INSERT INTO exams(id,user_id,generation_context) VALUES ($1,$2,$3)',
    [exam,user,plan && {resolved_by:'server',context_version:2,profile_template:{plan}}]);
  for (const [i,q] of questions.entries()) {
    await db.query('INSERT INTO exam_questions VALUES($1,$2,$3,$4,$4)',[q,exam,parts[i].marks,parts[i].questionNumber]);
  }
  return {
    exam, questions,
    begin: (method:string, rev:number|null=null, time=123) => rpc('begin_exam_submission',exam,user,time,rev,method),
    save: (scores:Record<string, number>, rev=0) => rpc('save_self_marks',exam,user,rev,scores),
    finish: (scores:Record<string, number>, rev:number|null, token:string|null=null, extra={}) => {
      const results = Object.entries(scores).filter(([q]) => q!=='__language').map(([question_id,score]) => ({
        question_id, score, feedback:'Saved.', is_correct:false, ...extra,
      }));
      return rpc('complete_exam_submission',exam,user,token,results,false,scores.__language ?? null,
        scores.__language != null ? 'Language' : null,rev);
    },
    read: async () => (await db.query('SELECT * FROM exam_submissions WHERE exam_id=$1 AND student_id=$2',[exam,user])).rows[0],
  };
}

it.each(['authenticated','anon'])('keeps new RPCs private to service workers (%s)', async role => {
  await db.exec('SET ROLE ' + role);
  try {
    for (const command of [
      'begin_exam_submission(NULL,NULL,NULL,NULL,NULL)',
      'save_self_marks(NULL,NULL,NULL,NULL)',
      'complete_exam_submission(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)',
    ]) await expect(db.query('SELECT ' + command)).rejects.toThrow(/permission denied/i);
  } finally {
    await db.exec('RESET ROLE');
  }
});

it('blocks unassigned students and keeps unreleased assigned answers private', async () => {
  const t = await paper();
  await expect(rpc('begin_exam_submission',t.exam,id(),0,null,'ai')).rejects.toThrow(/Forbidden/);
  await expect(rpc('begin_exam_submission',t.exam,pupil,0,null,'self')).rejects.toThrow(/Forbidden/);
  expect(await rpc('begin_exam_submission',t.exam,pupil,0,null,'freeze')).toMatchObject({state:'frozen'});
  await expect(rpc('begin_exam_submission',t.exam,pupil,0,null,'self')).rejects.toThrow(/Forbidden/);
  expect(await rpc('begin_exam_submission',t.exam,pupil,0,null,'ai')).toMatchObject({state:'claimed'});
});

it('locks timed answers before choosing a method, preserving the original clock and submitted date', async () => {
  const t = await paper();
  const q = t.questions[0];
  await db.query("INSERT INTO student_answers VALUES ($1,$2,$3,'work','\\frac{1}{2}','latex','{}')",[t.exam,q,user]);
  await db.query("UPDATE exams SET deadline=now()-interval '1 day' WHERE id=$1",[t.exam]);
  expect(await t.begin('freeze')).toEqual({state:'frozen',method:'pending',isLate:true});
  const frozen = await t.read();
  expect(frozen).toMatchObject({status:'submitted',marking_method:'pending',time_taken_seconds:123,is_late:true});
  await rpc('save_exam_progress_secure',t.exam,user,300);
  expect((await t.read()).time_remaining_seconds).toBeNull();
  expect(await t.begin('freeze',null,999)).toEqual({state:'frozen',method:'pending',isLate:true});
  await expect(db.query("UPDATE student_answers SET answer_latex='late edit' WHERE question_id=$1",[q])).rejects.toThrow(/locked/);
  await expect(db.query("UPDATE student_answers SET table_answers='[1]' WHERE question_id=$1",[q])).rejects.toThrow(/locked/);
  await expect(t.save({[q]:1})).rejects.toThrow(/locked/);
  expect(await t.begin('self')).toMatchObject({state:'self'});
  expect(await t.begin('ai')).toMatchObject({state:'self'});
  expect(await rpc('claim_exam_responses',t.exam,user,0)).toMatchObject({state:'busy'});
  const scores = {[q]:1.5};
  expect(await t.save(scores)).toEqual({marks:scores,revision:1,conflict:false});
  expect(await t.save(scores)).toMatchObject({revision:1,conflict:false});
  expect(await t.save({[q]:2})).toEqual({marks:scores,revision:1,conflict:true});
  await expect(t.finish(scores,0)).rejects.toThrow(/changed/);
  await expect(t.finish({[q]:2},1)).rejects.toThrow(/differ/);
  expect(await t.finish(scores,1)).toEqual({totalScore:1.5,totalMarks:2});
  expect(await t.finish(scores,1)).toEqual({totalScore:1.5,totalMarks:2,alreadyGraded:true});
  await expect(t.save({[q]:0},1)).rejects.toThrow(/locked/);
  expect(await t.read()).toMatchObject({id:frozen.id,submitted_at:frozen.submitted_at,status:'graded',
    marking_method:'self',time_taken_seconds:123,is_late:true});
});

it('rejects false totals, unselected and fractional-overprecision marks and missing required rows', async () => {
  const t = await paper('optional');
  const [a,b,c] = t.questions;
  await rpc('save_exam_question_choices',t.exam,user,['3'],0);
  expect(await t.begin('self',0)).toMatchObject({state:'choice_conflict'});
  expect(await t.begin('self',1)).toMatchObject({state:'self',selectedQuestionIds:[a,c].sort(),totalMarks:4});
  await expect(rpc('save_exam_question_choices',t.exam,user,['2'],1)).rejects.toThrow(/locked/);
  for (const scores of [{[b]:1},{[a]:2.5},{[a]:-1},{[a]:0.555},{[id()]:0},{__language:1}]) {
    await expect(t.save(scores)).rejects.toThrow(/Invalid/);
  }
  await t.save({[a]:1});
  await expect(t.finish({[a]:1},1)).rejects.toThrow(/Incomplete/);
  expect((await t.read()).status).toBe('submitted');
  await t.save({[a]:1,[c]:0},1);
  expect(await t.finish({[a]:1,[c]:0},2)).toEqual({totalScore:1,totalMarks:4});
  const upgrade = await t.begin('upgrade');
  expect(upgrade).toMatchObject({state:'claimed',totalMarks:4,selectedQuestionIds:[a,c].sort()});
  expect(await t.begin('upgrade')).toMatchObject({state:'busy'});
  await rpc('fail_exam_marking',t.exam,user,upgrade.token);
  expect(await t.read()).toMatchObject({status:'graded',marking_method:'self',total_score:'1.00'});
  const retry = await t.begin('upgrade');
  await expect(t.finish({[a]:1,[c]:2},null,upgrade.token)).rejects.toThrow(/expired/);
  await rpc('fail_exam_marking',t.exam,user,upgrade.token);
  expect(await t.finish({[a]:1,[c]:2},null,retry.token)).toEqual({totalScore:3,totalMarks:4});
  expect(await t.begin('upgrade')).toMatchObject({state:'graded',method:'ai'});
  expect((await db.query('SELECT status,marking_method FROM exam_submissions WHERE exam_id=$1',[t.exam])).rows)
    .toEqual([{status:'graded',marking_method:'ai'}]);
});

it('retains structured responses after a failed AI call even on compulsory-only papers', async () => {
  const t = await paper(), c = id();
  const q = t.questions[0];
  const {definition,key,envelope} = responseFixture('grid');
  envelope.questionId=q;
  await db.query('INSERT INTO question_response_contracts(id,exam_question_id,definition,marking_key) VALUES ($1,$2,$3,$4)',
    [c,q,definition,key]);
  const save = (rev:number) => rpc('save_question_response_draft',c,user,envelope,rev,id());
  await save(0);
  const first = await t.begin('ai');
  await rpc('fail_exam_marking',t.exam,user,first.token);
  await rpc('save_exam_progress_secure',t.exam,user,300);
  expect((await t.read()).time_remaining_seconds).toBeNull();
  await expect(save(1)).rejects.toThrow(/locked/);
  await expect(db.query("UPDATE student_answers SET answer_text='late edit' WHERE question_id=$1",[q])).rejects.toThrow(/locked/);
  const next = await t.begin('ai',null,999);
  const response_result = await markResponse({questionId:q,marks:2,definition,key,response:envelope},async () => {
    throw Error('A grid requires no rubric call');
  });
  expect(await t.finish({[q]:2},null,next.token,{response_result})).toEqual({totalScore:2,totalMarks:2});
  expect(await t.read()).toMatchObject({status:'graded',time_taken_seconds:123,marking_method:'ai'});
  expect((await db.query('SELECT response FROM question_response_results WHERE contract_id=$1',[c])).rows)
    .toEqual([{response:envelope}]);
});

it('weights language once on a self grade and replaces it once for an upgrade', async () => {
  const t = await paper('language');
  const q = t.questions[0];
  await t.begin('self');
  await expect(t.save({[q]:15,__language:0.5})).rejects.toThrow(/Invalid/);
  await t.save({[q]:15});
  await expect(t.finish({[q]:15},1)).rejects.toThrow(/Missing language/);
  const scores = {[q]:15,__language:1};
  await t.save(scores,1);
  expect(await t.finish(scores,2)).toEqual({totalScore:14.5,totalMarks:20});
  const upgrade = await t.begin('upgrade');
  expect(await t.finish({[q]:18,__language:2},null,upgrade.token)).toEqual({totalScore:18.2,totalMarks:20});
  expect((await db.query('SELECT weighted_score,language_score FROM exam_language_results WHERE submission_id=$1',[(await t.read()).id])).rows)
    .toEqual([{weighted_score:'16.20',language_score:2}]);
});

it('leaves previously graded work untouched and forbids creating upgrade requests for it', async () => {
  const t = await paper();
  await db.query("INSERT INTO exam_submissions(exam_id,student_id,status,total_score) VALUES($1,$2,'graded',2)",[t.exam,user]);
  for (const method of ['freeze','ai','upgrade','self']) expect(await t.begin(method)).toMatchObject({state:'graded'});
  expect(await t.read()).toMatchObject({status:'graded',marking_method:null,total_score:'2.00'});
});

it('exposes just the marking method through owner metadata with the existing grade-release filter', async () => {
  const t = await paper(), q = t.questions[0];
  await t.begin('self');
  await t.save({[q]:2});
  await t.finish({[q]:2},1);
  await rpc('begin_exam_submission',t.exam,pupil,0,null,'freeze');
  await db.exec('SET ROLE authenticated');
  try {
    const {rows} = await db.query('SELECT * FROM exam_submission_metadata WHERE exam_id=$1',[t.exam]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({student_id:user,marking_method:'self',total_score:null,total_marks:null});
    expect(rows[0]).not.toHaveProperty('self_marks');
    expect(rows[0]).not.toHaveProperty('marking_token');
  } finally {
    await db.exec('RESET ROLE');
  }
});

it('fails closed on an unrecognised existing submission and on nonexistent exams', async () => {
  const t = await paper();
  await db.query('INSERT INTO exam_submissions(exam_id,student_id,status) VALUES($1,$2,NULL)',[t.exam,user]);
  await expect(t.begin('self')).rejects.toThrow(/status/i);
  await expect(rpc('begin_exam_submission',id(),user,0,null,'self')).rejects.toThrow(/Forbidden/);
});

describe('private released review and mark reports', () => {
  const owner = id(), other = id();
  beforeAll(async () => {
    await db.exec(`
      INSERT INTO auth.users VALUES ('${owner}'),('${other}');
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT current_setting('role')$$;
      ALTER TABLE exams ADD assigned_by uuid, ADD grade_released boolean, ADD title text;
      ALTER TABLE exam_questions ADD question_text text, ADD correct_answer text;
      ALTER TABLE student_answers ADD is_flagged boolean, ADD flagged_at timestamptz;
      CREATE TABLE exam_assignments(exam_id uuid,assigned_by uuid,target_id uuid,assignment_type text,
        release_date timestamptz,deadline timestamptz,is_active boolean,is_grades_released boolean);
      CREATE TABLE group_members(student_id uuid,group_id uuid,is_active boolean);
      CREATE TABLE student_groups(id uuid,tutor_id uuid,is_active boolean);
    `);
    await db.exec(sql('supabase/migrations/20261231010000_marked_review.sql'));
    const access = sql('supabase/migrations/20260913090000_launch_foundations.sql');
    await db.exec(access.slice(access.indexOf('CREATE OR REPLACE FUNCTION public.can_read_exam_solutions'),
      access.indexOf('-- Restrictive policies')));
    await db.exec(sql('supabase/migrations/20261231020000_mark_reports.sql'));
  });
  async function asUser(actor:string, fn:string, ...args:unknown[]) {
    await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${actor}',false)`);
    try {
      const rows = await db.query<{r:any}>(`SELECT ${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args);
      return rows.rows[0].r;
    } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','${user}',false)`); }
  }
  const inbox = (actor:string, open?:string) => asUser(actor,'mark_report_inbox',open ?? null);

  it('locks flags at hand-in before teacher release, rejects early reports and hides withdrawn marks even after send', async () => {
    const {exam,questions:[q]} = await paper(), session = id();
    await db.query(`INSERT INTO exam_assignments(exam_id,assigned_by,target_id,assignment_type,is_active,is_grades_released,marks_release_date)
      VALUES ($1,$2,$3,'individual',true,true,now()+interval '1 day')`,[exam,user,pupil]);
    await db.query('UPDATE exams SET grade_released=true WHERE id=$1',[exam]);
    await asUser(pupil,'save_exam_flag',exam,q,false);
    const start = (method:string, flags:string[]) => rpc('begin_flagged_exam_submission',exam,pupil,12,null,method,flags);
    expect(await start('freeze',[q])).toMatchObject({state:'frozen'});
    const {token} = await start('ai',[]);
    await expect(asUser(pupil,'save_exam_flag',exam,q,false)).rejects.toThrow(/flag/);
    const points = [{text:'A',worth:1,earned:1},{text:'B',worth:1,earned:0}];
    const finish = (mark_points:unknown) => rpc('complete_exam_submission',exam,pupil,token,
      [{question_id:q,score:1,feedback:'Saved.',is_correct:false,mark_points}],false,null,null,null);
    await expect(finish([{text:'A',worth:2,earned:2}])).rejects.toThrow(/reconcile/);
    await finish(points);
    expect((await db.query('SELECT is_flagged,mark_points,feedback FROM student_answers WHERE question_id=$1',[q])).rows[0])
      .toMatchObject({is_flagged:true,mark_points:points,feedback:'Saved.'});
    const {review_version:v} = (await db.query('SELECT review_version FROM exam_submissions WHERE exam_id=$1',[exam])).rows[0];
    const report = (action:string, rev=0, request=id()) => asUser(pupil,'student_mark_reports',exam,v,session,action,q,'Please check',rev,request);
    expect(await asUser(pupil,'can_read_exam_solutions',exam)).toBe(false);
    await expect(report('save')).rejects.toThrow(/unavailable/);
    await db.query("UPDATE exam_assignments SET marks_release_date=now()-interval '1 second' WHERE exam_id=$1",[exam]);
    const request = id();
    expect(await report('save',0,request)).toEqual({revision:1});
    expect(await report('save',0,request)).toEqual({revision:1});
    expect(await inbox(user)).toEqual([]);
    await report('leave'); await report('leave');
    const [item] = await inbox(user);
    expect(item).toEqual({id:expect.any(String),opened:false});
    await db.query('UPDATE exams SET grade_released=false WHERE id=$1',[exam]);
    await db.query('UPDATE exam_assignments SET is_grades_released=false WHERE exam_id=$1',[exam]);
    await expect(inbox(user,item.id)).rejects.toThrow(/unavailable/);
    await expect(report('list')).rejects.toThrow(/unavailable/);
    await db.query('UPDATE exam_assignments SET is_grades_released=true WHERE exam_id=$1',[exam]);
    await expect(inbox(other,item.id)).rejects.toThrow(/unavailable/);
    expect(await report('save',1)).toEqual({revision:2});
    await expect(report('undo',1)).rejects.toThrow(/changed/);
    expect(await report('undo',2)).toEqual({revision:3});
    expect(await inbox(user)).toEqual([]);
    await report('save',3);
    await report('leave');
    expect(await inbox(user,item.id)).toMatchObject({note:'Please check',score:1});
    await expect(report('undo',4)).rejects.toThrow(/opened/);
    await expect(report('save',4)).rejects.toThrow(/opened/);
    expect((await db.query('SELECT total_score FROM exam_submissions WHERE exam_id=$1',[exam])).rows[0].total_score).toBe('1.00');
  });

  it('routes only eligible points to the configured owner after lost exit, excluding drawings, unselected and stale grades',async()=>{
    const t=await paper('optional'), [first,second,third]=t.questions;
    await db.query('INSERT INTO mark_report_owner(user_id) VALUES ($1)',[owner]);
    for(const q of t.questions) await db.query('INSERT INTO student_answers VALUES ($1,$2,$3,$4)',[t.exam,q,user,q===first?'drawing:abc':'answer']);
    await rpc('save_exam_question_choices',t.exam,user,['2'],0);
    const {token}=await t.begin('ai',1);
    await t.finish({[first]:1,[second]:1},null,token);
    const version=(await t.read()).review_version;
    const save=(q:string)=>asUser(user,'student_mark_reports',t.exam,version,id(),'save',q,'',0,id());
    await expect(save(first)).rejects.toThrow(/Invalid/);
    await expect(save(third)).rejects.toThrow(/Invalid/);
    await save(second);
    await db.query("UPDATE mark_reports SET deliver_at=now()-interval '1 second' WHERE exam_id=$1",[t.exam]);
    expect(await inbox(owner)).toHaveLength(1);
    expect(await inbox(other)).toHaveLength(0);
    await db.query("UPDATE student_answers SET score=0 WHERE question_id=$1",[second]);
    await expect(save(second)).rejects.toThrow(/unavailable/);
    expect(await inbox(owner)).toHaveLength(0);
    await db.query('DELETE FROM exam_questions WHERE id=$1',[second]);
    expect((await db.query('SELECT id FROM mark_reports WHERE exam_id=$1',[t.exam])).rows).toHaveLength(0);
  });

  it('preserves the saved choice revision and rolls back flag writes on a conflict', async()=>{
    const t=await paper('optional');
    await rpc('save_exam_question_choices',t.exam,user,['2'],0);
    await expect(rpc('begin_flagged_exam_submission',t.exam,user,10,0,'freeze',[t.questions[0]])).rejects.toThrow(/Choices changed/);
    expect((await db.query('SELECT * FROM student_answers WHERE exam_id=$1 AND is_flagged',[t.exam])).rows).toHaveLength(0);
    expect((await t.read()).exam_choice_revision).toBe(1);
    await expect(rpc('begin_flagged_exam_submission',t.exam,user,10,1,'freeze',[id()])).rejects.toThrow(/Invalid question flags/);
  });

  it('rejects self-grade reports and direct student table access', async()=>{
    const t=await paper(), [q]=t.questions;
    await t.begin('self'); await t.save({[q]:1}); await t.finish({[q]:1},1);
    await expect(asUser(user,'student_mark_reports',t.exam,(await t.read()).review_version,id(),'list')).rejects.toThrow(/unavailable/);
    await db.exec('SET ROLE authenticated');
    try { await expect(db.query('SELECT * FROM mark_reports')).rejects.toThrow(/permission denied/); }
    finally { await db.exec('RESET ROLE'); }
  });
});
