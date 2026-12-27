-- Simulation only. Independent of provider spend and reserve_ai_request.
-- The single row is the source of both displayed prices and new reservations.
BEGIN;

CREATE TABLE public.examly_credit_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  allowance integer NOT NULL DEFAULT 250 CHECK (allowance >= 0),
  exam_generation integer NOT NULL DEFAULT 10 CHECK (exam_generation >= 0),
  exam_marking integer NOT NULL DEFAULT 5 CHECK (exam_marking >= 0),
  practice_generation integer NOT NULL DEFAULT 3 CHECK (practice_generation >= 0),
  practice_marking integer NOT NULL DEFAULT 1 CHECK (practice_marking >= 0),
  profile_creation integer NOT NULL DEFAULT 5 CHECK (profile_creation >= 0),
  tutoring integer NOT NULL DEFAULT 1 CHECK (tutoring >= 0)
);
INSERT INTO public.examly_credit_settings DEFAULT VALUES;

-- One billable action, regardless of worker handovers, retries or concurrent requests.
-- The amount and UTC billing month belong to the reservation. No monthly cron or
-- balance field is needed, and a replay after rollover cannot charge a second time.
CREATE TABLE public.examly_credit_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  action_key text NOT NULL CHECK (length(btrim(action_key)) BETWEEN 1 AND 512),
  created_at timestamptz NOT NULL DEFAULT now(),
  amount integer NOT NULL CHECK (amount >= 0),
  charged_at timestamptz,
  UNIQUE (user_id, action, action_key)
);

-- Different workers may be attempting the same operation. A failed worker releases
-- only its own hold. A worker killed without cleanup expires automatically.
CREATE TABLE public.examly_credit_attempts (
  action_id bigint NOT NULL REFERENCES public.examly_credit_actions(id) ON DELETE CASCADE,
  attempt_key text NOT NULL CHECK (length(btrim(attempt_key)) BETWEEN 1 AND 512),
  expires_at timestamptz NOT NULL,
  refunded_at timestamptz,
  PRIMARY KEY (action_id, attempt_key)
);

ALTER TABLE public.examly_credit_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examly_credit_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examly_credit_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.examly_credit_settings, public.examly_credit_actions,
  public.examly_credit_attempts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON public.examly_credit_settings TO service_role;

CREATE FUNCTION public.examly_credit_action(
  p_user uuid, p_action text, p_key text, p_attempt text, p_status text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  price integer;
  entry public.examly_credit_actions;
BEGIN
  SELECT ((to_jsonb(s) - 'id' - 'allowance') ->> p_action)::integer INTO price
    FROM public.examly_credit_settings s WHERE s.id;
  IF price IS NULL OR p_status IS NULL OR p_status NOT IN ('reserved','charged','refunded')
     OR p_user IS NULL OR p_key IS NULL OR length(btrim(p_key)) NOT BETWEEN 1 AND 512
     OR p_attempt IS NULL OR length(btrim(p_attempt)) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'Invalid credit action';
  END IF;

  -- Accept a success even when the original reserve RPC was interrupted.
  IF p_status <> 'refunded' THEN
    INSERT INTO public.examly_credit_actions(user_id, action, action_key, amount)
    VALUES (p_user, p_action, p_key, price)
    ON CONFLICT (user_id, action, action_key) DO NOTHING;
  END IF;
  SELECT * INTO entry FROM public.examly_credit_actions
    WHERE user_id = p_user AND action = p_action AND action_key = p_key FOR UPDATE;
  IF NOT FOUND OR entry.charged_at IS NOT NULL THEN RETURN; END IF;

  IF p_status = 'charged' THEN
    UPDATE public.examly_credit_actions SET charged_at = now() WHERE id = entry.id;
  ELSIF p_status = 'refunded' THEN
    UPDATE public.examly_credit_attempts SET refunded_at = now()
      WHERE action_id = entry.id AND attempt_key = p_attempt AND refunded_at IS NULL;
  ELSE
    -- A fresh attempt after a complete refund gets the current quote. An active
    -- holder keeps its existing price even when the configuration changes.
    IF NOT EXISTS (SELECT 1 FROM public.examly_credit_attempts
      WHERE action_id = entry.id AND (attempt_key = p_attempt OR
        (refunded_at IS NULL AND expires_at > now()))) THEN
      UPDATE public.examly_credit_actions SET amount = price, created_at = now() WHERE id = entry.id;
    END IF;
    INSERT INTO public.examly_credit_attempts AS a(action_id, attempt_key, expires_at)
    VALUES (entry.id, p_attempt, now() + interval '1 hour')
    ON CONFLICT (action_id, attempt_key) DO UPDATE
      SET expires_at = greatest(a.expires_at, excluded.expires_at)
      WHERE a.refunded_at IS NULL;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.examly_credit_action(uuid,text,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.examly_credit_action(uuid,text,text,text,text) TO service_role;

CREATE FUNCTION public.examly_credit_summary()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH actions AS (
    SELECT a.id, a.created_at, a.action, a.amount,
      CASE WHEN a.charged_at IS NOT NULL THEN 'charged'
           WHEN EXISTS (SELECT 1 FROM public.examly_credit_attempts t
             WHERE t.action_id = a.id AND t.refunded_at IS NULL AND t.expires_at > now())
             THEN 'reserved' ELSE 'refunded' END AS status
    FROM public.examly_credit_actions a WHERE a.user_id = auth.uid()
  ), recent AS (
    SELECT * FROM actions ORDER BY created_at DESC, id DESC LIMIT 100
  )
  SELECT jsonb_build_object(
    'allowance', s.allowance,
    'prices', to_jsonb(s) - 'id' - 'allowance',
    'balance', s.allowance - coalesce((
      SELECT sum(amount) FROM actions WHERE status <> 'refunded'
        AND created_at >= (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
    ), 0),
    'history', coalesce((
      SELECT jsonb_agg(to_jsonb(r) - 'id' ORDER BY created_at DESC, id DESC) FROM recent r
    ), '[]'::jsonb)
  ) FROM public.examly_credit_settings s WHERE s.id AND auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.examly_credit_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.examly_credit_summary() TO authenticated;

COMMIT;
