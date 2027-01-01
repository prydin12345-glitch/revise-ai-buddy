-- Additional restrictions only. A QA grant never replaces existing ownership,
-- assignment or release checks. No backfill or updates of existing rows.
create function public.examly_qa_enabled(capability text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users where id=auth.uid()
    and raw_app_meta_data->'examly_qa' @> jsonb_build_array(capability))
$$;
revoke all on function public.examly_qa_enabled(text) from public;
grant execute on function public.examly_qa_enabled(text) to authenticated, anon, service_role;

create or replace function public.handle_new_user_signup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := new.raw_user_meta_data;
  google boolean := coalesce(new.raw_app_meta_data->>'provider'='google',false);
  full_label text := nullif(btrim(coalesce(nullif(meta->>'full_name',''),meta->>'name')),'');
  given text := coalesce(nullif(btrim(meta->>'first_name'),''), nullif(btrim(meta->>'given_name'),''),split_part(full_label,' ',1));
  family text := coalesce(nullif(btrim(meta->>'last_name'),''), nullif(btrim(meta->>'family_name'),''),
    nullif(btrim(substr(full_label,length(given)+1)),''));
  chosen public.app_role;
  code text;
begin
  code := public.generate_student_code(given,family);
  if google then
    insert into public.pending_google_signups(user_id) values(new.id);
  else
    chosen := case when new.raw_app_meta_data->'examly_qa' @> '["classes"]'::jsonb and meta->>'signup_role' in ('teacher','tutor') then (meta->>'signup_role')::public.app_role
                   else 'student'::public.app_role end;
    insert into public.user_roles(user_id,role,metadata) values(new.id,chosen,
      jsonb_build_object('is_primary',true,'signup_method','email'));
  end if;
  insert into public.user_profiles(id,first_name,last_name,display_name,student_code)
    values(new.id,given,family,coalesce(nullif(meta->>'display_name',''),full_label,concat_ws(' ',given,family)),code);
  insert into public.audit_log(user_id,action,resource_type,new_values)
    values(new.id,'user_signup','user_role',jsonb_build_object('role',chosen,'email',new.email,'student_code',code));
  return new;
end;
$$;
revoke all on function public.handle_new_user_signup() from public, anon, authenticated;

create or replace function public.finish_google_signup(p_role text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  started timestamptz;
  chosen public.app_role;
begin
  if owner_id is null or p_role is null or p_role not in ('student','teacher','tutor') then
    raise exception 'Invalid sign-up choice.';
  end if;
  delete from public.pending_google_signups where user_id=owner_id returning created_at into started;
  if not found or exists(select 1 from public.user_roles where user_id=owner_id) then return false; end if;
  -- Interrupted new accounts can resume later only with the default student role.
  chosen := case when public.examly_qa_enabled('classes') and started >= now()-interval '15 minutes' then p_role::public.app_role else 'student' end;
  insert into public.user_roles(user_id,role,metadata) values(owner_id,chosen,
    jsonb_build_object('is_primary',true,'signup_method','google'));
  insert into public.audit_log(user_id,action,resource_type,new_values)
    values(owner_id,'google_signup_completed','user_role',jsonb_build_object('role',chosen));
  return true;
end;
$$;
revoke all on function public.finish_google_signup(text) from public, anon;
grant execute on function public.finish_google_signup(text) to authenticated;

CREATE OR REPLACE FUNCTION public.validate_invite_code(p_code text)
RETURNS TABLE(
  group_id uuid,
  group_name text,
  description text,
  settings jsonb,
  subjects_covered jsonb,
  capacity integer,
  tutor_id uuid,
  tutor_display_name text,
  member_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    sg.id,
    sg.name,
    sg.description,
    sg.settings,
    sg.subjects_covered,
    sg.capacity,
    sg.tutor_id,
    COALESCE(up.display_name,
             NULLIF(trim(concat_ws(' ', up.first_name, up.last_name)), ''),
             'Tutor') AS tutor_display_name,
    (SELECT count(*) FROM public.group_members gm
       WHERE gm.group_id = sg.id AND gm.is_active = true) AS member_count
  FROM public.student_groups sg
  LEFT JOIN public.user_profiles up ON up.id = sg.tutor_id
  WHERE public.examly_qa_enabled('classes') AND sg.invite_code = p_code
    AND sg.is_active = true
  LIMIT 1;
$$;

-- Retain assignment reads needed for historical marks and embargoes.
do $$
declare t text; cap text;
begin
  foreach t in array array['student_groups','group_members','group_announcements',
    'question_feedback_threads','class_assignments','exam_assignments',
    'teacher_verifications','tutor_profiles','tutor_manual_exams','tutor_question_bank',
    'user_roles','ai_tutor_sessions','ai_tutor_messages','resource_packs',
    'subject_exam_profiles','exam_format','exam_specifications'] loop
    cap := case when t like 'ai_tutor_%' then 'chat'
      when t='resource_packs' then 'resources'
      when t='subject_exam_profiles' then 'curriculum'
      when t in ('exam_format','exam_specifications') then 'reference' else 'classes' end;
    execute format('create policy launch_insert on public.%I as restrictive for insert to authenticated,anon with check(public.examly_qa_enabled(%L))',t,cap);
    execute format('create policy launch_update on public.%I as restrictive for update to authenticated,anon using(public.examly_qa_enabled(%L))',t,cap);
    if cap='classes' then
      execute format('create policy launch_delete on public.%I as restrictive for delete to authenticated,anon using(public.examly_qa_enabled(%L))',t,cap);
      if t not in ('user_roles','exam_assignments') then
        execute format('create policy launch_read on public.%I as restrictive for select to authenticated,anon using(public.examly_qa_enabled(%L))',t,cap);
      end if;
    end if;
  end loop;
end;
$$;

create policy launch_upload on storage.objects as restrictive for insert to authenticated,anon
  with check(bucket_id <> 'exam-files' or public.examly_qa_enabled('reference') or public.examly_qa_enabled('resources'));
create policy launch_replace on storage.objects as restrictive for update to authenticated,anon
  using(bucket_id <> 'exam-files' or public.examly_qa_enabled('reference') or public.examly_qa_enabled('resources'));

-- Validate changed inputs inside setup and preferences RPCs too (security
-- definer writes bypass RLS). Leave historical settings alone on other edits.
create function public.examly_launch_inputs() returns trigger
language plpgsql set search_path = '' as $$
declare
  r jsonb := to_jsonb(new);
  prior jsonb := coalesce(to_jsonb(old),'{}'::jsonb);
  board text; lvl text; subj text;
begin
  if auth.uid() is null or auth.role()='service_role' then return new; end if;
  -- Group announcements and deadline reminders can be written through
  -- SECURITY DEFINER RPCs. Keep personal reminders and service jobs intact.
  if tg_table_name='notifications' then
    if new.user_id is distinct from auth.uid() and not public.examly_qa_enabled('classes') then
      raise exception 'Class notifications unavailable';
    end if;
    return new;
  end if;
  if tg_table_name in ('practice_question_sets','exams') then
    if (r->>'assigned_by' is distinct from prior->>'assigned_by' or r->>'group_id' is distinct from prior->>'group_id')
      and not public.examly_qa_enabled('classes') then raise exception 'Assignment unavailable'; end if;
    if not public.examly_qa_enabled(case when tg_table_name='exams' then 'reference' else 'resources' end)
       and exists(select 1 from unnest(array['file_url','specification_file_url','example_questions_file_url','resource_pack_id','resource_mode']) k
         where r->>k is distinct from prior->>k and coalesce(r->>k,'none') <> 'none')
    then raise exception 'Reference resources unavailable'; end if;
    return new;
  end if;
  if tg_table_name='user_onboarding_status' then
    if r->>'role' in ('teacher','tutor') and not public.examly_qa_enabled('classes') then raise exception 'Staff setup unavailable'; end if;
    return new;
  end if;
  if public.examly_qa_enabled('curriculum') then return new; end if;
  if tg_table_name='subject_exam_profiles' then
    if new.profile_template is null then raise exception 'Choose a reviewed assessment'; end if;
    return new;
  end if;
  if tg_table_name='user_subjects' then
    if tg_op='UPDATE' and new.subject_name=old.subject_name and new.exam_board is not distinct from old.exam_board
       and new.educational_tier is not distinct from old.educational_tier then return new; end if;
    subj := lower(trim(new.subject_name));
    if (tg_op='INSERT' or new.subject_name<>old.subject_name) and subj not in
      ('mathematics','maths','biology','chemistry','physics','combined science','english language','english literature',
       'english','history','geography','french','spanish','german','computer science','business','economics','psychology','religious studies')
      then raise exception 'Unsupported subject'; end if;
    board := new.exam_board;
    lvl := new.educational_tier;
  else
    if r->>'curriculum_region' is distinct from prior->>'curriculum_region' and new.curriculum_region not in ('GB','UK')
       then raise exception 'Unsupported curriculum'; end if;
    if r->>'preferred_exam_board' is not distinct from prior->>'preferred_exam_board'
       and r->>'preferred_educational_level' is not distinct from prior->>'preferred_educational_level' then return new; end if;
    board := new.preferred_exam_board;
    lvl := new.preferred_educational_level;
  end if;
  if lvl not in ('level2_gcse','level3_a_level') or board not in ('aqa','edexcel','ocr','wjec')
     or (board is not null and (subj not in ('biology','chemistry','physics')
        or (subj in ('physics','chemistry') and (board<>'aqa' or lvl='level3_a_level'))
        or (lvl='level3_a_level' and board not in ('aqa','ocr'))))
    then raise exception 'Unsupported study settings'; end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['user_subjects','user_preferences','subject_exam_profiles','user_onboarding_status','practice_question_sets','exams'] loop
    execute format('create trigger launch_inputs before insert or update on public.%I for each row execute function public.examly_launch_inputs()',t);
  end loop;
end;
$$;

create trigger launch_notifications before insert on public.notifications
  for each row execute function public.examly_launch_inputs();
