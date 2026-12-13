-- The protected attempt plan defines optional groups. The student chooses
-- parent questions and marking keeps the chosen part IDs and denominator.
ALTER TABLE public.exam_submissions
  ADD COLUMN exam_choice_selection text[],
  ADD COLUMN exam_choice_revision integer NOT NULL DEFAULT 0 CHECK (exam_choice_revision >= 0),
  ADD COLUMN exam_choice_marking jsonb;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_exam_answer_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_status text; v_choice_frozen boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.exam_questions q WHERE q.id=NEW.question_id AND q.exam_id=NEW.exam_id) THEN
    RAISE EXCEPTION 'Question does not belong to exam';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.exam_id::text||':'||NEW.student_id::text,0));
  SELECT status,exam_choice_marking IS NOT NULL INTO v_status,v_choice_frozen
    FROM public.exam_submissions WHERE exam_id=NEW.exam_id AND student_id=NEW.student_id FOR UPDATE;
  IF TG_OP='INSERT' OR (NEW.answer_text,NEW.answer_latex,NEW.answer_format,NEW.table_answers)
    IS DISTINCT FROM (OLD.answer_text,OLD.answer_latex,OLD.answer_format,OLD.table_answers) THEN
    IF v_choice_frozen OR v_status IN ('marking','graded','submitted','completed') THEN
      RAISE EXCEPTION 'Exam answers are locked';
    END IF;
  END IF;
  RETURN NEW;
END $$;

--> statement-breakpoint
CREATE FUNCTION public.guard_frozen_exam_response_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_exam_id uuid;
BEGIN
  SELECT q.exam_id INTO v_exam_id FROM public.question_response_contracts c
    JOIN public.exam_questions q ON q.id=c.exam_question_id WHERE c.id=NEW.contract_id;
  IF v_exam_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_exam_id::text||':'||NEW.user_id::text,0));
    IF EXISTS (SELECT 1 FROM public.exam_submissions WHERE exam_id=v_exam_id
      AND student_id=NEW.user_id AND exam_choice_marking IS NOT NULL) THEN
      RAISE EXCEPTION 'Exam answers are locked';
    END IF;
  END IF;
  RETURN NEW;
END $$;

--> statement-breakpoint
CREATE TRIGGER guard_frozen_exam_response_draft BEFORE INSERT OR UPDATE ON public.question_response_drafts
  FOR EACH ROW EXECUTE FUNCTION public.guard_frozen_exam_response_draft();

--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_frozen_exam_response_draft() FROM PUBLIC,anon,authenticated;

--> statement-breakpoint
CREATE FUNCTION public.exam_choice_snapshot(p_exam_id uuid, p_selected_parent_ids text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_context jsonb;
  v_plan jsonb;
  v_parts jsonb;
  v_sections jsonb;
  v_section jsonb;
  v_parents text[];
  v_optional text[] := ARRAY[]::text[];
  v_selected text[] := coalesce(p_selected_parent_ids, ARRAY[]::text[]);
  v_limit integer;
  v_group_count integer;
  v_min_marks integer;
  v_max_marks integer;
  v_part_count integer;
  v_marks integer;
  v_caps jsonb;
BEGIN
  -- A published optional paper and its saved plan must agree exactly. The
  -- exam row lock also serializes this check with the publication transaction.
  SELECT generation_context INTO STRICT v_context FROM public.exams WHERE id=p_exam_id FOR SHARE;
  v_plan := v_context #> '{profile_template,plan}';
  v_sections := v_plan->'choiceSections';
  IF v_sections IS NULL THEN RETURN NULL; END IF;
  v_parts := v_plan->'parts';
  IF (v_context->>'resolved_by') IS DISTINCT FROM 'server'
    OR coalesce(v_context->>'context_version','') NOT IN ('1','2')
    OR jsonb_typeof(v_sections) IS DISTINCT FROM 'array'
    OR jsonb_typeof(v_parts) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid saved exam choice plan';
  END IF;
  IF jsonb_array_length(v_sections) NOT BETWEEN 1 AND 8
    OR jsonb_array_length(v_parts) NOT BETWEEN 1 AND 50
    OR jsonb_typeof(v_plan->'totalMarks') IS DISTINCT FROM 'number'
    OR coalesce(v_plan->>'totalMarks','') !~ '^[1-9][0-9]{0,2}$'
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_parts) AS p
      WHERE jsonb_typeof(p->'parentId') IS DISTINCT FROM 'string' OR coalesce(p->>'parentId','') !~ '^[1-9][0-9]?$'
        OR jsonb_typeof(p->'questionNumber') IS DISTINCT FROM 'string' OR coalesce(length(p->>'questionNumber'),0) NOT BETWEEN 1 AND 24
        OR jsonb_typeof(p->'marks') IS DISTINCT FROM 'number' OR coalesce(p->>'marks','') !~ '^([1-9]|[12][0-9]|30)$')
    OR (SELECT count(DISTINCT p->>'questionNumber') FROM jsonb_array_elements(v_parts) AS p) <> jsonb_array_length(v_parts)
    OR (SELECT count(DISTINCT s->>'id') FROM jsonb_array_elements(v_sections) AS s) <> jsonb_array_length(v_sections) THEN
    RAISE EXCEPTION 'Invalid saved exam choice plan';
  END IF;

  SELECT count(*), coalesce(sum(q.marks),0) INTO v_part_count,v_marks
  FROM public.exam_questions AS q
  JOIN jsonb_array_elements(v_parts) AS p
    ON p->>'questionNumber'=q.question_number::text
    AND p->>'parentId'=q.root_question_number::text
    AND (p->>'marks')::integer=q.marks
  WHERE q.exam_id=p_exam_id;
  IF v_part_count<>jsonb_array_length(v_parts)
    OR (SELECT count(*) FROM public.exam_questions WHERE exam_id=p_exam_id)<>v_part_count
    OR (SELECT count(DISTINCT question_number) FROM public.exam_questions WHERE exam_id=p_exam_id)<>v_part_count THEN
    RAISE EXCEPTION 'Saved exam questions no longer match their choice plan';
  END IF;

  FOR v_section IN SELECT value FROM jsonb_array_elements(v_sections) LOOP
    IF jsonb_typeof(v_section->'id') IS DISTINCT FROM 'string'
      OR coalesce(length(btrim(v_section->>'id')),0) NOT BETWEEN 1 AND 180
      OR jsonb_typeof(v_section->'title') IS DISTINCT FROM 'string'
      OR coalesce(length(btrim(v_section->>'title')),0) NOT BETWEEN 1 AND 180
      OR jsonb_typeof(v_section->'parentIds') IS DISTINCT FROM 'array'
      OR jsonb_typeof(v_section->'answerCount') IS DISTINCT FROM 'number'
      OR coalesce(v_section->>'answerCount','') !~ '^[1-9][0-9]?$' THEN
      RAISE EXCEPTION 'Invalid saved exam choice section';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_section->'parentIds') AS parent
      WHERE jsonb_typeof(parent) IS DISTINCT FROM 'string' OR (parent #>> '{}') !~ '^[1-9][0-9]?$') THEN
      RAISE EXCEPTION 'Invalid saved exam choice section';
    END IF;
    v_limit := (v_section->>'answerCount')::integer;
    SELECT coalesce(array_agg(value),ARRAY[]::text[]) INTO v_parents
    FROM jsonb_array_elements_text(v_section->'parentIds');
    IF cardinality(v_parents) NOT BETWEEN 2 AND 50
      OR v_limit>=cardinality(v_parents)
      OR (SELECT count(DISTINCT value) FROM unnest(v_parents) AS value)<>cardinality(v_parents)
      OR v_optional && v_parents THEN
      RAISE EXCEPTION 'Invalid saved exam choice section';
    END IF;
    SELECT count(*),min(group_marks),max(group_marks) INTO v_group_count,v_min_marks,v_max_marks
    FROM (SELECT sum((p->>'marks')::integer) AS group_marks FROM jsonb_array_elements(v_parts) AS p
      WHERE p->>'parentId'=ANY(v_parents) GROUP BY p->>'parentId') AS groups;
    IF v_group_count<>cardinality(v_parents) OR v_min_marks IS DISTINCT FROM v_max_marks THEN
      RAISE EXCEPTION 'Exam choices must offer equal achievable marks';
    END IF;
    IF (SELECT count(*) FROM unnest(v_parents) AS parent WHERE parent=ANY(v_selected))>v_limit THEN
      RAISE EXCEPTION 'Too many questions chosen in this section' USING ERRCODE='22023';
    END IF;
    v_marks := v_marks - (cardinality(v_parents)-v_limit)*v_min_marks;
    v_optional := v_optional || v_parents;
  END LOOP;
  IF v_marks NOT BETWEEN 1 AND 300 OR v_marks<>(v_plan->>'totalMarks')::integer THEN
    RAISE EXCEPTION 'Achievable marks do not match the saved exam choice plan';
  END IF;
  IF cardinality(v_selected)>50
    OR (SELECT count(DISTINCT value) FROM unnest(v_selected) AS value)<>cardinality(v_selected)
    OR NOT (v_selected <@ v_optional) THEN
    RAISE EXCEPTION 'Choose distinct optional questions from this exam' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_object_agg(q.id::text,q.marks),'{}'::jsonb) INTO v_caps
  FROM public.exam_questions AS q
  WHERE q.exam_id=p_exam_id AND (NOT (q.root_question_number::text=ANY(v_optional))
    OR q.root_question_number::text=ANY(v_selected));
  RETURN jsonb_build_object('totalMarks',v_marks,'markCaps',v_caps);
END $$;

--> statement-breakpoint
CREATE FUNCTION public.save_exam_question_choices(
  p_exam_id uuid, p_user_id uuid, p_selected_parent_ids text[], p_expected_revision integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_submission public.exam_submissions;
  v_selected text[];
BEGIN
  IF NOT coalesce((public.exam_access_info(p_exam_id,p_user_id)->>'hasAccess')::boolean,false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
  END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<0 OR p_selected_parent_ids IS NULL
    OR cardinality(p_selected_parent_ids)>50 THEN
    RAISE EXCEPTION 'Invalid exam choice request' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO v_submission FROM public.exam_submissions
    WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF v_submission.exam_choice_marking IS NOT NULL OR (v_submission.status IS NOT NULL AND v_submission.status<>'in_progress') THEN
    RAISE EXCEPTION 'Exam question choices are locked' USING ERRCODE='55P03';
  END IF;
  IF public.exam_choice_snapshot(p_exam_id,p_selected_parent_ids) IS NULL THEN
    RAISE EXCEPTION 'This exam has no optional question choices' USING ERRCODE='22023';
  END IF;
  SELECT ARRAY(SELECT parent FROM unnest(p_selected_parent_ids) AS parent ORDER BY parent) INTO v_selected;
  IF v_selected=coalesce(v_submission.exam_choice_selection,ARRAY[]::text[]) THEN
    RETURN jsonb_build_object('selectedParentIds',v_selected,'revision',coalesce(v_submission.exam_choice_revision,0));
  END IF;
  IF coalesce(v_submission.exam_choice_revision,0)<>p_expected_revision THEN
    RETURN jsonb_build_object('conflict',true,'selectedParentIds',coalesce(v_submission.exam_choice_selection,ARRAY[]::text[]),
      'revision',coalesce(v_submission.exam_choice_revision,0));
  END IF;
  INSERT INTO public.exam_submissions(exam_id,student_id,status,submitted_at,exam_started_at,last_accessed_at,
    exam_choice_selection,exam_choice_revision)
    VALUES(p_exam_id,p_user_id,'in_progress',NULL,now(),now(),v_selected,1)
  ON CONFLICT(exam_id,student_id) DO UPDATE SET exam_choice_selection=EXCLUDED.exam_choice_selection,
    exam_choice_revision=exam_submissions.exam_choice_revision+1,last_accessed_at=EXCLUDED.last_accessed_at
  RETURNING * INTO v_submission;
  RETURN jsonb_build_object('selectedParentIds',v_submission.exam_choice_selection,'revision',v_submission.exam_choice_revision);
END $$;

--> statement-breakpoint
CREATE FUNCTION public.claim_exam_responses(
  p_exam_id uuid,p_user_id uuid,p_time_taken integer,p_expected_choice_revision integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_submission public.exam_submissions;
  v_snapshot jsonb;
  v_claim jsonb;
  d record;
BEGIN
  IF NOT coalesce((public.exam_access_info(p_exam_id,p_user_id)->>'hasAccess')::boolean,false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  SELECT * INTO v_submission FROM public.exam_submissions WHERE exam_id=p_exam_id AND student_id=p_user_id FOR UPDATE;
  IF v_submission.status='graded' THEN RETURN jsonb_build_object('state','graded'); END IF;
  IF v_submission.status='marking' AND v_submission.marking_started_at>now()-interval '5 minutes' THEN
    RETURN jsonb_build_object('state','busy');
  END IF;
  v_snapshot := coalesce(v_submission.exam_choice_marking,public.exam_choice_snapshot(p_exam_id,v_submission.exam_choice_selection));
  IF v_snapshot IS NOT NULL AND p_expected_choice_revision IS DISTINCT FROM coalesce(v_submission.exam_choice_revision,0) THEN
    RETURN jsonb_build_object('state','choice_conflict','selectedParentIds',coalesce(v_submission.exam_choice_selection,ARRAY[]::text[]),
      'choiceRevision',coalesce(v_submission.exam_choice_revision,0));
  END IF;
  IF v_submission.exam_choice_marking IS NULL
    AND (v_submission.status IS NULL OR v_submission.status IN ('in_progress','marking_failed')) THEN
    FOR d IN SELECT q.id AS question_id,draft.response FROM public.question_response_contracts c
      JOIN public.exam_questions q ON q.id=c.exam_question_id
      JOIN public.question_response_drafts draft ON draft.contract_id=c.id AND draft.user_id=p_user_id
      WHERE q.exam_id=p_exam_id AND (v_snapshot IS NULL OR (v_snapshot->'markCaps') ? q.id::text) LOOP
      INSERT INTO public.student_answers(exam_id,question_id,student_id,answer_text,score,is_correct,feedback,submitted_at)
        VALUES(p_exam_id,d.question_id,p_user_id,d.response::text,NULL,NULL,NULL,now())
      ON CONFLICT(question_id,student_id) DO UPDATE SET answer_text=EXCLUDED.answer_text,
        score=NULL,is_correct=NULL,feedback=NULL,submitted_at=now();
    END LOOP;
  END IF;
  v_claim := public.claim_exam_marking(p_exam_id,p_user_id,p_time_taken);
  IF v_snapshot IS NULL OR (v_claim->>'state') IS DISTINCT FROM 'claimed' THEN RETURN v_claim; END IF;
  UPDATE public.exam_submissions SET exam_choice_marking=v_snapshot
    WHERE exam_id=p_exam_id AND student_id=p_user_id;
  RETURN v_claim || jsonb_build_object('totalMarks',v_snapshot->'totalMarks',
    'selectedQuestionIds',ARRAY(SELECT jsonb_object_keys(v_snapshot->'markCaps') ORDER BY 1));
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.claim_exam_responses(p_exam_id uuid,p_user_id uuid,p_time_taken integer)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT public.claim_exam_responses(p_exam_id,p_user_id,p_time_taken,NULL::integer);
$$;

--> statement-breakpoint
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
    UPDATE public.student_answers SET score=(v_result->>'score')::numeric,feedback=v_result->>'feedback',
      is_correct=(v_result->>'is_correct')::boolean
      WHERE exam_id=p_exam_id AND student_id=p_user_id AND question_id=(v_result->>'question_id')::uuid;
  END LOOP;
  IF v_total>v_marks THEN RAISE EXCEPTION 'Marks exceed the achievable total'; END IF;
  UPDATE public.exam_submissions SET status='graded',total_score=v_total,total_marks=v_marks,
    time_remaining_seconds=NULL,is_late=p_is_late,marking_token=NULL,marking_error=NULL WHERE id=v_submission.id;
  RETURN jsonb_build_object('totalScore',v_total,'totalMarks',v_marks);
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finish_exam_responses(p_exam_id uuid,p_user_id uuid,p_token uuid,p_results jsonb,p_is_late boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE answer record; item jsonb; summary jsonb; v_caps jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_exam_id::text||':'||p_user_id::text,0));
  -- Keep native answer grades and private structured results in one transaction.
  SELECT exam_choice_marking->'markCaps' INTO v_caps FROM public.exam_submissions
    WHERE exam_id=p_exam_id AND student_id=p_user_id;
  summary := public.finish_exam_marking(p_exam_id,p_user_id,p_token,p_results,p_is_late);
  FOR answer IN SELECT c.id,c.definition,q.id AS question_id,q.marks,d.response,d.revision
    FROM public.question_response_contracts c JOIN public.exam_questions q ON q.id=c.exam_question_id
    LEFT JOIN public.question_response_drafts d ON d.contract_id=c.id AND d.user_id=p_user_id
    WHERE q.exam_id=p_exam_id AND (v_caps IS NULL OR v_caps ? q.id::text) LOOP
    SELECT r INTO item FROM jsonb_array_elements(p_results) AS r WHERE r->>'question_id'=answer.question_id::text;
    IF (item->'response_result'->>'version') IS DISTINCT FROM '1'
      OR (item->'response_result'->>'definitionRevision') IS DISTINCT FROM (answer.definition->>'revision')
      OR (item->'response_result'->'score') IS DISTINCT FROM (item->'score')
      OR (item->'response_result'->>'maxMarks')::numeric IS DISTINCT FROM answer.marks::numeric THEN
      RAISE EXCEPTION 'Incomplete structured exam result';
    END IF;
    INSERT INTO public.question_response_results(contract_id,user_id,status,draft_revision,response,result)
      VALUES(answer.id,p_user_id,'graded',coalesce(answer.revision,0),answer.response,item->'response_result')
    ON CONFLICT(contract_id,user_id) DO UPDATE SET status='graded',marking_token=NULL,
      draft_revision=EXCLUDED.draft_revision,response=EXCLUDED.response,result=EXCLUDED.result,updated_at=now();
  END LOOP;
  RETURN summary;
END $$;

--> statement-breakpoint
REVOKE ALL ON FUNCTION public.exam_choice_snapshot(uuid,text[]),
  public.save_exam_question_choices(uuid,uuid,text[],integer),public.claim_exam_responses(uuid,uuid,integer),
  public.claim_exam_responses(uuid,uuid,integer,integer),
  public.finish_exam_marking(uuid,uuid,uuid,jsonb,boolean),public.finish_exam_responses(uuid,uuid,uuid,jsonb,boolean)
  FROM PUBLIC,anon,authenticated;

--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.exam_choice_snapshot(uuid,text[]),
  public.save_exam_question_choices(uuid,uuid,text[],integer),public.claim_exam_responses(uuid,uuid,integer),
  public.claim_exam_responses(uuid,uuid,integer,integer),
  public.finish_exam_marking(uuid,uuid,uuid,jsonb,boolean),public.finish_exam_responses(uuid,uuid,uuid,jsonb,boolean)
  TO service_role;
