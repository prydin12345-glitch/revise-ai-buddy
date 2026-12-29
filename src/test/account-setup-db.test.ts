// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, it, expect } from 'vitest';

let db: PGlite;
const user = (n:number) => '00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const owner = (n:number)=> db.exec(`set test.owner='${user(n)}'`);
const rows = async (text:string) => (await db.query(text)).rows;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create schema auth;
    create function auth.uid() returns uuid language sql as $$select current_setting('test.owner',true)::uuid$$;
    create table auth.users(id uuid primary key,email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    create type public.app_role as enum('student','teacher','tutor','admin');
    create table user_roles(user_id uuid, role app_role, is_active boolean default true, metadata jsonb,unique(user_id,role));
    create table user_profiles(id uuid primary key, first_name text,last_name text,display_name text,student_code text);
    create function generate_student_code(text,text) returns text language sql as $$select 'sample'$$;
    create table audit_log(user_id uuid,action text,resource_type text,new_values jsonb);
    create table user_subjects(id uuid default gen_random_uuid(),user_id uuid,subject_id uuid,subject_name text,subject_color text,custom_name text,is_custom boolean,exam_board text);
    create table user_preferences(user_id uuid unique,curriculum_region text,preferred_exam_board text,preferred_educational_level text,language text);
    create table user_onboarding_status(user_id uuid, role text, subjects_completed boolean, goals_completed boolean, last_step text, completed_at timestamptz, unique(user_id,role));
    create table subject_exam_profiles(user_id uuid,subject_name text,profile_name text,exam_board text,educational_tier text);
    insert into auth.users values('${user(1)}',null,'{}','{}');
    insert into user_roles(user_id,role) values('${user(1)}','teacher');
  `);
  for(const file of ['20261230010000_subject_setup','20261230020000_google_signup'])
    await db.exec(readFileSync('supabase/migrations/'+file+'.sql','utf8'));
  await db.exec('create trigger new_user after insert on auth.users for each row execute function handle_new_user_signup()');
},30000);
afterAll(()=>db.close());

it('finishes atomically, keeps an unnamed subject level, retries without copies and preserves existing profiles',async()=>{
  await owner(1);
  const setup = (subjects:unknown[],finish=true)=>db.query("select save_setup_subjects($1::jsonb,'teacher',$2)",[JSON.stringify(subjects),finish]);
  const maths={subject_name:'Maths',subject_color:'#ffff00',is_custom:true,custom_name:'Maths',exam_board:'aqa',educational_tier:'GCSE',exams:[' Paper 1 ','paper 1','Paper 2']};
  const art={...maths,subject_name:'Art',exam_board:null,educational_tier:'Diploma',exams:[]};
  await setup([maths,{...art,subject_name:'Removed'}],false);
  await expect(setup([maths,{...art,subject_name:''}])).rejects.toThrow();
  expect(await rows('select * from subject_exam_profiles')).toHaveLength(0);
  await db.exec(`insert into subject_exam_profiles values(auth.uid(),'Maths','Paper 2','edexcel','Old')`);
  await setup([maths,art]);
  await setup([maths,art]);
  expect(await rows('select subject_name,educational_tier,exam_board from user_subjects order by subject_name')).toEqual([
    {subject_name:'Art',educational_tier:'Diploma',exam_board:null},{subject_name:'Maths',educational_tier:'GCSE',exam_board:'aqa'}]);
  expect(await rows('select profile_name,educational_tier,exam_board from subject_exam_profiles order by profile_name')).toEqual([
    {profile_name:'Paper 1',educational_tier:'GCSE',exam_board:'aqa'},{profile_name:'Paper 2',educational_tier:'Old',exam_board:'edexcel'}]);
  expect(await rows('select role,goals_completed from user_onboarding_status')).toEqual([{role:'teacher',goals_completed:true}]);
});

it('rejects a stale confirmation and only clears the confirmed board, never a profile',async()=>{
  await owner(1);
  await db.exec(`insert into user_subjects(user_id,subject_name,exam_board) values(auth.uid(),'History','aqa')`);
  const change=(board:string)=>db.query(`select save_curriculum_change('{"curriculum_region":"FR","language":"fr"}',
      (select jsonb_agg(jsonb_build_object('id',id,'exam_board',$1::text)) from user_subjects where subject_name='History'))`,[board]);
  await expect(change('ocr')).rejects.toThrow();
  expect(await rows('select * from user_preferences')).toHaveLength(0);
  await change('aqa');
  expect(await rows("select exam_board from user_subjects where subject_name='History'")).toEqual([{exam_board:null}]);
  expect(await rows("select curriculum_region,language from user_preferences")).toEqual([{curriculum_region:'FR',language:'fr'}]);
});

it('allows one initial Google role, rejects admin, and never changes existing accounts',async()=>{
  const choose=(role:string)=>rows(`select finish_google_signup('${role}') as accepted`);
  await owner(1);
  expect(await choose('tutor')).toEqual([{accepted:false}]);
  for(const [i,role] of ['teacher','student','tutor'].entries()){
    await owner(i+2);
    await db.exec(`insert into auth.users values(auth.uid(),null,'{"provider":"google"}','{"full_name":"Sam Lee Jones","signup_role":"admin"}')`);
    expect(await rows("select first_name,last_name from user_profiles where id=auth.uid()")).toEqual([{first_name:'Sam',last_name:'Lee Jones'}]);
    await expect(choose('admin')).rejects.toThrow();
    expect(await choose(role)).toEqual([{accepted:true}]);
    expect(await choose('student')).toEqual([{accepted:false}]);
    expect(await rows('select role from user_roles where user_id=auth.uid()')).toEqual([{role}]);
  }
  await owner(6);
  await db.exec(`insert into auth.users values(auth.uid(),null,'{"provider":"email"}','{"signup_role":"admin"}')`);
  expect(await rows('select role from user_roles where user_id=auth.uid()')).toEqual([{role:'student'}]);
  expect(await choose('tutor')).toEqual([{accepted:false}]);
});
