-- No historic grades are changed. A missing allocation leaves the original scheme intact.
ALTER TABLE public.student_answers ADD COLUMN mark_points jsonb, ADD COLUMN self_assessed boolean;
ALTER TABLE public.exam_submissions ADD COLUMN review_version uuid;
ALTER TABLE public.exam_assignments ADD COLUMN IF NOT EXISTS marks_release_date timestamptz;

-- Match the same active assignment for both access and teacher routing.
CREATE FUNCTION public.review_assignments(p_exam_id uuid,p_user_id uuid)
RETURNS SETOF public.exam_assignments LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT ea.* FROM public.exam_assignments ea
  WHERE ea.exam_id=p_exam_id AND ea.is_active AND (ea.release_date IS NULL OR ea.release_date<=now())
    AND ((ea.assignment_type IN ('individual','student') AND ea.target_id=p_user_id)
      OR (ea.assignment_type='group' AND EXISTS (
        SELECT 1 FROM public.group_members gm WHERE gm.group_id=ea.target_id AND gm.student_id=p_user_id AND gm.is_active))
      OR (ea.assignment_type='all' AND EXISTS (
        SELECT 1 FROM public.group_members gm JOIN public.student_groups sg ON sg.id=gm.group_id
        WHERE gm.student_id=p_user_id AND gm.is_active AND sg.is_active AND sg.tutor_id=ea.assigned_by)));
$$;
REVOKE ALL ON FUNCTION public.review_assignments(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.exam_access_info(p_exam_id uuid,p_user_id uuid DEFAULT auth.uid())
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.exams; manager boolean; assigned boolean; released boolean; due boolean; deadline_at timestamptz;
BEGIN
  IF p_user_id IS NULL OR (coalesce(auth.role(),'') <> 'service_role' AND p_user_id IS DISTINCT FROM auth.uid()) THEN
    RETURN jsonb_build_object('hasAccess',false);
  END IF;
  SELECT * INTO e FROM public.exams WHERE id=p_exam_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('hasAccess',false); END IF;
  manager := coalesce(e.user_id=p_user_id,false) OR coalesce(e.assigned_by=p_user_id,false);
  SELECT count(*)>0,coalesce(bool_or(a.is_grades_released),false),min(a.deadline),
    coalesce(bool_and(a.marks_release_date IS NULL OR a.marks_release_date<=now()),false)
    INTO assigned,released,deadline_at,due FROM public.review_assignments(p_exam_id,p_user_id) a;
  -- A time limit on release applies even if the exam-wide switch was flipped early.
  -- A past date alone cannot override a teacher subsequently hiding the grade.
  RETURN jsonb_build_object('hasAccess',manager OR assigned,'isOwner',e.user_id=p_user_id,
    'isManager',manager,'isAssigned',assigned OR e.assigned_by IS NOT NULL,
    'gradesReleased',manager OR (due AND (coalesce(e.grade_released,false) OR released)),
    'deadline',deadline_at);
END $$;

-- Serialize flag-only writes with answer saves and the submission lock. This also
-- works on structured parts without overwriting the private response envelope.
CREATE FUNCTION public.save_exam_flag(p_exam_id uuid,p_question_id uuid,p_flag boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE student uuid := auth.uid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||student::text,0));
  IF p_flag IS NULL OR NOT (public.exam_access_info(p_exam_id,student) @> '{"hasAccess":true}')
    OR NOT EXISTS(SELECT 1 FROM public.exam_questions WHERE id=p_question_id AND exam_id=p_exam_id)
    OR EXISTS(SELECT 1 FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=student
      AND (status IS DISTINCT FROM 'in_progress' OR marking_method IS NOT NULL OR exam_choice_marking IS NOT NULL))
    THEN RAISE EXCEPTION 'Cannot edit this flag'; END IF;
  INSERT INTO public.student_answers(exam_id,student_id,question_id,is_flagged,flagged_at)
    VALUES(p_exam_id,student,p_question_id,p_flag,CASE WHEN p_flag THEN now() END)
  ON CONFLICT(question_id,student_id) DO UPDATE SET is_flagged=excluded.is_flagged,flagged_at=excluded.flagged_at;
END $$;
REVOKE ALL ON FUNCTION public.save_exam_flag(uuid,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_exam_flag(uuid,uuid,boolean) TO authenticated;

-- Include blank and structured flags in the first hand-in. A retry, a timed
-- submission resumed for marking or an upgrade cannot modify the snapshot.
CREATE FUNCTION public.begin_flagged_exam_submission(p_exam_id uuid,p_user_id uuid,p_time_taken integer,
  p_expected_choice_revision integer,p_method text,p_flags uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.exam_submissions; result jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF (s.id IS NULL OR (s.status='in_progress' AND s.marking_method IS NULL AND s.exam_choice_marking IS NULL)) THEN
    IF p_flags IS NULL OR EXISTS(SELECT 1 FROM unnest(p_flags) f WHERE NOT EXISTS
      (SELECT 1 FROM public.exam_questions q WHERE q.exam_id=p_exam_id AND q.id=f))
      THEN RAISE EXCEPTION 'Invalid question flags' USING ERRCODE='22023'; END IF;
    UPDATE public.student_answers SET is_flagged=false,flagged_at=NULL
      WHERE exam_id=p_exam_id AND student_id=p_user_id AND is_flagged AND NOT (question_id=ANY(p_flags));
    INSERT INTO public.student_answers(exam_id,student_id,question_id,is_flagged,flagged_at)
      SELECT DISTINCT p_exam_id,p_user_id,f,true,now() FROM unnest(p_flags) f
      ON CONFLICT(question_id,student_id) DO UPDATE SET is_flagged=true,flagged_at=coalesce(public.student_answers.flagged_at,now());
  END IF;
  result := public.begin_exam_submission(p_exam_id,p_user_id,p_time_taken,p_expected_choice_revision,p_method);
  IF result->>'state'='choice_conflict' THEN RAISE EXCEPTION 'Choices changed' USING ERRCODE='40001'; END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.begin_flagged_exam_submission(uuid,uuid,integer,integer,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_flagged_exam_submission(uuid,uuid,integer,integer,text,uuid[]) TO service_role;

CREATE FUNCTION public.check_review_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE maximum numeric;
BEGIN
  IF TG_OP='UPDATE' AND OLD.is_flagged IS DISTINCT FROM NEW.is_flagged AND EXISTS (
    SELECT 1 FROM public.exam_submissions s WHERE s.student_id=NEW.student_id AND s.exam_id=NEW.exam_id
      AND (s.marking_method IS NOT NULL OR s.status IN ('marking','graded','completed','submitted')))
    THEN RAISE EXCEPTION 'Exam flags are locked'; END IF;
  IF TG_OP='UPDATE' AND (OLD.score,OLD.feedback) IS DISTINCT FROM (NEW.score,NEW.feedback)
    AND OLD.mark_points IS NOT DISTINCT FROM NEW.mark_points THEN NEW.mark_points := NULL; END IF;
  IF NEW.mark_points IS NULL THEN RETURN NEW; END IF;
  SELECT marks INTO STRICT maximum FROM public.exam_questions WHERE id=NEW.question_id AND exam_id=NEW.exam_id;
  IF NEW.score IS NULL OR jsonb_typeof(NEW.mark_points)<>'array' OR jsonb_array_length(NEW.mark_points)=0
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.mark_points) p WHERE
      jsonb_typeof(p->'text') IS DISTINCT FROM 'string' OR btrim(p->>'text')=''
      OR jsonb_typeof(p->'earned') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'worth') IS DISTINCT FROM 'number'
      OR (p->>'worth')::numeric<=0 OR (p->>'earned')::numeric NOT BETWEEN 0 AND (p->>'worth')::numeric
      OR round((p->>'earned')::numeric,2)<>(p->>'earned')::numeric OR round((p->>'worth')::numeric,2)<>(p->>'worth')::numeric)
    OR (SELECT sum((p->>'earned')::numeric) FROM jsonb_array_elements(NEW.mark_points) p) IS DISTINCT FROM NEW.score
    OR (SELECT sum((p->>'worth')::numeric) FROM jsonb_array_elements(NEW.mark_points) p) IS DISTINCT FROM maximum
    THEN RAISE EXCEPTION 'Mark points do not reconcile'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_review_points BEFORE INSERT OR UPDATE ON public.student_answers
FOR EACH ROW EXECUTE FUNCTION public.check_review_points();

-- Reuse the finalizer's existing lease, choice and mark-cap checks. Store the
-- allocation on the same UPDATE as the grade for every marking path.
CREATE OR REPLACE FUNCTION public.finish_exam_marking(
  p_exam_id uuid,p_user_id uuid,p_token uuid,p_results jsonb,p_is_late boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_submission public.exam_submissions;
  v_expected integer;
  v_count integer;
  v_total numeric := 0;
  v_marks integer;
  v_caps jsonb;
  v_result jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO STRICT v_submission FROM public.exam_submissions
    WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF v_submission.status<>'marking' OR v_submission.marking_token IS DISTINCT FROM p_token THEN
    RAISE EXCEPTION 'Marking claim expired';
  END IF;
  IF v_submission.exam_choice_marking IS NULL THEN
    IF EXISTS(SELECT 1 FROM public.exams WHERE id=p_exam_id
      AND generation_context #> '{profile_template,plan,choiceSections}' IS NOT NULL) THEN
      RAISE EXCEPTION 'Optional question choices must be frozen before marking';
    END IF;
    SELECT count(*),coalesce(sum(marks),0) INTO v_expected,v_marks FROM public.exam_questions WHERE exam_id=p_exam_id;
    IF v_expected=0 THEN RAISE EXCEPTION 'Incomplete marking results'; END IF;
  ELSE
    v_caps := v_submission.exam_choice_marking->'markCaps';
    v_marks := (v_submission.exam_choice_marking->>'totalMarks')::integer;
    SELECT count(*) INTO v_expected FROM jsonb_object_keys(v_caps);
  END IF;
  IF jsonb_typeof(p_results) IS DISTINCT FROM 'array' OR jsonb_array_length(p_results)<>v_expected THEN
    RAISE EXCEPTION 'Incomplete marking results';
  END IF;
  SELECT count(DISTINCT r->>'question_id') INTO v_count FROM jsonb_array_elements(p_results) AS r;
  IF v_count<>v_expected THEN RAISE EXCEPTION 'Duplicate marking results'; END IF;
  FOR v_result IN SELECT value FROM jsonb_array_elements(p_results) LOOP
    IF jsonb_typeof(v_result->'score') IS DISTINCT FROM 'number' OR NOT EXISTS (
      SELECT 1 FROM public.exam_questions AS q WHERE q.exam_id=p_exam_id AND q.id=(v_result->>'question_id')::uuid
        AND (v_caps IS NULL OR (v_caps->>q.id::text)::integer=q.marks)
        AND (v_result->>'score')::numeric BETWEEN 0 AND q.marks) THEN
      RAISE EXCEPTION 'Invalid marking result';
    END IF;
    v_total := v_total+(v_result->>'score')::numeric;
    UPDATE public.student_answers SET mark_points=v_result->'mark_points',
      self_assessed=(v_result->>'self_assessed')::boolean,score=(v_result->>'score')::numeric,feedback=v_result->>'feedback',
      is_correct=(v_result->>'is_correct')::boolean
      WHERE exam_id=p_exam_id AND student_id=p_user_id AND question_id=(v_result->>'question_id')::uuid;
  END LOOP;
  IF v_total>v_marks THEN RAISE EXCEPTION 'Marks exceed the achievable total'; END IF;
  UPDATE public.exam_submissions SET status='graded',total_score=v_total,total_marks=v_marks,
    time_remaining_seconds=NULL,is_late=p_is_late,marking_token=NULL,marking_error=NULL WHERE id=v_submission.id;
  RETURN jsonb_build_object('totalScore',v_total,'totalMarks',v_marks);
END $$;
