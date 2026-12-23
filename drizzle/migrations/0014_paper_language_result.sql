-- Optional paper-level marking only. Keep the existing raw subject grades
-- and only expose this separate breakdown through the grade-release gate.
CREATE TABLE public.exam_language_results (
  submission_id uuid PRIMARY KEY REFERENCES public.exam_submissions(id) ON DELETE CASCADE,
  raw_score numeric NOT NULL,
  weighted_score numeric NOT NULL,
  language_score integer NOT NULL,
  language_marks integer NOT NULL,
  feedback text NOT NULL
);
ALTER TABLE public.exam_language_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exam_language_results FROM public, anon, authenticated;
GRANT SELECT ON public.exam_language_results TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.finish_language_assessment(
  p_exam_id uuid, p_user_id uuid, p_token uuid, p_results jsonb, p_is_late boolean,
  p_language_score integer, p_language_feedback text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
  -- Same token, eligibility checks and transaction as ordinary marking.
  v_summary := public.finish_exam_responses(p_exam_id,p_user_id,p_token,p_results,p_is_late);
  IF (v_summary->>'totalMarks')::integer IS DISTINCT FROM v_marks THEN
    RAISE EXCEPTION 'The paper total differs from its language assessment';
  END IF;
  v_raw := (v_summary->>'totalScore')::numeric;
  v_subject := round(v_raw * (v_marks - v_weight) / v_marks, 2);
  UPDATE public.exam_submissions SET total_score=v_subject + p_language_score
    WHERE exam_id=p_exam_id AND student_id=p_user_id RETURNING id INTO STRICT v_submission;
  INSERT INTO public.exam_language_results VALUES
    (v_submission, v_raw, v_subject, p_language_score, v_weight, p_language_feedback);
  RETURN jsonb_build_object('totalScore',v_subject+p_language_score,'totalMarks',v_marks);
END $$;
REVOKE ALL ON FUNCTION public.finish_language_assessment(uuid,uuid,uuid,jsonb,boolean,integer,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_language_assessment(uuid,uuid,uuid,jsonb,boolean,integer,text) TO service_role;
