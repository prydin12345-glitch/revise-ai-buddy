CREATE FUNCTION public.guard_optional_exam_publication()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.status IN ('published','archived')
    AND OLD.generation_context #> '{profile_template,plan,choiceSections}' IS NOT NULL THEN
    IF NEW.status IS NULL OR NEW.status NOT IN ('published','archived')
      OR (NEW.generation_context,NEW.insert_figures,NEW.paper_blueprint,NEW.extraction_status,NEW.total_questions_extracted)
        IS DISTINCT FROM (OLD.generation_context,OLD.insert_figures,OLD.paper_blueprint,OLD.extraction_status,OLD.total_questions_extracted) THEN
      RAISE EXCEPTION 'A published exam choice layout cannot change' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status IN ('published','archived') AND NEW.generation_context #> '{profile_template,plan,choiceSections}' IS NOT NULL THEN
    IF NEW.status='archived' OR current_user NOT IN ('postgres','supabase_admin','service_role')
      OR current_setting('examly.optional_exam_publication', true) IS DISTINCT FROM NEW.id::text THEN
      RAISE EXCEPTION 'Use the exam choice publication transaction' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;

--> statement-breakpoint
CREATE TRIGGER guard_optional_exam_publication BEFORE INSERT OR UPDATE ON public.exams
  FOR EACH ROW EXECUTE FUNCTION public.guard_optional_exam_publication();

--> statement-breakpoint
CREATE FUNCTION public.guard_optional_exam_question_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_exam public.exams;
  v_role text := coalesce(nullif(auth.role(),''),nullif(current_setting('role',true),'none'),session_user::text);
BEGIN
  -- The parent lock serializes direct question writes with publication. A
  -- deleted parent is already absent during its own cascading deletion.
  FOR v_exam IN SELECT * FROM public.exams
    WHERE id=ANY(ARRAY[CASE WHEN TG_OP<>'INSERT' THEN OLD.exam_id END,
      CASE WHEN TG_OP<>'DELETE' THEN NEW.exam_id END])
      AND generation_context #> '{profile_template,plan,choiceSections}' IS NOT NULL
    ORDER BY id FOR SHARE
  LOOP
    IF v_exam.status IN ('published','archived') OR v_role NOT IN ('postgres','supabase_admin','service_role')
      OR current_setting('examly.optional_exam_publication', true) IS DISTINCT FROM v_exam.id::text THEN
      RAISE EXCEPTION 'Questions are part of a protected exam choice layout' USING ERRCODE='42501';
    END IF;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

--> statement-breakpoint
CREATE TRIGGER guard_optional_exam_question_write BEFORE INSERT OR UPDATE OR DELETE ON public.exam_questions
  FOR EACH ROW EXECUTE FUNCTION public.guard_optional_exam_question_write();

--> statement-breakpoint
CREATE FUNCTION public.publish_exam_question_choices(
  p_exam_id uuid,p_user_id uuid,p_context jsonb,p_insert_figures jsonb,p_rows jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_exam public.exams; v_commit jsonb;
BEGIN
  -- Same lock order as commit_generated_responses, including direct callers.
  PERFORM pg_advisory_xact_lock(hashtextextended('generated-responses:exam:'||p_exam_id::text,0));
  SELECT * INTO v_exam FROM public.exams WHERE id=p_exam_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Generation owner mismatch' USING ERRCODE='42501'; END IF;
  IF v_exam.status='archived' THEN RAISE EXCEPTION 'Restore this archived exam before publishing'; END IF;
  IF v_exam.generation_context #> '{profile_template,plan,choiceSections}' IS NULL
    OR v_exam.generation_context IS DISTINCT FROM p_context OR v_exam.insert_figures IS DISTINCT FROM p_insert_figures
    OR v_exam.extraction_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'The saved exam choice layout or resources changed before publication';
  END IF;
  PERFORM set_config('examly.optional_exam_publication',p_exam_id::text,true);
  v_commit:=public.commit_generated_responses('exam',p_exam_id,p_user_id,p_context,p_rows);
  -- Both the entire printed pool and the attainable total are checked after
  -- insertion. An error rolls back the rows, keys and published status.
  IF public.exam_choice_snapshot(p_exam_id,ARRAY[]::text[]) IS NULL THEN
    RAISE EXCEPTION 'No saved exam choice plan found after publication';
  END IF;
  PERFORM set_config('examly.optional_exam_publication','',true);
  RETURN v_commit;
END $$;

--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_optional_exam_publication(),
  public.guard_optional_exam_question_write(),
  public.publish_exam_question_choices(uuid,uuid,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_exam_question_choices(uuid,uuid,jsonb,jsonb,jsonb) TO service_role;
