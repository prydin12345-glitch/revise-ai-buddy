-- Only the operator may nominate the Examly owner. Personal reports queue
-- privately until configured. No student, teacher or generic admin grants.
CREATE TABLE public.mark_report_owner (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE TABLE public.mark_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.exam_submissions(id) ON DELETE CASCADE,
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.exam_questions(id) ON DELETE CASCADE,
  version uuid NOT NULL,
  -- NULL is the private Examly queue, never a broadcast.
  teacher_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  note text CHECK (length(note)<=4000), -- NULL tombstone protects an undo from stale retries.
  revision integer NOT NULL DEFAULT 1,
  last_request uuid NOT NULL,
  session_id uuid NOT NULL,
  deliver_at timestamptz NOT NULL,
  opened_at timestamptz,
  UNIQUE(submission_id,version,question_id)
);
CREATE INDEX mark_reports_delivery ON public.mark_reports(teacher_id,deliver_at) WHERE note IS NOT NULL;
ALTER TABLE public.mark_report_owner ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mark_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mark_report_owner,public.mark_reports FROM PUBLIC,anon,authenticated;

-- Rotate only on a new grade. Previously sent reports are never applied to
-- revised marks. A direct teacher adjustment also invalidates the old version.
CREATE FUNCTION public.rotate_mark_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='student_answers' THEN
    IF (OLD.score,OLD.feedback,OLD.mark_points) IS DISTINCT FROM (NEW.score,NEW.feedback,NEW.mark_points) THEN
      UPDATE public.exam_submissions SET review_version=gen_random_uuid()
        WHERE exam_id=NEW.exam_id AND student_id=NEW.student_id AND status='graded';
    END IF;
  ELSIF NEW.status='graded' AND (OLD.status,OLD.total_score,OLD.marking_method)
      IS DISTINCT FROM (NEW.status,NEW.total_score,NEW.marking_method) THEN
    NEW.review_version:=gen_random_uuid();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rotate_review_version BEFORE UPDATE OF status,total_score,marking_method ON public.exam_submissions
FOR EACH ROW EXECUTE FUNCTION public.rotate_mark_review();
CREATE TRIGGER invalidate_review_version AFTER UPDATE OF score,feedback,mark_points ON public.student_answers
FOR EACH ROW EXECUTE FUNCTION public.rotate_mark_review();

-- Re-evaluate access for both sides at the time of each operation. Only a
-- uniquely identified assigning teacher can receive an assigned student's note.
CREATE FUNCTION public.mark_report_scope(p_submission uuid,p_version uuid)
RETURNS TABLE(student uuid,exam uuid,teacher uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT s.student_id,s.exam_id,CASE WHEN e.user_id=s.student_id THEN NULL ELSE a.assigner END
  FROM public.exam_submissions s JOIN public.exams e ON e.id=s.exam_id
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT x.assigned_by) AS recipients, (array_agg(x.assigned_by))[1] AS assigner,
      bool_and(x.marks_release_date IS NULL OR x.marks_release_date<=now()) AS due,
      bool_or(x.is_grades_released) AS released
    FROM public.review_assignments(s.exam_id,s.student_id) x
  ) a
  WHERE s.id=p_submission AND coalesce(s.review_version,s.id)=p_version
    AND s.status='graded' AND s.marking_method IS DISTINCT FROM 'self'
    AND ((e.user_id=s.student_id AND (e.assigned_by IS NULL OR e.assigned_by=s.student_id))
      OR (e.user_id<>s.student_id AND a.recipients=1 AND a.assigner IS NOT NULL AND a.assigner<>s.student_id
          AND a.due AND (e.grade_released OR a.released)));
$$;
REVOKE ALL ON FUNCTION public.mark_report_scope(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.reportable_questions(p_submission uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT a.question_id FROM public.exam_submissions s
  JOIN public.student_answers a ON a.exam_id=s.exam_id AND a.student_id=s.student_id
  JOIN public.exam_questions q ON q.id=a.question_id AND q.exam_id=s.exam_id
  JOIN public.exams e ON e.id=s.exam_id
  WHERE s.id=p_submission AND a.score IS NOT NULL AND a.score BETWEEN 0 AND q.marks
    AND a.self_assessed IS NOT TRUE AND coalesce(a.answer_text,'') NOT LIKE 'drawing:%'
    AND ((s.exam_choice_marking IS NULL AND e.generation_context #> '{profile_template,plan,choiceSections}' IS NULL)
      OR (s.exam_choice_marking->'markCaps') ? q.id::text);
$$;
REVOKE ALL ON FUNCTION public.reportable_questions(uuid) FROM PUBLIC,anon,authenticated;

-- One authenticated RPC for the student's page. An expired deadline is a
-- delivered report, even when pagehide could not reach the server. No cron.
CREATE FUNCTION public.student_mark_reports(p_exam uuid,p_version uuid,p_session uuid,p_action text,
  p_question uuid DEFAULT NULL,p_note text DEFAULT NULL,p_revision integer DEFAULT NULL,p_request uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sid uuid; target uuid; r public.mark_reports; student_id_ uuid:=auth.uid(); answer jsonb;
BEGIN
  SELECT s.id INTO sid FROM public.exam_submissions s
    WHERE s.exam_id=p_exam AND s.student_id=student_id_ FOR UPDATE;
  SELECT teacher INTO target FROM public.mark_report_scope(sid,p_version) WHERE student=student_id_;
  IF NOT FOUND OR p_session IS NULL OR NOT public.can_read_exam_solutions(p_exam) THEN
    RAISE EXCEPTION 'Grade unavailable or changed' USING ERRCODE='42501'; END IF;
  IF p_action IN ('leave','active') THEN
    UPDATE public.mark_reports SET deliver_at=CASE WHEN p_action='leave' THEN now() ELSE now()+interval '10 minutes' END
      WHERE submission_id=sid AND version=p_version AND teacher_id IS NOT DISTINCT FROM target
        AND session_id=p_session AND opened_at IS NULL AND note IS NOT NULL AND deliver_at>now();
    RETURN '{}'::jsonb;
  ELSIF p_action='list' THEN
    SELECT coalesce(jsonb_object_agg(q,jsonb_build_object('note',m.note,'revision',coalesce(m.revision,0),
      'opened',m.opened_at IS NOT NULL,'request',m.last_request)), '{}') INTO answer
    FROM public.reportable_questions(sid) q LEFT JOIN public.mark_reports m
      ON m.submission_id=sid AND m.version=p_version AND m.question_id=q
    WHERE m.teacher_id IS NOT DISTINCT FROM target OR m.id IS NULL;
    RETURN answer;
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('save','undo') OR p_request IS NULL OR p_revision IS NULL
    OR (p_action='save' AND (p_note IS NULL OR length(p_note)>4000))
    OR NOT EXISTS(SELECT 1 FROM public.reportable_questions(sid) q WHERE q=p_question)
    THEN RAISE EXCEPTION 'Invalid mark report' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM public.mark_reports WHERE submission_id=sid AND version=p_version AND question_id=p_question FOR UPDATE;
  IF r.teacher_id IS DISTINCT FROM target AND r.id IS NOT NULL THEN RAISE EXCEPTION 'Recipient changed' USING ERRCODE='42501'; END IF;
  IF r.last_request=p_request THEN RETURN jsonb_build_object('revision',r.revision); END IF;
  IF r.opened_at IS NOT NULL OR coalesce(r.revision,0)<>p_revision THEN
    RAISE EXCEPTION 'Report opened or changed' USING ERRCODE='P0001'; END IF;
  -- All pending drafts on this page share the same fallback dispatch time.
  UPDATE public.mark_reports SET deliver_at=now()+interval '10 minutes'
    WHERE submission_id=sid AND version=p_version AND session_id=p_session AND opened_at IS NULL AND deliver_at>now();
  INSERT INTO public.mark_reports(submission_id,exam_id,question_id,version,teacher_id,note,last_request,session_id,deliver_at)
    VALUES(sid,p_exam,p_question,p_version,target,CASE WHEN p_action='save' THEN p_note END,p_request,p_session,now()+interval '10 minutes')
    ON CONFLICT(submission_id,version,question_id) DO UPDATE SET
      note=excluded.note,revision=mark_reports.revision+1,last_request=excluded.last_request,session_id=excluded.session_id,
      deliver_at=CASE WHEN mark_reports.note IS NULL THEN excluded.deliver_at
        ELSE least(mark_reports.deliver_at,excluded.deliver_at) END
    RETURNING * INTO r;
  RETURN jsonb_build_object('revision',r.revision);
END $$;
REVOKE ALL ON FUNCTION public.student_mark_reports(uuid,uuid,uuid,text,uuid,text,integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.student_mark_reports(uuid,uuid,uuid,text,uuid,text,integer,uuid) TO authenticated;

-- A notification summary is not an open. No note or student data in previews.
CREATE FUNCTION public.mark_report_inbox(p_open uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids uuid[]; detail jsonb; recipient uuid:=auth.uid();
BEGIN
  SELECT array_agg(m.id) INTO ids FROM public.mark_reports m
  WHERE m.note IS NOT NULL AND m.deliver_at<=now() AND (p_open IS NULL OR m.id=p_open)
    AND (m.teacher_id=recipient OR (m.teacher_id IS NULL AND EXISTS(
      SELECT 1 FROM public.mark_report_owner WHERE user_id=recipient)))
    AND EXISTS(SELECT 1 FROM public.mark_report_scope(m.submission_id,m.version) sc
      WHERE sc.teacher IS NOT DISTINCT FROM m.teacher_id)
    AND m.question_id IN (SELECT public.reportable_questions(m.submission_id));
  IF p_open IS NULL THEN
    RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'opened',opened_at IS NOT NULL)
      ORDER BY opened_at IS NOT NULL,deliver_at DESC) FROM public.mark_reports WHERE id=ANY(ids)), '[]');
  END IF;
  -- Serialize opening with editing and undo. Recheck delivery under the row lock.
  UPDATE public.mark_reports SET opened_at=coalesce(opened_at,now())
    WHERE id=p_open AND id=ANY(ids) AND note IS NOT NULL AND deliver_at<=now();
  IF NOT FOUND THEN RAISE EXCEPTION 'Report unavailable' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('note',m.note,'exam',e.title,'student',s.student_id,'number',q.question_number,
      'question',q.question_text,'score',a.score,'worth',q.marks,'feedback',a.feedback,'answer',a.answer_text,'scheme',q.correct_answer)
    INTO detail FROM public.mark_reports m JOIN public.exam_submissions s ON s.id=m.submission_id
    JOIN public.exams e ON e.id=m.exam_id JOIN public.exam_questions q ON q.id=m.question_id
    JOIN public.student_answers a ON a.exam_id=m.exam_id AND a.question_id=m.question_id AND a.student_id=s.student_id
    WHERE m.id=p_open;
  RETURN detail;
END $$;
REVOKE ALL ON FUNCTION public.mark_report_inbox(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_report_inbox(uuid) TO authenticated;
