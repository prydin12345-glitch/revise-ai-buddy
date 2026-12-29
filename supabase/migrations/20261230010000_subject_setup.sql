-- Leave saved identities and completed attempts intact. Only provisional
-- subjects created during this setup can be removed by going back a step.
alter table public.user_subjects
  add column if not exists educational_tier text,
  add column if not exists setup_pending boolean not null default false;

create or replace function public.save_setup_subjects(p_subjects jsonb, p_role text, p_finish boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  item jsonb;
  subject_label text;
  exam_label text;
  board text;
  tier text;
begin
  if owner_id is null or not exists (
    select 1 from public.user_roles where user_id=owner_id and role::text=p_role and is_active
  ) then raise exception 'Sign in with your active role first.'; end if;
  if p_finish is null or jsonb_typeof(p_subjects) is distinct from 'array' or jsonb_array_length(p_subjects)=0
    then raise exception 'Select at least one subject.'; end if;

  -- Serialize concurrent tabs and retries, including a lost success response.
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 105));
  if exists (select 1 from public.user_onboarding_status where user_id=owner_id and role=p_role
             and subjects_completed and goals_completed) then return; end if;

  delete from public.user_subjects s where user_id=owner_id and setup_pending
    and not exists (select 1 from jsonb_array_elements(p_subjects) j
      where lower(btrim(j->>'subject_name'))=lower(btrim(s.subject_name)));

  for item in select * from jsonb_array_elements(p_subjects) loop
    subject_label := nullif(btrim(item->>'subject_name'),'');
    if subject_label is null then raise exception 'A subject needs a name.'; end if;
    board := nullif(btrim(item->>'exam_board'),'');
    tier := nullif(btrim(item->>'educational_tier'),'');
    if board in ('__custom__','__none__') or tier in ('__custom__','__none__')
      then raise exception 'Provide the actual board and level.'; end if;

    update public.user_subjects set subject_color=item->>'subject_color',
      exam_board=case when p_finish then board else exam_board end,
      educational_tier=case when p_finish then tier else educational_tier end,
      setup_pending=setup_pending and not p_finish
      where user_id=owner_id and lower(btrim(subject_name))=lower(subject_label)
      returning subject_name into subject_label;
    if not found then
      subject_label := btrim(item->>'subject_name');
      insert into public.user_subjects(user_id,subject_id,subject_name,subject_color,custom_name,is_custom,exam_board,educational_tier,setup_pending)
        values(owner_id,nullif(item->>'subject_id','')::uuid,subject_label,item->>'subject_color',
          item->>'custom_name',(item->>'is_custom')::boolean,board,tier,not p_finish);
    end if;

    if p_finish then
      for exam_label in select btrim(value) from jsonb_array_elements_text(item->'exams') loop
        if exam_label <> '' and not exists (
          select 1 from public.subject_exam_profiles
          where user_id=owner_id and lower(btrim(subject_name))=lower(subject_label)
            and lower(btrim(profile_name))=lower(exam_label)
        ) then
          insert into public.subject_exam_profiles(user_id,subject_name,profile_name,exam_board,educational_tier)
            values(owner_id,subject_label,exam_label,board,tier);
        end if;
      end loop;
    end if;
  end loop;

  insert into public.user_onboarding_status(user_id,role,subjects_completed,goals_completed,last_step,completed_at)
    values(owner_id,p_role,true,p_finish,case when p_finish then 'goals' else 'subjects' end,
      case when p_finish then now() end)
  on conflict(user_id,role) do update set subjects_completed=true, goals_completed=excluded.goals_completed,
    last_step=excluded.last_step, completed_at=excluded.completed_at;
end;
$$;
revoke all on function public.save_setup_subjects(jsonb,text,boolean) from public, anon;
grant execute on function public.save_setup_subjects(jsonb,text,boolean) to authenticated;

-- Only the subject/board pairs the learner just confirmed may be cleared.
-- Stale confirmations roll back the preference write as well.
create or replace function public.save_curriculum_change(p_values jsonb, p_clear jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  entry jsonb;
begin
  if owner_id is null then raise exception 'Sign in required.'; end if;
  for entry in select * from jsonb_array_elements(p_clear) loop
    update public.user_subjects set exam_board=null
      where user_id=owner_id and id=(entry->>'id')::uuid and exam_board=entry->>'exam_board';
    if not found then raise exception 'Your subject boards changed. Check your choices again.'; end if;
  end loop;
  insert into public.user_preferences(user_id,curriculum_region,preferred_exam_board,preferred_educational_level,language)
    values(owner_id,p_values->>'curriculum_region',p_values->>'preferred_exam_board',
      p_values->>'preferred_educational_level',p_values->>'language')
  on conflict(user_id) do update set curriculum_region=excluded.curriculum_region,
    preferred_exam_board=excluded.preferred_exam_board, preferred_educational_level=excluded.preferred_educational_level,
    language=excluded.language;
end;
$$;
revoke all on function public.save_curriculum_change(jsonb,jsonb) from public, anon;
grant execute on function public.save_curriculum_change(jsonb,jsonb) to authenticated;
