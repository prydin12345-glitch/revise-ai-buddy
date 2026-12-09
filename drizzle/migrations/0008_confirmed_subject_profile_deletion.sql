CREATE TABLE public.pending_content_file_deletions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, file_url text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, file_url));
GRANT SELECT, DELETE ON public.pending_content_file_deletions TO authenticated;
GRANT ALL ON public.pending_content_file_deletions TO service_role;
ALTER TABLE public.pending_content_file_deletions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read pending file cleanup" ON public.pending_content_file_deletions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Owners finish pending file cleanup" ON public.pending_content_file_deletions FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
CREATE OR REPLACE FUNCTION public.delete_subject_or_profile(p_kind text, p_id uuid, p_name text, p_delete_linked boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
 owner_id uuid := auth.uid(); subject_name_value text; expected_name text; subject_catalogue_id uuid;
 profile_ids uuid[] := '{}'; exam_ids uuid[] := '{}'; set_ids uuid[] := '{}'; pack_ids uuid[] := '{}'; task_ids uuid[] := '{}';
 removed_exams integer := 0; removed_sets integer := 0;
BEGIN
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Sign in before deleting.' USING ERRCODE = '42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text, 41));
 IF p_kind = 'subject' THEN
  SELECT subject_name, coalesce(nullif(custom_name, ''), subject_name), subject_id INTO subject_name_value, expected_name, subject_catalogue_id FROM public.user_subjects WHERE id = p_id AND user_id = owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subject not found or not owned by you.' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(array_agg(id), '{}') INTO profile_ids FROM public.subject_exam_profiles WHERE user_id = owner_id AND lower(subject_name) = lower(subject_name_value);
 ELSIF p_kind = 'profile' THEN
  SELECT subject_name, profile_name INTO subject_name_value, expected_name FROM public.subject_exam_profiles WHERE id = p_id AND user_id = owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found or not owned by you.' USING ERRCODE = '42501'; END IF;
  profile_ids := ARRAY[p_id];
 ELSE RAISE EXCEPTION 'Choose a subject or exam profile.';
 END IF;
 IF p_name IS DISTINCT FROM expected_name THEN RAISE EXCEPTION 'Type the exact name to confirm deletion.'; END IF;
 IF p_kind = 'subject' OR p_delete_linked THEN
  SELECT coalesce(array_agg(id), '{}'), coalesce(array_agg(resource_pack_id) FILTER (WHERE resource_pack_id IS NOT NULL), '{}') INTO exam_ids, pack_ids FROM public.exams WHERE user_id = owner_id AND ((p_kind = 'subject' AND (lower(subject_id) = lower(subject_name_value) OR subject_id = subject_catalogue_id::text)) OR profile_id = ANY(profile_ids) OR (profile_id IS NULL AND generation_context->>'resolved_by' = 'server' AND generation_context->>'context_version' IN ('1','2') AND generation_context->>'profile_id' = ANY(profile_ids::text[])));
  SELECT coalesce(array_agg(id), '{}') INTO set_ids FROM public.practice_question_sets WHERE user_id = owner_id AND ((p_kind = 'subject' AND (lower(subject_id) = lower(subject_name_value) OR subject_id = subject_catalogue_id::text)) OR profile_id = ANY(profile_ids) OR (profile_id IS NULL AND generation_context->>'resolved_by' = 'server' AND generation_context->>'context_version' IN ('1','2') AND generation_context->>'profile_id' = ANY(profile_ids::text[])));
  SELECT pack_ids || coalesce(array_agg(resource_pack_id) FILTER (WHERE resource_pack_id IS NOT NULL), '{}') INTO pack_ids FROM public.practice_question_sets WHERE id = ANY(set_ids);
  IF EXISTS (SELECT 1 FROM public.exam_submissions WHERE exam_id = ANY(exam_ids) AND student_id <> owner_id) OR EXISTS (SELECT 1 FROM public.practice_set_progress WHERE set_id = ANY(set_ids) AND user_id <> owner_id) THEN RAISE EXCEPTION 'Some work has other students'' results. Remove that shared work separately before deleting.'; END IF;
  SELECT coalesce(array_agg(id), '{}') INTO task_ids FROM public.revision_tasks WHERE user_id = owner_id AND ((p_kind = 'subject' AND lower(subject) = lower(subject_name_value)) OR exam_id = ANY(exam_ids) OR linked_practice_set_id = ANY(set_ids));
  INSERT INTO public.pending_content_file_deletions(user_id, file_url) SELECT owner_id, url FROM (
   SELECT unnest(ARRAY[file_url, specification_file_url]) AS url FROM public.exams WHERE id = ANY(exam_ids)
   UNION SELECT unnest(ARRAY[specification_file_url, example_questions_file_url]) FROM public.practice_question_sets WHERE id = ANY(set_ids)
   UNION SELECT unnest(ARRAY[source_file_url, example_paper_url]) FROM public.resource_packs WHERE user_id = owner_id AND (id = ANY(pack_ids) OR (p_kind = 'subject' AND lower(subject_id) = lower(subject_name_value)))
  ) files WHERE url IS NOT NULL AND url <> '' ON CONFLICT DO NOTHING;
  WITH removed AS (SELECT (completed_at AT TIME ZONE 'UTC')::date AS day, sum(round(time_spent_seconds / 60.0))::integer AS minutes, count(*)::integer AS blocks FROM public.practice_set_progress WHERE user_id = owner_id AND set_id = ANY(set_ids) AND completed_at IS NOT NULL GROUP BY 1)
  UPDATE public.daily_goals d SET completed_minutes = greatest(0, d.completed_minutes - r.minutes), blocks_completed = greatest(0, d.blocks_completed - r.blocks), updated_at = now() FROM removed r WHERE d.user_id = owner_id AND d.date = r.day;
  DELETE FROM public.notifications n WHERE n.user_id = owner_id AND ((n.action_data->>'exam_id') = ANY(exam_ids::text[]) OR (n.metadata->>'exam_id') = ANY(exam_ids::text[]) OR (n.action_data->>'set_id') = ANY(set_ids::text[]) OR (n.metadata->>'set_id') = ANY(set_ids::text[]) OR (n.action_data->>'task_id') = ANY(task_ids::text[]));
  DELETE FROM public.ai_tutor_sessions WHERE user_id = owner_id AND (selected_exam_id = ANY(exam_ids::text[]) OR selected_set_id = ANY(set_ids::text[]));
  WITH removed AS (SELECT date_trunc('week', date AT TIME ZONE 'UTC')::date AS week, subject, sum(duration)::integer AS minutes, count(*)::integer AS blocks FROM public.revision_tasks WHERE user_id = owner_id AND id = ANY(task_ids) AND is_completed GROUP BY 1,2)
  UPDATE public.weekly_subject_stats w SET total_minutes = greatest(0, w.total_minutes - r.minutes), blocks_count = greatest(0, w.blocks_count - r.blocks) FROM removed r WHERE w.user_id = owner_id AND w.week_start = r.week AND lower(w.subject) = lower(r.subject);
  DELETE FROM public.revision_tasks WHERE user_id = owner_id AND id = ANY(task_ids);
  DELETE FROM public.exams WHERE user_id = owner_id AND id = ANY(exam_ids); GET DIAGNOSTICS removed_exams = ROW_COUNT;
  DELETE FROM public.practice_question_sets WHERE user_id = owner_id AND id = ANY(set_ids); GET DIAGNOSTICS removed_sets = ROW_COUNT;
  DELETE FROM public.resource_packs r WHERE r.user_id = owner_id AND (r.id = ANY(pack_ids) OR (p_kind = 'subject' AND (lower(r.subject_id) = lower(subject_name_value) OR r.subject_id = subject_catalogue_id::text))) AND NOT EXISTS (SELECT 1 FROM public.exams e WHERE e.resource_pack_id = r.id) AND NOT EXISTS (SELECT 1 FROM public.practice_question_sets s WHERE s.resource_pack_id = r.id);
 END IF;
 IF p_kind = 'subject' THEN
  DELETE FROM public.student_answers a USING public.exams e WHERE a.exam_id = e.id AND a.student_id = owner_id AND (lower(e.subject_id) = lower(subject_name_value) OR e.subject_id = subject_catalogue_id::text);
  DELETE FROM public.exam_submissions s USING public.exams e WHERE s.exam_id = e.id AND s.student_id = owner_id AND (lower(e.subject_id) = lower(subject_name_value) OR e.subject_id = subject_catalogue_id::text);
  DELETE FROM public.favourite_exams f USING public.exams e WHERE f.exam_id = e.id AND f.user_id = owner_id AND (lower(e.subject_id) = lower(subject_name_value) OR e.subject_id = subject_catalogue_id::text);
  DELETE FROM public.revision_goals WHERE user_id = owner_id AND (lower(subject) = lower(subject_name_value) OR subject_id = subject_catalogue_id);
  DELETE FROM public.weekly_subject_stats WHERE user_id = owner_id AND lower(subject) = lower(subject_name_value);
  DELETE FROM public.subject_master_topics WHERE user_id = owner_id AND lower(subject_name) = lower(subject_name_value);
  DELETE FROM public.user_custom_topics WHERE user_id = owner_id AND lower(subject_name) = lower(subject_name_value);
  DELETE FROM public.subject_subtopics WHERE user_id = owner_id AND lower(subject) = lower(subject_name_value);
 END IF;
 UPDATE public.profile_builder_jobs j SET checkpoint = '{}'::jsonb FROM public.profile_builder_requests r WHERE r.user_id = owner_id AND r.saved_profile_id = ANY(profile_ids) AND j.user_id = r.user_id AND j.request_id = r.request_id;
 UPDATE public.profile_builder_requests SET result = NULL, saved_profile_id = NULL WHERE user_id = owner_id AND saved_profile_id = ANY(profile_ids);
 DELETE FROM public.subject_exam_profiles WHERE user_id = owner_id AND id = ANY(profile_ids);
 IF p_kind = 'subject' THEN DELETE FROM public.user_subjects WHERE user_id = owner_id AND id = p_id; END IF;
 IF p_kind = 'subject' OR p_delete_linked THEN
  WITH activity AS (
   SELECT submitted_at AS at FROM public.exam_submissions WHERE student_id = owner_id AND status IN ('submitted','completed','graded') AND submitted_at IS NOT NULL
   UNION ALL SELECT completed_at FROM public.practice_set_progress WHERE user_id = owner_id AND completed_at IS NOT NULL
   UNION ALL SELECT updated_at FROM public.revision_tasks WHERE user_id = owner_id AND is_completed
  ), days AS (SELECT DISTINCT (at AT TIME ZONE 'UTC')::date AS day FROM activity), gaps AS (SELECT day, CASE WHEN day - lag(day) OVER (ORDER BY day) <= 2 THEN 0 ELSE 1 END AS gap FROM days), grouped AS (SELECT day, sum(gap) OVER (ORDER BY day) AS grp FROM gaps), runs AS (SELECT count(*)::integer AS length, max(day) AS last_day FROM grouped GROUP BY grp)
  UPDATE public.user_streaks SET longest_streak = coalesce((SELECT max(length) FROM runs), 0), current_streak = coalesce((SELECT length FROM runs WHERE last_day >= (now() AT TIME ZONE 'UTC')::date - 1 ORDER BY last_day DESC LIMIT 1), 0), last_exam_submitted_at = (SELECT max(at) FROM activity), updated_at = now() WHERE user_id = owner_id;
 END IF;
 RETURN jsonb_build_object('deleted', true, 'exams', removed_exams, 'quizzes', removed_sets);
END;
$$;
REVOKE ALL ON FUNCTION public.delete_subject_or_profile(text, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_subject_or_profile(text, uuid, text, boolean) TO authenticated;