// @vitest-environment node
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {it,expect,beforeAll,afterAll} from 'vitest';
import {nextWheelPoint,wheelHex,wheelPointFor} from '@/lib/setup-colours';

const db=new PGlite();
const owner='00000000-0000-0000-0000-000000000001';
const tutor='00000000-0000-0000-0000-000000000002';
const migrate=(name:string)=>db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8'));
const rows=async(sql:string)=>(await db.query(sql)).rows;
beforeAll(async()=>{
 await db.exec(`
 create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
 create function exam_access_info(uuid,uuid) returns jsonb language sql as $$select '{"hasAccess":false}'::jsonb$$;
 create table exams(id uuid primary key,user_id uuid default auth.uid(),generation_context jsonb,status text default 'published',subject_id text);
 create table exam_submissions(student_id uuid default auth.uid(),exam_id uuid,exam_choice_selection text[]);
 create table exam_questions(id text,exam_id uuid,question_number text,root_question_number text);
 create table student_answers(student_id uuid default auth.uid(),exam_id uuid,question_id text,answer_text text,answer_latex text,table_answers jsonb);
 create table question_response_contracts(id text,exam_question_id text);
 create table question_response_drafts(contract_id text,user_id uuid default auth.uid(),response jsonb);
 create table user_preferences(user_id uuid unique);
 create table user_subjects(id uuid primary key default gen_random_uuid(),user_id uuid default auth.uid(),subject_id uuid,subject_name text,
   subject_color text,custom_name text,is_custom boolean,created_at timestamptz default clock_timestamp(),subject_icon text,exam_board text);
 create table subjects(id uuid primary key,name text);
 create table student_groups(id int primary key,tutor_id uuid,subjects_covered jsonb,settings jsonb);
 create table group_members(group_id int,student_id uuid default auth.uid(),is_active boolean default true);
 insert into user_subjects(subject_name,subject_color,created_at) values
   ('History','#1122dd','2025-01-01'),('Music','#1122dd','2025-01-02');
 `);
 await migrate('20261230150000_dashboard_progress');
 await migrate('20261230151000_subject_colours');
},30000);
afterAll(()=>db.close());

it('counts saved rows, skips blank and foreign drafts and respects selected parent questions',async()=>{
 await db.exec(`insert into exams(id) values('${owner}');
 insert into exams(id,user_id) values('${tutor}','${tutor}');
 insert into exam_submissions(exam_id,exam_choice_selection) values('${owner}',array['2']);
 insert into exam_questions values ('a','${owner}','1a','1'),('b','${owner}','1b','1'),('c','${owner}','2','2'),('d','${owner}','3','3');
 insert into student_answers(exam_id,question_id,answer_text) values('${owner}','a','hello'),('${owner}','b','  '),('${owner}','d','old');
 insert into student_answers(student_id,exam_id,question_id,answer_text) values('${tutor}','${owner}','b','other');
 insert into question_response_contracts values ('con','c');
 insert into question_response_drafts(contract_id,response) values ('con','{"value":{"fields":{"one":"2"}}}');`);
 const read=()=>rows('select answered_count,question_count from student_exam_progress');
 expect(await read()).toEqual([{answered_count:3,question_count:4}]);
 await db.exec(`update exams set generation_context='{"profile_template":{"plan":{"choiceSections":[{"parentIds":["2","3"],"answerCount":1}]}}}'`);
 expect(await read()).toEqual([{answered_count:1,question_count:2}]);
 await db.exec(`update student_answers set table_answers='{"a":true}' where question_id='b'`);
 expect(await read()).toEqual([{answered_count:2,question_count:2}]);
});

it('fixes old clashes, rejects near duplicates and copies class colours once',async()=>{
 const colours=async()=>Object.fromEntries((await db.query<{subject_name:string;subject_color:string}>('select * from user_subjects')).rows.map(s=>[s.subject_name,s.subject_color]));
 const initial=await colours();
 expect(initial.History).toBe('#1122dd');
 expect(initial.Music).toBe(wheelHex(nextWheelPoint([wheelPointFor(initial.History)])));
 await expect(db.exec("update user_subjects set subject_color='#1122de' where subject_name='Music'")).rejects.toThrow(/colour/);
 await db.exec(`insert into student_groups values (1,'${tutor}','["History","English"]','{"subject_color":"#1122dd"}'),
 (2,'${tutor}','[{"name":"Art","color":"#df2020"}]',null);
 insert into group_members(group_id) values (1),(2);
 update student_groups set settings='{"subject_color":"#000000"}';`);
 expect(await colours()).toEqual({...initial,English:wheelHex(nextWheelPoint(Object.values(initial).map(wheelPointFor))),Art:'#df2020'});
});

it('takes a free teacher colour for a legacy class with a catalogue ID and no stored class colour', async () => {
 await db.exec(`insert into subjects values ('${tutor}','Physics');
 insert into user_subjects(user_id, subject_id, subject_name, subject_color) values ('${tutor}','${tutor}','Physics','#aaaaaa');
 insert into student_groups values (3,'${tutor}','["${tutor}"]',null);
 insert into group_members(group_id) values (3);`);
 expect(await rows("select subject_color from user_subjects where user_id=auth.uid() and subject_name='Physics'")).toEqual([{subject_color:'#aaaaaa'}]);
});

it('renames the owned subject and its related records in one transaction',async()=>{
 await db.exec(`
   create table subject_exam_profiles (subject_name text,user_id uuid default auth.uid());
   create table subject_master_topics (like subject_exam_profiles including defaults);
   create table user_custom_topics (like subject_exam_profiles including defaults);
   create table subject_subtopics (subject text,user_id uuid default auth.uid());
   create table revision_tasks (like subject_subtopics including defaults);
   create table revision_goals (like subject_subtopics including defaults);
   create table weekly_subject_stats (like subject_subtopics including defaults);
   create table practice_question_sets(subject_id text,user_id uuid default auth.uid());
   create table resource_packs (like practice_question_sets including defaults);
   update exams set subject_id='History';
   insert into subject_exam_profiles(subject_name) values ('History');
   insert into practice_question_sets(subject_id) values ('History');
   insert into revision_tasks(subject) values ('History');
 `);
 await migrate('20261230152000_rename_subject');
 const change=(name:string)=>db.query("select rename_home_subject((select id from user_subjects where subject_name='History'),'History',$1,'#1122dd',null,'aqa')",[name]);
 await expect(change('Music')).rejects.toThrow(/already in use/);
 await change('Modern History');
 expect(await rows('select subject_id from exams order by user_id')).toEqual([{subject_id:'Modern History'},{subject_id:'History'}]);
 expect(await rows('select subject_name from subject_exam_profiles')).toEqual([{subject_name:'Modern History'}]);
 expect(await rows('select subject_id from practice_question_sets')).toEqual([{subject_id:'Modern History'}]);
 expect(await rows('select subject from revision_tasks')).toEqual([{subject:'Modern History'}]);
 await expect(change('History 2')).rejects.toThrow(/Refresh/);
});
