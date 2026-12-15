CREATE TABLE public.exam_generation_checkpoints (
  exam_id uuid PRIMARY KEY REFERENCES public.exams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  plan_key text NOT NULL,
  rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  stimulus jsonb NOT NULL DEFAULT '[]'::jsonb,
  continuations integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.exam_generation_checkpoints TO service_role;

ALTER TABLE public.exam_generation_checkpoints ENABLE ROW LEVEL SECURITY;