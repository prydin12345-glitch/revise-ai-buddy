// @vitest-environment node
import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {responseFixture,responseUser as user,responseOther as other} from './response-foundation-fixtures';
let db:PGlite;let serial=100;const id=()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`;
const context={resolved_by:'server',response_formats:'interactive_v1'};
beforeAll(async()=>{
 db=new PGlite();await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$SELECT current_setting('request.jwt.claim.role',true)$$;
 CREATE TYPE exam_status AS ENUM ('draft','published','archived');
 CREATE TABLE exams(id uuid PRIMARY KEY,user_id uuid,generation_context jsonb,status exam_status,
   insert_figures jsonb,paper_blueprint jsonb,extraction_status text,total_questions_extracted integer);
 CREATE TABLE exam_question_drafts(id uuid PRIMARY KEY,exam_id uuid,question_number text,question_text text,marks integer,correct_answer text,diagram_config jsonb);
 CREATE TABLE exam_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),exam_id uuid REFERENCES exams ON DELETE CASCADE,
   question_number text,root_question_number text,question_text text,marks integer,correct_answer text,diagram_config jsonb,created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE practice_question_sets(id uuid PRIMARY KEY,user_id uuid,generation_context jsonb,extraction_status text,extraction_error text,total_questions_generated integer);
 CREATE TABLE practice_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),set_id uuid REFERENCES practice_question_sets,question_number text,question_text text,marks integer,correct_answer text,diagram_config jsonb,created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE exam_submissions(exam_id uuid,student_id uuid,status text);
 CREATE TABLE student_answers(exam_id uuid,question_id uuid,student_id uuid);
 CREATE TABLE practice_question_answers(set_id uuid,question_id uuid,user_id uuid,score integer);
 CREATE FUNCTION exam_access_info(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"hasAccess":true}'::jsonb$$;
 GRANT SELECT,UPDATE ON exams TO authenticated;
 INSERT INTO auth.users VALUES('${user}'),('${other}');`);
 await db.exec(readFileSync('docs/pending-migrations/20261001090000_response_foundation.sql','utf8'));
 await db.exec(readFileSync('drizzle/migrations/0001_response_generation.sql','utf8'));
 await db.exec(readFileSync('drizzle/migrations/0010_exam_question_choices.sql','utf8'));
 await db.exec(readFileSync('drizzle/migrations/0011_publish_optional_exams.sql','utf8'));
});
afterAll(async()=>db?.close());
async function rpc(source:string,parent:string,rows:any[],owner=user,ctx:any=context,role='service_role'){
 await db.exec(`SET ROLE ${role}`);try {const result=await db.query('SELECT commit_generated_responses($1,$2,$3,$4,$5) AS result',[source,parent,owner,ctx,rows]);return (result.rows[0] as any).result;}finally{await db.exec('RESET ROLE');}
}
async function setup(source='practice'){
 const parent=id(),draft=id(),f=responseFixture('grid');f.definition.resourceIds=[];
 const q={question_number:'1(a)',question_text:'Tick the cells.',marks:2,correct_answer:null,diagram_config:null,[source==='exam'?'exam_id':'set_id']:parent};
 const sourceDraft={id:draft,question_text:q.question_text,marks:2,correct_answer:'original private key',diagram_config:null,options:null,table_data:null,question_type:null,topic_tag:null};
 if(source==='exam'){
 await db.query('INSERT INTO exams(id,user_id,generation_context,status) VALUES($1,$2,$3,$4)',[parent,user,context,'draft']);
 await db.query('INSERT INTO exam_question_drafts VALUES($1,$2,$3,$4,$5,$6,$7)',[draft,parent,'1(a)',q.question_text,2,sourceDraft.correct_answer,null]);
 await db.query('INSERT INTO question_response_generation_drafts(draft_id,source_snapshot,carrier) VALUES($1,$2,$3)',[draft,sourceDraft,{format:'examly_response_v1',original_answer:sourceDraft.correct_answer,definition:f.definition,key:f.key}]);
 }else await db.query('INSERT INTO practice_question_sets(id,user_id,generation_context,extraction_status) VALUES($1,$2,$3,$4)',[parent,user,context,'extracting']);
 return {parent,rows:[{question:q,response:{definition:f.definition,key:f.key},...(source==='exam'?{sourceDraft}:{})}]};
}
it.each(['anon','authenticated'])('forbids %s from calling the generation commit',async role=>{const s=await setup();await expect(rpc('practice',s.parent,s.rows,user,context,role)).rejects.toThrow('permission denied');});
it.each(['exam','practice'])('commits %s questions and private contracts together, preserves defaults and replays without new IDs',async source=>{
 const s=await setup(source);expect(await rpc(source,s.parent,s.rows)).toEqual({count:1,replayed:false});
 const table=source==='exam'?'exam_questions':'practice_questions',column=source==='exam'?'exam_id':'set_id';
 const rows=(await db.query(`SELECT * FROM ${table} WHERE ${column}=$1`,[s.parent])).rows;expect(rows).toHaveLength(1);expect(rows[0].correct_answer).toBeNull();expect(rows[0].created_at).toBeTruthy();
 const c=(await db.query(`SELECT * FROM question_response_contracts WHERE ${source==='exam'?'exam_question_id':'practice_question_id'}=$1`,[rows[0].id])).rows[0];expect(c.marking_key).toEqual(s.rows[0].response.key);
 expect(await rpc(source,s.parent,s.rows)).toEqual({count:1,replayed:true});expect((await db.query(`SELECT id FROM ${table} WHERE ${column}=$1`,[s.parent])).rows[0].id).toBe(rows[0].id);
});
it('rolls back the entire quiz if a later contract fails, including its completion status',async()=>{
 const s=await setup();const second=structuredClone(s.rows[0]);second.question.question_number='2';second.response.key.maxMarks=99;
 await expect(rpc('practice',s.parent,[...s.rows,second])).rejects.toThrow('Invalid response contract');
 expect((await db.query('SELECT * FROM practice_questions WHERE set_id=$1',[s.parent])).rows).toHaveLength(0);
 expect((await db.query('SELECT extraction_status FROM practice_question_sets WHERE id=$1',[s.parent])).rows[0].extraction_status).toBe('extracting');
});
it('refuses a foreign owner, changed snapshot and foreign parent without writing',async()=>{
 const s=await setup();await expect(rpc('practice',s.parent,s.rows,other)).rejects.toThrow('owner');await expect(rpc('practice',s.parent,s.rows,user,{})).rejects.toThrow('snapshot');
 const rows=structuredClone(s.rows);rows[0].question.set_id=id();await expect(rpc('practice',s.parent,rows)).rejects.toThrow('parent');
});
it('refuses duplicate numbers, unknown columns and public private-key remnants',async()=>{
 for(const defect of ['duplicate','column','key']){const s=await setup();if(defect==='duplicate')s.rows.push(structuredClone(s.rows[0]));if(defect==='column')(s.rows[0].question as any).not_a_column=true;if(defect==='key')s.rows[0].question.correct_answer='private' as any;await expect(rpc('practice',s.parent,s.rows)).rejects.toThrow();}
});
it('rejects changed exam drafts and mismatched marks before publication',async()=>{
 const s=await setup('exam');await db.query('UPDATE exam_question_drafts SET question_text=$1 WHERE exam_id=$2',['A revised task.',s.parent]);await expect(rpc('exam',s.parent,s.rows)).rejects.toThrow('Source draft changed');
 const t=await setup('exam');t.rows[0].question.marks=3;await expect(rpc('exam',t.parent,t.rows)).rejects.toThrow('marks changed');
});
it('will not replace a started exam or a quiz with an answer',async()=>{
 const e=await setup('exam');await db.query('INSERT INTO exam_submissions VALUES($1,$2,$3)',[e.parent,user,'in_progress']);await expect(rpc('exam',e.parent,e.rows)).rejects.toThrow('attempted exam');
 const p=await setup();await db.query('INSERT INTO practice_question_answers VALUES($1,$2,$3,NULL)',[p.parent,id(),user]);await expect(rpc('practice',p.parent,p.rows)).rejects.toThrow('attempted quiz');
});

it('preserves an unsubmitted structured exam draft even without a legacy answer row',async()=>{
 const s=await setup('exam'),q=id(),c=id();await db.query('INSERT INTO exam_questions(id,exam_id,marks) VALUES($1,$2,2)',[q,s.parent]);
 await db.query('INSERT INTO question_response_contracts(id,exam_question_id,definition,marking_key) VALUES($1,$2,$3,$4)',[c,q,s.rows[0].response.definition,s.rows[0].response.key]);
 await db.query('INSERT INTO question_response_drafts(contract_id,user_id,response,revision,last_request_id) VALUES($1,$2,$3,1,$4)',[c,user,{version:1},id()]);
 await expect(rpc('exam',s.parent,s.rows)).rejects.toThrow('attempted exam');
 expect((await db.query('SELECT * FROM question_response_drafts WHERE contract_id=$1',[c])).rows).toHaveLength(1);
});

it.each(['anon','authenticated'])('keeps generated draft keys inaccessible to %s',async role=>{
 await db.exec(`SET ROLE ${role}`);try{await expect(db.query('SELECT carrier FROM question_response_generation_drafts')).rejects.toThrow('permission denied');}finally{await db.exec('RESET ROLE');}
});
it('rejects a missing private candidate rather than publishing an unbound input',async()=>{
 const s=await setup('exam');await db.query('DELETE FROM question_response_generation_drafts WHERE draft_id=$1',[s.rows[0].sourceDraft!.id]);await expect(rpc('exam',s.parent,s.rows)).rejects.toThrow('Private response draft');
});

async function setupOptionalExam() {
  const examId = id();
  const figures = [{ title: 'Extract A' }, { title: 'Extract B' }, { title: 'Extract C' }];
  const parts = [30, 25, 25, 25].map((marks, index) => {
    const number = String(index + 1);
    return { questionNumber: number, parentId: number, marks };
  });
  const savedContext = {
    ...context,
    context_version: 2,
    profile_template: {
      plan: { parts, totalMarks: 80, choiceSections: [{ id: 'B', title: 'Section B', answerCount: 2, parentIds: ['2', '3', '4'] }] },
    },
  };
  await db.query(
    "INSERT INTO exams(id,user_id,generation_context,status,insert_figures,extraction_status,total_questions_extracted) VALUES($1,$2,$3,'draft',$4,'completed',4)",
    [examId, user, savedContext, figures],
  );
  const rows = [];
  for (const part of parts) {
    const draftId = id();
    const question = {
      exam_id: examId,
      question_number: part.questionNumber,
      root_question_number: part.parentId,
      question_text: `History task ${part.questionNumber}`,
      marks: part.marks,
      correct_answer: 'Marking notes',
      diagram_config: null,
    };
    const sourceDraft = {
      id: draftId, question_text: question.question_text, marks: part.marks,
      correct_answer: question.correct_answer, diagram_config: null, options: null,
      table_data: null, question_type: null, topic_tag: null,
    };
    await db.query('INSERT INTO exam_question_drafts VALUES($1,$2,$3,$4,$5,$6,$7)',
      [draftId, examId, part.questionNumber, sourceDraft.question_text, part.marks, sourceDraft.correct_answer, null]);
    rows.push({ question, response: null, sourceDraft });
  }
  return { examId, figures, rows, savedContext };
}

async function publishOptionalExam(fixture: Awaited<ReturnType<typeof setupOptionalExam>>, role = 'service_role') {
  await db.exec(`SET ROLE ${role}`);
  try {
    const published = await db.query('SELECT publish_exam_question_choices($1,$2,$3,$4,$5) AS result',
      [fixture.examId, user, fixture.savedContext, fixture.figures, fixture.rows]);
    return published.rows[0].result;
  } finally { await db.exec('RESET ROLE'); }
}

it('publishes the whole optional pool atomically and preserves it when archived, restored or republished', async () => {
  const fixture = await setupOptionalExam();
  const { examId, rows, savedContext } = fixture;
  await expect(publishOptionalExam(fixture, 'authenticated')).rejects.toThrow('permission denied');
  await expect(db.query("UPDATE exams SET status='archived' WHERE id=$1", [examId])).rejects.toThrow('publication transaction');
  await expect(db.query("UPDATE exams SET status='published' WHERE id=$1", [examId])).rejects.toThrow('publication transaction');
  await expect(rpc('exam', examId, rows, user, savedContext)).rejects.toThrow('protected exam choice layout');
  expect(await publishOptionalExam(fixture)).toEqual({ count: 4, replayed: false });
  const publishedRows = await db.query('SELECT id,marks FROM exam_questions WHERE exam_id=$1 ORDER BY question_number', [examId]);
  expect(publishedRows.rows.map(row => row.marks)).toEqual([30, 25, 25, 25]);
  const snapshot = await db.query("SELECT exam_choice_snapshot($1,ARRAY['2','4']) AS result", [examId]);
  expect(snapshot.rows[0].result).toEqual({ totalMarks: 80, markCaps: {
    [String(publishedRows.rows[0].id)]: 30, [String(publishedRows.rows[1].id)]: 25, [String(publishedRows.rows[3].id)]: 25,
  } });
  await db.exec('SET ROLE authenticated');
  try {
    await db.query("UPDATE exams SET status='archived' WHERE id=$1", [examId]);
    await expect(db.query("UPDATE exams SET status='draft' WHERE id=$1", [examId])).rejects.toThrow('layout cannot change');
    await expect(db.query("UPDATE exams SET status='published',insert_figures='[]' WHERE id=$1", [examId])).rejects.toThrow('layout cannot change');
  } finally { await db.exec('RESET ROLE'); }
  await expect(db.query('DELETE FROM exam_questions WHERE exam_id=$1', [examId])).rejects.toThrow('protected exam choice layout');
  await expect(publishOptionalExam(fixture)).rejects.toThrow('Restore this archived exam');
  await db.exec('SET ROLE authenticated');
  try { await db.query("UPDATE exams SET status='published' WHERE id=$1", [examId]); }
  finally { await db.exec('RESET ROLE'); }
  expect(await publishOptionalExam(fixture)).toEqual({ count: 4, replayed: true });
  expect((await db.query('SELECT id,marks FROM exam_questions WHERE exam_id=$1 ORDER BY question_number', [examId])).rows)
    .toEqual(publishedRows.rows);
  await db.query('DELETE FROM exams WHERE id=$1', [examId]);
  expect((await db.query('SELECT id FROM exam_questions WHERE exam_id=$1', [examId])).rows).toEqual([]);
});

it('rolls back optional publication if the saved draft changes or loses an alternative', async () => {
  const fixture = await setupOptionalExam();
  const { examId } = fixture;
  await expect(publishOptionalExam({ ...fixture, figures: [] })).rejects.toThrow('layout or resources changed');
  await db.query("UPDATE exams SET extraction_status='extracting' WHERE id=$1", [examId]);
  await expect(publishOptionalExam(fixture)).rejects.toThrow('layout or resources changed');
  await db.query("UPDATE exams SET extraction_status='completed' WHERE id=$1", [examId]);
  const rows = fixture.rows.slice(0, -1);
  await db.query("DELETE FROM exam_question_drafts WHERE exam_id=$1 AND question_number='4'", [examId]);
  await expect(publishOptionalExam({ ...fixture, rows })).rejects.toThrow('no longer match their choice plan');
  expect((await db.query('SELECT status FROM exams WHERE id=$1', [examId])).rows).toEqual([{ status: 'draft' }]);
  expect((await db.query('SELECT id FROM exam_questions WHERE exam_id=$1', [examId])).rows).toEqual([]);
});
