-- Only counts leave this barrier. No answer, solution or unreleased grade is projected.
create view public.student_exam_progress with (security_barrier=true) as
select e.id exam_id, auth.uid() student_id, progress.answered_count, progress.question_count
from public.exams e
left join public.exam_submissions s on s.exam_id=e.id and s.student_id=auth.uid()
cross join lateral (
  with alternatives as (
    select section->'parentIds' parents, (section->>'answerCount')::int required
    from jsonb_array_elements(case when jsonb_typeof(e.generation_context#>'{profile_template,plan,choiceSections}')='array'
      then e.generation_context#>'{profile_template,plan,choiceSections}' else '[]'::jsonb end) section
  ), parts as (
    select coalesce(q.root_question_number,q.question_number) parent_id,
      case when c.id is not null then exists (
        select 1 from jsonb_path_query(d.response->'value', '$.**') leaf
        where jsonb_typeof(leaf) in ('number','boolean')
           or (jsonb_typeof(leaf)='string' and btrim(leaf#>>'{}')<>'')
      ) else exists (
        select 1 from public.student_answers a where a.question_id=q.id and a.exam_id=e.id and a.student_id=auth.uid()
        and (btrim(coalesce(a.answer_text,'')) not in ('','{}','[]')
          or btrim(coalesce(a.answer_latex,''))<>''
          or exists (select 1 from jsonb_path_query(a.table_answers, '$.**') cell
            where cell='true'::jsonb or jsonb_typeof(cell)='number'
               or (jsonb_typeof(cell)='string' and btrim(cell#>>'{}')<>'')))
      ) end answered
    from public.exam_questions q
    left join public.question_response_contracts c on c.exam_question_id=q.id
    left join public.question_response_drafts d on d.contract_id=c.id and d.user_id=auth.uid()
    where q.exam_id=e.id
  ), parents as (
    select parent_id, bool_and(answered) complete,
      exists(select from alternatives a where a.parents ? parent_id) optional
    from parts group by parent_id
  )
  -- Match the player's parent-level progress on choose-N papers.
  select count(*) filter(where complete and (not optional or parent_id=any(s.exam_choice_selection)))::int answered_count,
    (count(*) filter(where not optional)+ (select sum(required) from alternatives))::int question_count
  from parents having exists(select from alternatives)
  union all
  select count(*) filter(where answered)::int, count(*)::int from parts
  having not exists(select from alternatives)
) progress
where auth.uid() is not null and e.status='published'
  and (e.user_id=auth.uid() or (public.exam_access_info(e.id,auth.uid())->>'hasAccess')::boolean);
revoke all on public.student_exam_progress from public,anon;
grant select on public.student_exam_progress to authenticated;
