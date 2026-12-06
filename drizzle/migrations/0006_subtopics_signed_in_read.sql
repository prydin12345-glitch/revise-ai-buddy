DROP POLICY IF EXISTS "Anyone can view subtopics" ON public.subject_subtopics;
CREATE POLICY "Signed-in users can view subtopics" ON public.subject_subtopics FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE SELECT ON public.subject_subtopics FROM anon;