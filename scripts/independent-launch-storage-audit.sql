-- Read-only counts. A path without a match is NOT permission to delete it.
-- Check URL encoding, nested JSON, other buckets and retention holds separately.
with inputs(ref,kind) as (
  select file_url,'exam' from public.exams
  union all select specification_file_url,'exam' from public.exams
  union all select source_file_url,'pack' from public.resource_packs
  union all select example_paper_url,'pack' from public.resource_packs
  union all select content_url,'item' from public.resource_items
  union all select specification_file_url,'quiz' from public.practice_question_sets
  union all select example_questions_file_url,'quiz' from public.practice_question_sets
  union all select file_url,'queue' from public.pending_content_file_deletions
), paths as (
  select regexp_replace(split_part(ref,'?',1),
      '^.*/storage/v1/object/(public/|sign/|authenticated/)?exam-files/', '') as path, kind
  from inputs where ref is not null
), refs as (
  select path, bool_or(kind='queue') as queued, bool_or(kind<>'queue') as referenced
  from paths group by path
)
select coalesce(o.created_at < now()-interval '24 hours',false) as older_than_24h,
  coalesce(r.referenced,false) as known_reference, coalesce(r.queued,false) as queued,
  count(*)::integer as objects
from storage.objects o left join refs r on r.path=o.name
where o.bucket_id='exam-files'
group by 1,2,3 order by 1,2,3;
