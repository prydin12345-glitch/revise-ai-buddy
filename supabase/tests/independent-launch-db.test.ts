// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("adds only restrictive policies and guards public signup, invitations, class writes and resources", async () => {
  const db = new PGlite();
  const user = crypto.randomUUID();
  try {
    const simple = [
      "group_announcements",
      "question_feedback_threads",
      "class_assignments",
      "exam_assignments",
      "teacher_verifications",
      "tutor_profiles",
      "tutor_manual_exams",
      "tutor_question_bank",
      "ai_tutor_sessions",
      "ai_tutor_messages",
      "resource_packs",
      "exam_format",
      "exam_specifications",
    ];
    await db.exec(`
      create schema auth; create schema storage;
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql stable as $$select '${user}'::uuid$$;
      create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
      create table auth.users(id uuid primary key,raw_app_meta_data jsonb,raw_user_meta_data jsonb,email text);
      create type app_role as enum ('student','teacher','tutor');
      create table user_roles(user_id uuid,role app_role,metadata jsonb);
      create table user_profiles(id uuid,first_name text,last_name text,display_name text,student_code text);
      create table audit_log(user_id uuid,action text,resource_type text,new_values jsonb);
      create function generate_student_code(text,text) returns text language sql as $$select 'mock'$$;
      create table pending_google_signups(user_id uuid, created_at timestamptz default now());
      create table student_groups(id uuid,name text,description text,settings jsonb,subjects_covered jsonb,capacity int,tutor_id uuid,invite_code text,is_active boolean);
      create table notifications(user_id uuid);
      create function send_notice(target uuid) returns void language sql security definer
        as $$insert into notifications values(target)$$;
      create table group_members(group_id uuid,is_active boolean);
      create table storage.objects(bucket_id text);
      create table user_subjects(subject_name text,exam_board text,educational_tier text);
      create table user_preferences(curriculum_region text,preferred_exam_board text,preferred_educational_level text);
      create table subject_exam_profiles(profile_template jsonb);
      create table user_onboarding_status(role text);
      create table practice_question_sets(resource_mode text);
      create table exams(file_url text);
      ${simple.map((t) => "create table " + t + "(id int);").join("")}
      alter table group_members enable row level security;
      create policy existing on group_members for all using(true) with check(true);
      grant usage on schema auth to authenticated;
      grant all on all tables in schema public to authenticated;
      insert into student_groups(invite_code,is_active) values ('demo',true);
    `);
    await db.exec(readFileSync("supabase/migrations/20261231030000_independent_revision.sql", "utf8"));
    await db.exec(
      `create trigger signup after insert on auth.users for each row execute function handle_new_user_signup();
      insert into auth.users values ('${user}','{}','{"signup_role":"tutor","examly_qa":["classes"]}');
      set role authenticated;`,
    );
    expect((await db.query("select role from user_roles")).rows).toEqual([{ role: "student" }]);
    expect((await db.query("select * from validate_invite_code('demo')")).rows).toHaveLength(0);
    await db.exec("select send_notice(auth.uid())");
    await expect(db.exec("select send_notice(gen_random_uuid())")).rejects.toThrow(/Class notifications/);
    await expect(db.exec("insert into group_members values(null,true)")).rejects.toThrow(/row-level security/);
    await expect(db.exec("insert into practice_question_sets values('uploaded')")).rejects.toThrow(/unavailable/);
    await expect(db.exec("insert into user_subjects values('Biology','ib','degree')")).rejects.toThrow(
      /Unsupported/,
    );
    await db.exec(
      "insert into user_subjects values('Biology','aqa','level2_gcse');insert into practice_question_sets values('none')",
    );
    await db.exec(
      `reset role;update auth.users set raw_app_meta_data='{"examly_qa":["classes"]}';set role authenticated;
      select send_notice(gen_random_uuid()); insert into group_members values(null,true)`,
    );
    expect((await db.query("select * from validate_invite_code('demo')")).rows).toHaveLength(1);
    await expect(db.exec("insert into exams values('unreviewed.pdf')")).rejects.toThrow(/unavailable/);
  } finally {
    await db.close();
  }
}, 60000);

it("counts overlapping references and old unmatched files without removing either", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema storage;
      create table storage.objects(bucket_id text,name text,created_at timestamptz);
      create table exams(file_url text,specification_file_url text);
      create table resource_packs(source_file_url text,example_paper_url text);
      create table resource_items(content_url text);
      create table practice_question_sets(specification_file_url text,example_questions_file_url text);
      create table pending_content_file_deletions(file_url text);
      insert into storage.objects values
        ('exam-files','one',now()-interval '3 days'),('exam-files','two',now()-interval '3 days'),
        ('exam-files','three',now()),('other','four',now());
      insert into exams values('one',null);
      insert into resource_items values('https://fixture.invalid/storage/v1/object/sign/exam-files/one?token=offline');
      insert into pending_content_file_deletions values ('one');`);
    const sql = readFileSync("scripts/independent-launch-storage-audit.sql", "utf8");
    expect((await db.query(sql)).rows).toEqual([
      { older_than_24h: false, known_reference: false, queued: false, objects: 1 },
      { older_than_24h: true, known_reference: false, queued: false, objects: 1 },
      { older_than_24h: true, known_reference: true, queued: true, objects: 1 },
    ]);
    expect((await db.query("select name from storage.objects")).rows).toHaveLength(4);
  } finally {
    await db.close();
  }
}, 60000);
