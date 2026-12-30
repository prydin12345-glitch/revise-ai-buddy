-- One owner-scoped edit. Only change mutable grouping labels. Leave catalogue
-- IDs, source identities, frozen attempts, marking and teacher-owned rows alone.
create function public.rename_home_subject(p_id uuid, p_old text, p_name text,
  p_colour text, p_icon text, p_board text)
returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); label text:=btrim(p_name);
begin
  if owner_id is null or coalesce(length(label),0) not between 1 and 120
     or label ~ '[[:cntrl:]/%]' or label ~* '^[a-f0-9-]{36}$'
     or p_colour !~ '^#[a-fA-F0-9]{6}$' then raise exception 'Check the subject name and colour.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,105));
  perform from public.user_subjects where user_id=owner_id and id=p_id and subject_name=p_old for update;
  if not found then raise exception 'Refresh this subject before editing.'; end if;
  if exists(select from public.user_subjects s where user_id=owner_id and id<>p_id and
    (lower(subject_name) in (lower(label),lower(p_old)) or exists(select from unnest(s.previous_names) a where lower(a)=lower(label))))
    or (lower(label)<>lower(p_old) and (
       exists(select from public.exams where user_id=owner_id and lower(subject_id)=lower(label))
       or exists(select from public.practice_question_sets where user_id=owner_id and lower(subject_id)=lower(label))
       or exists(select from public.subject_exam_profiles where user_id=owner_id and lower(subject_name)=lower(label))
    )) then raise exception 'That subject name is already in use.'; end if;
  update public.user_subjects set subject_name=label, custom_name=case when is_custom or custom_name is not null then label end,
    previous_names=array_remove(array_append(previous_names,p_old),label), subject_color=p_colour,
    subject_icon=p_icon, exam_board=p_board where id=p_id and user_id=owner_id;
  update public.subject_exam_profiles set subject_name=label where user_id=owner_id and lower(subject_name)=lower(p_old);
  update public.subject_master_topics set subject_name=label where user_id=owner_id and lower(subject_name)=lower(p_old);
  update public.user_custom_topics set subject_name=label where user_id=owner_id and lower(subject_name)=lower(p_old);
  update public.subject_subtopics set subject=label where user_id=owner_id and lower(subject)=lower(p_old);
  update public.exams set subject_id=label where user_id=owner_id and lower(subject_id)=lower(p_old);
  update public.practice_question_sets set subject_id=label where user_id=owner_id and lower(subject_id)=lower(p_old);
  update public.resource_packs set subject_id=label where user_id=owner_id and lower(subject_id)=lower(p_old);
  update public.revision_goals set subject=label where user_id=owner_id and lower(subject)=lower(p_old);
  update public.revision_tasks set subject=label where user_id=owner_id and lower(subject)=lower(p_old);
  update public.weekly_subject_stats set subject=label where user_id=owner_id and lower(subject)=lower(p_old);
end $$;
revoke all on function public.rename_home_subject(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.rename_home_subject(uuid,text,text,text,text,text) to authenticated;
