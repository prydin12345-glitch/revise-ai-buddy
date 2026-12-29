// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, it, expect } from 'vitest';
let db: PGlite;
const owner = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const subject = '10000000-0000-0000-0000-000000000001';
const profile = '20000000-0000-0000-0000-000000000001';
const exam = '30000000-0000-0000-0000-000000000001';
const quiz = '40000000-0000-0000-0000-000000000001';
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.owner', true), '')::uuid $$;
    CREATE FUNCTION pg_advisory_xact_lock(bigint) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE TABLE user_subjects(id uuid PRIMARY KEY, user_id uuid, subject_name text, custom_name text, subject_id uuid);
    CREATE TABLE subject_exam_profiles(id uuid PRIMARY KEY,user_id uuid,subject_name text,profile_name text);
    CREATE TABLE resource_packs(id uuid PRIMARY KEY,user_id uuid,subject_id text,source_file_url text,example_paper_url text);
    CREATE TABLE exams(id uuid PRIMARY KEY,user_id uuid,subject_id text,profile_id uuid REFERENCES subject_exam_profiles ON DELETE SET NULL,resource_pack_id uuid REFERENCES resource_packs,file_url text,specification_file_url text,generation_context jsonb);
    CREATE TABLE practice_question_sets(id uuid PRIMARY KEY,user_id uuid,subject_id text,profile_id uuid REFERENCES subject_exam_profiles ON DELETE SET NULL,resource_pack_id uuid REFERENCES resource_packs,specification_file_url text,example_questions_file_url text,generation_context jsonb);
    CREATE TABLE exam_questions(id uuid PRIMARY KEY,exam_id uuid REFERENCES exams ON DELETE CASCADE);
    CREATE TABLE question_response_contracts(id uuid PRIMARY KEY,exam_question_id uuid REFERENCES exam_questions ON DELETE CASCADE);
    CREATE TABLE question_response_drafts(user_id uuid,contract_id uuid REFERENCES question_response_contracts ON DELETE CASCADE);
    CREATE TABLE question_response_results(user_id uuid,contract_id uuid REFERENCES question_response_contracts ON DELETE CASCADE);
    CREATE TABLE student_answers(id uuid PRIMARY KEY,exam_id uuid REFERENCES exams ON DELETE CASCADE,student_id uuid);
    CREATE TABLE exam_submissions(id uuid PRIMARY KEY,exam_id uuid REFERENCES exams ON DELETE CASCADE,student_id uuid,submitted_at timestamptz,status text);
    CREATE TABLE favourite_exams(exam_id uuid REFERENCES exams ON DELETE CASCADE,user_id uuid);
    CREATE TABLE practice_questions(id uuid PRIMARY KEY,set_id uuid REFERENCES practice_question_sets ON DELETE CASCADE);
    CREATE TABLE practice_question_answers(id uuid PRIMARY KEY,set_id uuid REFERENCES practice_question_sets ON DELETE CASCADE, user_id uuid DEFAULT auth.uid());
    CREATE TABLE question_generation_cache(questions jsonb);
    CREATE TABLE favourite_practice_sets(set_id uuid REFERENCES practice_question_sets ON DELETE CASCADE);
    CREATE TABLE practice_set_progress(id uuid PRIMARY KEY,set_id uuid REFERENCES practice_question_sets ON DELETE CASCADE,user_id uuid,completed_at timestamptz,time_spent_seconds integer);
    CREATE TABLE revision_tasks(id uuid PRIMARY KEY,user_id uuid,subject text,exam_id uuid REFERENCES exams ON DELETE SET NULL,linked_practice_set_id uuid REFERENCES practice_question_sets ON DELETE SET NULL,is_completed boolean,date timestamptz,duration integer,updated_at timestamptz);
    CREATE TABLE session_feedback(task_id uuid REFERENCES revision_tasks ON DELETE CASCADE);
    CREATE TABLE revision_goals(user_id uuid,subject text,subject_id uuid);
    CREATE TABLE weekly_subject_stats(user_id uuid,subject text,week_start date,total_minutes integer,blocks_count integer);
    CREATE TABLE daily_goals(user_id uuid,date date,completed_minutes integer,blocks_completed integer,updated_at timestamptz);
    CREATE TABLE user_streaks(user_id uuid,current_streak integer,longest_streak integer,last_exam_submitted_at timestamptz,updated_at timestamptz);
    CREATE TABLE subject_master_topics(user_id uuid,subject_name text);
    CREATE TABLE user_custom_topics(user_id uuid,subject_name text);
    CREATE TABLE subject_subtopics(user_id uuid,subject text);
    CREATE TABLE notifications(user_id uuid,action_data jsonb,metadata jsonb,link_url text);
    CREATE TABLE ai_tutor_sessions(user_id uuid,selected_exam_id text,selected_set_id text);
    CREATE TABLE profile_builder_requests(user_id uuid,request_id uuid,saved_profile_id uuid REFERENCES subject_exam_profiles ON DELETE SET NULL,result jsonb,
      state text NOT NULL CHECK(state IN ('running','complete','failed')) DEFAULT 'running',call_intents integer NOT NULL DEFAULT 0,provider_usage jsonb NOT NULL DEFAULT '[]',finished_at timestamptz,
      CONSTRAINT profile_builder_requests_check CHECK((state='complete' AND result IS NOT NULL) OR (state<>'complete' AND result IS NULL)));
    CREATE TABLE profile_builder_jobs(user_id uuid,request_id uuid,checkpoint jsonb,
      stage text NOT NULL DEFAULT 'complete' CHECK(stage IN ('reading','identifying','ready','drafting','complete','needs_details','failed')),
      revision integer NOT NULL DEFAULT 0,lease_token uuid,lease_until timestamptz,call_started boolean NOT NULL DEFAULT false);
  `);
  await db.exec(readFileSync('drizzle/migrations/0008_confirmed_subject_profile_deletion.sql', 'utf8'));
  await db.exec(readFileSync('drizzle/migrations/0009_deleted_subject_assigned_response_cleanup.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261225153000_profile_deletion_closes_build_receipts.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261229130000_practice_quiz_cleanup.sql', 'utf8'));
});
afterAll(async () => { await db.close(); });
async function seed() {
  await db.exec(`TRUNCATE question_generation_cache,resource_packs,user_subjects,subject_exam_profiles,exams,practice_question_sets,revision_tasks,revision_goals,weekly_subject_stats,daily_goals,user_streaks,subject_master_topics,user_custom_topics,subject_subtopics,notifications,ai_tutor_sessions,profile_builder_requests,profile_builder_jobs,pending_content_file_deletions CASCADE;
    SELECT set_config('test.owner','${owner}',false);
    INSERT INTO user_subjects VALUES ('${subject}','${owner}','Physics',NULL,NULL), ('10000000-0000-0000-0000-000000000002','${other}','Physics',NULL,NULL);
    INSERT INTO subject_exam_profiles VALUES ('${profile}','${owner}','Physics','Paper 2'), ('20000000-0000-0000-0000-000000000002','${other}','Physics','Paper 2');
    INSERT INTO exams(id,user_id,subject_id,profile_id,file_url) VALUES ('${exam}','${owner}','Physics','${profile}','${owner}/exam.pdf'), ('30000000-0000-0000-0000-000000000002','${other}','Physics','20000000-0000-0000-0000-000000000002',NULL);
    INSERT INTO practice_question_sets(id,user_id,subject_id,profile_id) VALUES ('${quiz}','${owner}','Physics','${profile}');
    INSERT INTO exam_questions VALUES ('50000000-0000-0000-0000-000000000001','${exam}');
    INSERT INTO student_answers VALUES ('50000000-0000-0000-0000-000000000002','${exam}','${owner}');
    INSERT INTO exam_submissions VALUES ('50000000-0000-0000-0000-000000000003','${exam}','${owner}',now(),'submitted');
    INSERT INTO practice_questions VALUES ('50000000-0000-0000-0000-000000000004','${quiz}');
    INSERT INTO practice_question_answers VALUES ('50000000-0000-0000-0000-000000000005','${quiz}');
    INSERT INTO practice_set_progress VALUES ('50000000-0000-0000-0000-000000000006','${quiz}','${owner}',now(),600);
    INSERT INTO daily_goals VALUES ('${owner}',current_date,25,3,now());
    INSERT INTO user_streaks VALUES ('${owner}',8,12,now(),now());
    INSERT INTO revision_tasks VALUES ('60000000-0000-0000-0000-000000000001','${owner}','Physics','${exam}',NULL,true,now(),20,now());
    INSERT INTO session_feedback VALUES ('60000000-0000-0000-0000-000000000001');
    INSERT INTO weekly_subject_stats VALUES ('${owner}','Physics',date_trunc('week',now())::date,20,1);
    INSERT INTO subject_master_topics VALUES ('${owner}','Physics');
    INSERT INTO user_custom_topics VALUES ('${owner}','Physics');
    INSERT INTO subject_subtopics VALUES ('${owner}','Physics'), (NULL,'Physics'), ('${other}','Physics');
    INSERT INTO profile_builder_requests(user_id,request_id,saved_profile_id,result,state,call_intents,provider_usage) VALUES ('${owner}','${profile}','${profile}','{"saved":true}','complete',2,'[{"promptTokens":5}]');
    INSERT INTO profile_builder_jobs(user_id,request_id,checkpoint) VALUES ('${owner}','${profile}','{"topic":"old"}');
  `);
}
async function remove(kind: string, id: string, name: string) { return db.query('SELECT delete_subject_or_profile($1,$2,$3,true) AS result', [kind,id,name]); }
async function count(table: string) { return (await db.query<{n:number}>(`SELECT count(*)::integer n FROM ${table}`)).rows[0].n; }
it('deletes subject work, answers, topics and stats without deleting shared topics or another owner', async () => {
  await seed(); await remove('subject',subject,'Physics');
  for (const table of ['exam_questions','student_answers','exam_submissions','practice_questions','practice_question_answers','practice_set_progress','revision_tasks','session_feedback','weekly_subject_stats','subject_master_topics','user_custom_topics']) expect(await count(table), table).toBe(0);
  expect(await count('user_subjects')).toBe(1); expect(await count('subject_exam_profiles')).toBe(1); expect(await count('exams')).toBe(1); expect(await count('subject_subtopics')).toBe(2);
  expect(await count('pending_content_file_deletions')).toBe(1);
  // A finished AI build used to block deletion: its result was cleared while it still counted as complete.
  expect((await db.query('SELECT result,saved_profile_id,state,call_intents,provider_usage FROM profile_builder_requests')).rows[0])
    .toEqual({result:null,saved_profile_id:null,state:'failed',call_intents:2,provider_usage:[{promptTokens:5}]});
  const job = (await db.query<{checkpoint:any;stage:string}>('SELECT checkpoint,stage FROM profile_builder_jobs')).rows[0];
  expect(job.stage).toBe('failed'); expect(JSON.stringify(job.checkpoint)).not.toContain('old'); expect(job.checkpoint.needs[0]).toMatch(/deleted/);
  expect((await db.query('SELECT completed_minutes,blocks_completed FROM daily_goals')).rows[0]).toEqual({completed_minutes:15,blocks_completed:2});
  expect((await db.query('SELECT current_streak,longest_streak FROM user_streaks')).rows[0]).toEqual({current_streak:0,longest_streak:0});
});
it('profile deletion removes linked work while preserving the subject and other profiles', async () => {
  await seed(); await remove('profile',profile,'Paper 2');
  expect((await db.query('SELECT state,result FROM profile_builder_requests')).rows[0]).toEqual({state:'failed',result:null});
  expect(await count('user_subjects')).toBe(2); expect(await count('subject_exam_profiles')).toBe(1); expect(await count('exams')).toBe(1); expect(await count('practice_question_sets')).toBe(0); expect(await count('subject_master_topics')).toBe(1);
});
it('rejects wrong names without any deletion', async () => { await seed(); await expect(remove('subject',subject,'physics')).rejects.toThrow('exact name'); expect(await count('exams')).toBe(2); expect(await count('pending_content_file_deletions')).toBe(0); });
it('rejects another owner and unsigned callers', async () => { await seed(); await expect(remove('profile','20000000-0000-0000-0000-000000000002','Paper 2')).rejects.toThrow('not owned'); await db.exec("SELECT set_config('test.owner','',false)"); await expect(remove('subject',subject,'Physics')).rejects.toThrow('Sign in'); expect(await count('exams')).toBe(2); });
it('recognises a server-saved legacy profile snapshot, never an untrusted snapshot', async () => {
  await seed(); await db.exec(`UPDATE exams SET profile_id=NULL,generation_context='{"resolved_by":"server","context_version":2,"profile_id":"${profile}"}' WHERE id='${exam}';`);
  await remove('profile',profile,'Paper 2'); expect(await count('exams')).toBe(1);
  await seed(); await db.exec(`UPDATE exams SET profile_id=NULL,generation_context='{"profile_id":"${profile}"}' WHERE id='${exam}';`);
  await remove('profile',profile,'Paper 2'); expect(await count('exams')).toBe(2);
});
it('rolls back rather than deleting another student’s results on shared work', async () => { await seed(); await db.exec(`UPDATE exam_submissions SET student_id='${other}'`); await expect(remove('subject',subject,'Physics')).rejects.toThrow('other students'); expect(await count('user_subjects')).toBe(2); expect(await count('exams')).toBe(2); });

it('removes only the deleting student’s response history on an assigned paper', async () => {
  await seed();
  await db.exec(`INSERT INTO exam_questions VALUES ('70000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002');
    INSERT INTO question_response_contracts VALUES ('70000000-0000-0000-0000-000000000002','70000000-0000-0000-0000-000000000001');
    INSERT INTO question_response_drafts VALUES ('${owner}','70000000-0000-0000-0000-000000000002'),('${other}','70000000-0000-0000-0000-000000000002');
    INSERT INTO question_response_results VALUES ('${owner}','70000000-0000-0000-0000-000000000002'),('${other}','70000000-0000-0000-0000-000000000002');`);
  await remove('subject',subject,'Physics');
  expect((await db.query('SELECT user_id FROM question_response_results')).rows).toEqual([{user_id:other}]);
  expect((await db.query('SELECT user_id FROM question_response_drafts')).rows).toEqual([{user_id:other}]);
  expect(await count('exams')).toBe(1);
});

it('leaves unfinished and unrelated build records untouched and keeps the completion rule', async () => {
  await seed();
  await db.exec(`INSERT INTO profile_builder_requests(user_id,request_id,saved_profile_id,result,state) VALUES
    ('${owner}','80000000-0000-0000-0000-000000000001',NULL,NULL,'running'),
    ('${other}','80000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','{"saved":true}','complete');`);
  await remove('subject',subject,'Physics');
  expect((await db.query(`SELECT state,result FROM profile_builder_requests WHERE request_id<>'${profile}' ORDER BY request_id`)).rows)
    .toEqual([{state:'running',result:null},{state:'complete',result:{saved:true}}]);
  await expect(db.exec(`UPDATE profile_builder_requests SET result=NULL WHERE user_id='${other}'`)).rejects.toThrow(/profile_builder_requests_check/);
});

it.each([true,false])('deletes a single quiz and queues only disposable attachments (shared pack %s)',async shared=>{
  await seed();
  const pack='60000000-0000-0000-0000-000000000005';
  await db.exec(`
    INSERT INTO resource_packs(id,user_id,source_file_url) VALUES ('${pack}','${owner}','${owner}/pack.pdf');
    UPDATE practice_question_sets SET example_questions_file_url='${owner}/example.pdf',resource_pack_id='${pack}' WHERE id='${quiz}';
    INSERT INTO favourite_practice_sets VALUES ('${quiz}');
    INSERT INTO question_generation_cache VALUES ('{"source":"${quiz}"}'), ('{"source":"other"}');
    ${shared ? `UPDATE exams SET resource_pack_id='${pack}' WHERE id='${exam}';` : ''}
    DELETE FROM practice_question_sets WHERE id='${quiz}' AND user_id='${owner}';
  `);
  for(const name of ['practice_question_sets','practice_questions','practice_question_answers','practice_set_progress','favourite_practice_sets'])
    expect(await count(name)).toBe(0);
  expect(await count('resource_packs')).toBe(shared?1:0);
  expect(await count('pending_content_file_deletions')).toBe(shared?1:2);
  expect(await count('question_generation_cache')).toBe(1);
  expect(await count('exam_submissions')).toBe(1);
});

it('does not delete a quiz containing another student’s work',async()=>{
  await seed();
  await db.exec(`UPDATE practice_question_answers SET user_id='${other}';`);
  await expect(db.exec(`DELETE FROM practice_question_sets WHERE id='${quiz}';`)).rejects.toThrow("another student");
  expect(await count('practice_question_answers')).toBe(1);
});
