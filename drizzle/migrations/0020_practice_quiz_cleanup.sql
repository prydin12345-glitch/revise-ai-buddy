-- Forward only. Keep the existing owner/RLS-checked delete and its FK
-- cascades. Never sweep old attempts or let a client choose Storage paths.
create or replace function public.practice_quiz_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  source_path text;
  example_path text;
begin
  if auth.uid() is null or auth.uid() is distinct from old.user_id then
    return old;
  end if;

  if tg_when = 'BEFORE' then
    if exists (select 1 from public.practice_set_progress where set_id = old.id and user_id <> old.user_id)
       or exists (select 1 from public.practice_question_answers where set_id = old.id and user_id <> old.user_id) then
      raise exception 'This quiz contains another student''s work. It cannot be deleted here.';
    end if;
    return old;
  end if;

  -- As for bulk profile deletion, retain sources shared by any exam or quiz.
  if old.resource_pack_id is not null then
    delete from public.resource_packs p
      where p.id = old.resource_pack_id and p.user_id = old.user_id
        and not exists (select 1 from public.practice_question_sets s where s.resource_pack_id = p.id)
        and not exists (select 1 from public.exams e where e.resource_pack_id = p.id)
      returning p.source_file_url, p.example_paper_url into source_path, example_path;
  end if;
  insert into public.pending_content_file_deletions(user_id, file_url)
    select old.user_id, path from unnest(array[
      old.specification_file_url, old.example_questions_file_url, source_path, example_path
    ]) as paths(path)
    where path is not null and path <> ''
    on conflict do nothing;
  delete from public.question_generation_cache where questions ->> 'source' = old.id::text;
  return old;
end;
$$;

revoke all on function public.practice_quiz_cleanup() from public, anon, authenticated;
drop trigger if exists protect_shared_practice_results on public.practice_question_sets;
create trigger protect_shared_practice_results before delete on public.practice_question_sets
  for each row execute function public.practice_quiz_cleanup();
drop trigger if exists cleanup_deleted_practice_quiz on public.practice_question_sets;
create trigger cleanup_deleted_practice_quiz after delete on public.practice_question_sets
  for each row execute function public.practice_quiz_cleanup();
