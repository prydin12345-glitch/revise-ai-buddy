CREATE OR REPLACE FUNCTION public.cleanup_deleted_subject_responses() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 DELETE FROM public.question_response_drafts d USING public.question_response_contracts c, public.exam_questions q, public.exams e
 WHERE d.user_id = OLD.user_id AND d.contract_id = c.id AND c.exam_question_id = q.id AND q.exam_id = e.id
 AND (lower(e.subject_id) = lower(OLD.subject_name) OR e.subject_id = OLD.subject_id::text);
 DELETE FROM public.question_response_results r USING public.question_response_contracts c, public.exam_questions q, public.exams e
 WHERE r.user_id = OLD.user_id AND r.contract_id = c.id AND c.exam_question_id = q.id AND q.exam_id = e.id
 AND (lower(e.subject_id) = lower(OLD.subject_name) OR e.subject_id = OLD.subject_id::text);
 DELETE FROM public.notifications n USING public.exams e WHERE n.user_id = OLD.user_id
 AND ((n.action_data->>'exam_id') = e.id::text OR (n.metadata->>'exam_id') = e.id::text OR position(e.id::text IN coalesce(n.link_url,'')) > 0)
 AND (lower(e.subject_id) = lower(OLD.subject_name) OR e.subject_id = OLD.subject_id::text);
 DELETE FROM public.ai_tutor_sessions s USING public.exams e WHERE s.user_id = OLD.user_id AND s.selected_exam_id = e.id::text
 AND (lower(e.subject_id) = lower(OLD.subject_name) OR e.subject_id = OLD.subject_id::text);
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_deleted_subject_responses() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER cleanup_deleted_subject_responses BEFORE DELETE ON public.user_subjects FOR EACH ROW EXECUTE FUNCTION public.cleanup_deleted_subject_responses();