-- One original submission and one current grade, even after a self-to-AI upgrade.
-- NULL marking_method means an untouched legacy record or an exam still in progress.
BEGIN;
ALTER TABLE public.exam_submissions
  ADD COLUMN marking_method text CHECK (marking_method IN ('pending','self','ai')),
  ADD COLUMN self_marks jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(self_marks)='object'),
  ADD COLUMN self_mark_revision integer NOT NULL DEFAULT 0 CHECK (self_mark_revision >= 0);

-- Append only the method to the existing owner-scoped metadata view. Keep its
-- release checks, grants and security barrier. No self-mark drafts in the view.
CREATE OR REPLACE VIEW public.exam_submission_metadata WITH (security_barrier=true) AS
  SELECT s.id,s.exam_id,s.student_id,s.status,s.time_remaining_seconds,s.last_accessed_at,
         s.exam_started_at,s.submitted_at,s.time_taken_seconds,
         CASE WHEN public.can_read_exam_solutions(s.exam_id) THEN s.total_score ELSE NULL END AS total_score,
         CASE WHEN public.can_read_exam_solutions(s.exam_id) THEN s.total_marks ELSE NULL END AS total_marks,
         s.marking_method
  FROM public.exam_submissions s
  WHERE s.student_id=auth.uid() AND
    coalesce((public.exam_access_info(s.exam_id,auth.uid())->>'hasAccess')::boolean,false);

-- Closing a tab after submission must not restart the clock, including when
-- marking failed and the student has frozen answers awaiting a retry.
CREATE OR REPLACE FUNCTION public.save_exam_progress_secure(p_exam_id uuid,p_user_id uuid,p_remaining integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT coalesce((public.exam_access_info(p_exam_id,p_user_id)->>'hasAccess')::boolean,false) THEN
    RAISE EXCEPTION 'Forbidden'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text || ':' || p_user_id::text,0));
  INSERT INTO public.exam_submissions(exam_id,student_id,status,submitted_at,exam_started_at,time_remaining_seconds,last_accessed_at)
    VALUES(p_exam_id,p_user_id,'in_progress',NULL,now(),p_remaining,now())
  ON CONFLICT(exam_id,student_id) DO UPDATE SET last_accessed_at=now(),
    time_remaining_seconds=coalesce(p_remaining,exam_submissions.time_remaining_seconds)
    WHERE exam_submissions.status IN ('in_progress','marking_failed')
      AND exam_submissions.marking_method IS NULL AND exam_submissions.exam_choice_marking IS NULL;
END $$;

-- Keep the answer lock after failed AI marking, including on compulsory-only papers.
CREATE OR REPLACE FUNCTION public.guard_exam_answer_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.exam_submissions;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.exam_questions q WHERE q.id=NEW.question_id AND q.exam_id=NEW.exam_id) THEN
    RAISE EXCEPTION 'Question does not belong to exam';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.exam_id::text||':'||NEW.student_id::text,0));
  SELECT * INTO s FROM public.exam_submissions WHERE exam_id=NEW.exam_id AND student_id=NEW.student_id FOR UPDATE;
  IF TG_OP='INSERT' OR (NEW.answer_text,NEW.answer_latex,NEW.answer_format,NEW.table_answers)
    IS DISTINCT FROM (OLD.answer_text,OLD.answer_latex,OLD.answer_format,OLD.table_answers) THEN
    IF s.marking_method IS NOT NULL OR s.exam_choice_marking IS NOT NULL OR s.status IN ('marking','graded','submitted','completed') THEN
      RAISE EXCEPTION 'Exam answers are locked';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_frozen_exam_response_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_exam_id uuid;
BEGIN
  SELECT q.exam_id INTO v_exam_id FROM public.question_response_contracts c
    JOIN public.exam_questions q ON q.id=c.exam_question_id WHERE c.id=NEW.contract_id;
  IF v_exam_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_exam_id::text||':'||NEW.user_id::text,0));
    IF EXISTS (SELECT 1 FROM public.exam_submissions WHERE exam_id=v_exam_id
      AND student_id=NEW.user_id AND (exam_choice_marking IS NOT NULL OR marking_method IS NOT NULL)) THEN
      RAISE EXCEPTION 'Exam answers are locked';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Old service workers may claim only legacy/unfrozen submissions. New workers
-- call this through claim_exam_responses once, to reuse its structured answer
-- transfer, optional revision check and canonical frozen choice snapshot.
CREATE OR REPLACE FUNCTION public.claim_exam_marking(p_exam_id uuid,p_user_id uuid,p_time_taken integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.exam_submissions; v_token uuid := gen_random_uuid();
BEGIN
  IF NOT coalesce((public.exam_access_info(p_exam_id,p_user_id)->>'hasAccess')::boolean,false) THEN
    RAISE EXCEPTION 'Forbidden'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text || ':' || p_user_id::text,0));
  INSERT INTO public.exam_submissions(exam_id,student_id,status,submitted_at)
    VALUES(p_exam_id,p_user_id,'in_progress',NULL) ON CONFLICT(exam_id,student_id) DO NOTHING;
  SELECT * INTO STRICT s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF s.status IN ('graded','completed') THEN RETURN jsonb_build_object('state','graded'); END IF;
  IF s.marking_method IS NOT NULL OR s.status='submitted' OR
     (s.status='marking' AND s.marking_started_at > now()-interval '5 minutes') THEN
    RETURN jsonb_build_object('state','busy'); END IF;
  UPDATE public.exam_submissions SET status='marking',marking_token=v_token,
    marking_started_at=now(),marking_error=NULL,total_score=NULL,total_marks=NULL,
    submitted_at=coalesce(CASE WHEN status IN ('marking','marking_failed') THEN submitted_at END,now()),
    time_taken_seconds=greatest(0,coalesce(p_time_taken,0)) WHERE id=s.id;
  RETURN jsonb_build_object('state','claimed','token',v_token);
END $$;

CREATE FUNCTION public.begin_exam_submission(
  p_exam_id uuid, p_user_id uuid, p_time_taken integer, p_expected_choice_revision integer, p_method text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  s public.exam_submissions;
  info jsonb := public.exam_access_info(p_exam_id,p_user_id);
  claim jsonb;
  lease uuid;
  route jsonb := '{}'::jsonb;
BEGIN
  IF NOT coalesce((info->>'hasAccess')::boolean,false) OR
    (p_method='self' AND NOT (info @> '{"isOwner":true}' OR info @> '{"isManager":true}' OR info @> '{"gradesReleased":true}')) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('freeze','self','ai','upgrade') THEN
    RAISE EXCEPTION 'Unknown marking method' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF s.id IS NOT NULL AND s.status IS NULL THEN
    RAISE EXCEPTION 'Cannot verify submission status' USING ERRCODE='55P03';
  END IF;
  IF s.status='completed' OR (s.status='submitted' AND s.marking_method IS NULL)
     OR (s.status='graded' AND (s.marking_method IS DISTINCT FROM 'self' OR p_method<>'upgrade')) THEN
    RETURN jsonb_build_object('state','graded','method',s.marking_method,'isLate',s.is_late);
  END IF;
  IF s.status='marking' AND s.marking_started_at>now()-interval '5 minutes' THEN
    RETURN jsonb_build_object('state','busy','method',s.marking_method);
  END IF;
  IF p_method='upgrade' AND (s.marking_method IS DISTINCT FROM 'self' OR s.status NOT IN ('graded','marking')) THEN
    RAISE EXCEPTION 'Only a finished self-marked submission can request AI review' USING ERRCODE='22023';
  END IF;

  IF s.marking_method IS NULL THEN
    claim := public.claim_exam_responses(p_exam_id,p_user_id,p_time_taken,p_expected_choice_revision);
    IF claim->>'state' IS DISTINCT FROM 'claimed' THEN RETURN claim; END IF;
    SELECT * INTO STRICT s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id;
    lease := s.marking_token;
    -- Late status belongs to the original submission, not the day on which
    -- an interrupted student resumes marking, or upgrades their grade.
    UPDATE public.exam_submissions SET is_late=coalesce(s.submitted_at>(info->>'deadline')::timestamptz,false)
      WHERE id=s.id RETURNING * INTO s;
  ELSIF (s.marking_method='ai' AND p_method<>'ai') OR
        (s.marking_method='self' AND s.status='marking' AND p_method<>'upgrade') THEN
    RETURN jsonb_build_object('state','busy','method',s.marking_method);
  END IF;
  route := jsonb_build_object('isLate',s.is_late);
  IF s.exam_choice_marking IS NOT NULL THEN
    route := route || jsonb_build_object('totalMarks',s.exam_choice_marking->'totalMarks','selectedQuestionIds',
      ARRAY(SELECT jsonb_object_keys(s.exam_choice_marking->'markCaps') ORDER BY 1));
  END IF;
  IF s.marking_method='self' AND s.status='submitted' THEN
    RETURN route || jsonb_build_object('state','self','method','self');
  END IF;
  IF p_method IN ('freeze','self') THEN
    UPDATE public.exam_submissions SET status='submitted',time_remaining_seconds=NULL,
      marking_method=CASE WHEN p_method='freeze' THEN 'pending' ELSE 'self' END,
      marking_token=NULL,marking_started_at=NULL WHERE id=s.id RETURNING * INTO s;
    RETURN route || jsonb_build_object('state',CASE WHEN p_method='freeze' THEN 'frozen' ELSE 'self' END,
      'method',s.marking_method);
  END IF;

  -- Retry/upgrade only the frozen work. Never replace the original clock or
  -- re-read mutable choices. Keep the self grade until AI completion succeeds.
  lease := coalesce(lease,gen_random_uuid());
  UPDATE public.exam_submissions SET status='marking',marking_token=lease,marking_started_at=now(),
    time_remaining_seconds=NULL,marking_error=NULL,
    marking_method=CASE WHEN p_method='upgrade' THEN 'self' ELSE 'ai' END WHERE id=s.id;
  RETURN route || jsonb_build_object('state','claimed','method','ai','token',lease);
END $$;

CREATE OR REPLACE FUNCTION public.fail_exam_marking(p_exam_id uuid,p_user_id uuid,p_token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE public.exam_submissions SET status=CASE WHEN marking_method='self' THEN 'graded' ELSE 'marking_failed' END,
    marking_error='Marking could not finish. Your answers are saved. Please retry.',marking_token=NULL
  WHERE exam_id=p_exam_id AND student_id=p_user_id AND marking_token=p_token AND status='marking';
$$;

-- Partial, revisioned drafts. The Edge Function validates question-specific
-- increments and blank responses; SQL also rejects foreign/optional scores.
CREATE FUNCTION public.save_self_marks(p_exam_id uuid,p_user_id uuid,p_revision integer,p_marks jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  s public.exam_submissions;
  language_marks integer;
  conflict boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO STRICT s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF s.marking_method IS DISTINCT FROM 'self' OR s.status IS DISTINCT FROM 'submitted' THEN
    RAISE EXCEPTION 'Self marking is locked' USING ERRCODE='55P03';
  END IF;
  IF p_revision IS NULL OR p_revision<0 OR jsonb_typeof(p_marks) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid scores' USING ERRCODE='22023';
  END IF;
  SELECT (generation_context #>> '{profile_template,plan,exercises,languageMarks}')::integer
    INTO language_marks FROM public.exams WHERE id=p_exam_id;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_marks) m
    LEFT JOIN public.exam_questions q ON q.exam_id=p_exam_id AND m.key=q.id::text
      AND (s.exam_choice_marking IS NULL OR (s.exam_choice_marking->'markCaps') ? m.key)
    WHERE jsonb_typeof(m.value)<>'number'
      OR (m.value::text)::numeric<>round((m.value::text)::numeric,CASE WHEN m.key='__language' THEN 0 ELSE 2 END)
      OR (m.value::text)::numeric NOT BETWEEN 0 AND
        coalesce(CASE WHEN m.key='__language' THEN language_marks ELSE q.marks END,-1)
  ) THEN RAISE EXCEPTION 'Invalid or unselected score' USING ERRCODE='22023'; END IF;
  -- An acknowledged write that lost its HTTP response can be replayed.
  conflict := p_revision IS DISTINCT FROM s.self_mark_revision AND p_marks<>s.self_marks;
  IF NOT conflict AND p_marks<>s.self_marks THEN
    UPDATE public.exam_submissions SET self_marks=p_marks,self_mark_revision=self_mark_revision+1
      WHERE id=s.id RETURNING * INTO s;
  END IF;
  RETURN jsonb_build_object('revision',s.self_mark_revision,'marks',s.self_marks,'conflict',conflict);
END $$;

-- Use the existing language weighting for both modes. Self scores belong to
-- the whole question; no synthetic AI rubric-unit judgments are recorded.
CREATE OR REPLACE FUNCTION public.finish_language_assessment(
  p_exam_id uuid, p_user_id uuid, p_token uuid, p_results jsonb, p_is_late boolean,
  p_language_score integer, p_language_feedback text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_plan jsonb;
  v_summary jsonb;
  v_weight integer;
  v_marks integer;
  v_raw numeric;
  v_subject numeric;
  v_submission uuid;
BEGIN
  SELECT generation_context #> '{profile_template,plan}' INTO STRICT v_plan FROM public.exams WHERE id=p_exam_id;
  v_weight := (v_plan #>> '{exercises,languageMarks}')::integer;
  v_marks := (v_plan->>'totalMarks')::integer;
  IF v_weight IS NULL OR v_marks IS NULL OR v_weight NOT BETWEEN 1 AND v_marks-1
     OR v_plan ? 'choiceSections' OR v_plan->>'mode' IS DISTINCT FROM 'full_mock'
     OR p_language_score IS NULL OR p_language_score NOT BETWEEN 0 AND v_weight
     OR coalesce(length(trim(p_language_feedback)),0) NOT BETWEEN 1 AND 1200 THEN
    RAISE EXCEPTION 'Invalid paper language result';
  END IF;
  IF EXISTS (SELECT 1 FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id AND marking_method='self') THEN
    v_summary := public.finish_exam_marking(p_exam_id,p_user_id,p_token,p_results,p_is_late);
  ELSE
    v_summary := public.finish_exam_responses(p_exam_id,p_user_id,p_token,p_results,p_is_late);
  END IF;
  IF (v_summary->>'totalMarks')::integer IS DISTINCT FROM v_marks THEN
    RAISE EXCEPTION 'The paper total differs from its language assessment';
  END IF;
  v_raw := (v_summary->>'totalScore')::numeric;
  v_subject := round(v_raw * (v_marks - v_weight) / v_marks, 2);
  UPDATE public.exam_submissions SET total_score=v_subject + p_language_score
    WHERE exam_id=p_exam_id AND student_id=p_user_id RETURNING id INTO STRICT v_submission;
  INSERT INTO public.exam_language_results VALUES
    (v_submission, v_raw, v_subject, p_language_score, v_weight, p_language_feedback)
  ON CONFLICT(submission_id) DO UPDATE SET raw_score=EXCLUDED.raw_score,weighted_score=EXCLUDED.weighted_score,
    language_score=EXCLUDED.language_score,language_marks=EXCLUDED.language_marks,feedback=EXCLUDED.feedback;
  RETURN jsonb_build_object('totalScore',v_subject+p_language_score,'totalMarks',v_marks);
END $$;

CREATE FUNCTION public.complete_exam_submission(
  p_exam_id uuid, p_user_id uuid, p_token uuid, p_results jsonb, p_is_late boolean,
  p_language_score integer, p_language_feedback text, p_self_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  s public.exam_submissions;
  lease uuid := p_token;
  scores jsonb;
  late boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO STRICT s FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  late := coalesce(s.is_late,p_is_late,false);
  IF s.marking_method IS NULL OR s.marking_method='pending' THEN RAISE EXCEPTION 'No marking method selected'; END IF;
  IF s.status='graded' AND s.marking_method='self' AND p_self_revision=s.self_mark_revision AND p_token IS NULL THEN
    RETURN jsonb_build_object('totalScore',s.total_score,'totalMarks',s.total_marks,'alreadyGraded',true);
  END IF;
  IF p_self_revision IS NOT NULL THEN
    IF s.status IS DISTINCT FROM 'submitted' OR s.marking_method<>'self' OR p_token IS NOT NULL
       OR s.self_mark_revision<>p_self_revision THEN
      RAISE EXCEPTION 'Self marks changed; reload before finishing' USING ERRCODE='55P03';
    END IF;
    SELECT coalesce(jsonb_object_agg(r->>'question_id',r->'score'),'{}'::jsonb)
      INTO scores FROM jsonb_array_elements(p_results) r;
    IF p_language_score IS NOT NULL THEN scores := scores || jsonb_build_object('__language',p_language_score); END IF;
    IF scores IS DISTINCT FROM s.self_marks THEN RAISE EXCEPTION 'Scores differ from saved self marks'; END IF;
    -- Internal, transaction-local claim for the standard total and eligibility checks.
    lease := gen_random_uuid();
    UPDATE public.exam_submissions SET status='marking',marking_token=lease WHERE id=s.id;
  ELSE
    IF p_token IS NULL OR s.status IS DISTINCT FROM 'marking' OR s.marking_token IS DISTINCT FROM p_token THEN
      RAISE EXCEPTION 'Marking claim expired';
    END IF;
    IF s.marking_method='self' THEN
      UPDATE public.exam_submissions SET marking_method='ai' WHERE id=s.id;
    END IF;
  END IF;

  IF p_language_score IS NOT NULL THEN
    RETURN public.finish_language_assessment(p_exam_id,p_user_id,lease,p_results,late,p_language_score,p_language_feedback);
  ELSIF EXISTS (SELECT 1 FROM public.exams WHERE id=p_exam_id AND
          (generation_context #>> '{profile_template,plan,exercises,languageMarks}')::integer > 0) THEN
    RAISE EXCEPTION 'Missing language score';
  ELSIF p_self_revision IS NOT NULL THEN
    RETURN public.finish_exam_marking(p_exam_id,p_user_id,lease,p_results,late);
  ELSE
    RETURN public.finish_exam_responses(p_exam_id,p_user_id,lease,p_results,late);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.begin_exam_submission(uuid,uuid,integer,integer,text),
  public.save_self_marks(uuid,uuid,integer,jsonb),
  public.complete_exam_submission(uuid,uuid,uuid,jsonb,boolean,integer,text,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_exam_submission(uuid,uuid,integer,integer,text),
  public.save_self_marks(uuid,uuid,integer,jsonb),
  public.complete_exam_submission(uuid,uuid,uuid,jsonb,boolean,integer,text,integer)
  TO service_role;
COMMIT;
