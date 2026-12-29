import { useState, useCallback, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";

interface ValidationResult {
  isDuplicate: boolean;
  loading: boolean;
  suggestions: string[];
}

const empty: ValidationResult = { isDuplicate: false, loading: false, suggestions: [] };

export const useExamNameValidator = (table: 'exams' | 'practice_question_sets') => {
  const [result, setResult] = useState<ValidationResult>(empty);
  const timer = useRef<number>();
  const revision = useRef(0);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    revision.current++;
  }, []);
  useEffect(() => cancel, [cancel, table]);
  const reset = useCallback(() => {
    cancel();
    setResult(empty);
  }, [cancel]);

  const checkName = useCallback((input: string) => {
    const name = input.trim();
    if (!name) return reset();
    cancel();
    const current = revision.current;
    setResult({ ...empty, loading: true });
    timer.current = window.setTimeout(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (current !== revision.current) return;
        if (!user) return setResult(empty);

        // The library contains completed quizzes (including the archive).
        // A failed generation receipt or abandoned setup cannot own a name.
        // Escape LIKE patterns, then compare literally as PostgREST also
        // recognises * as a wildcard.
        const pattern = name.replace(/[\\%_]/g, "\\$&");
        const literal = (value: string) => value.trim().toLowerCase() === name.toLowerCase();
        const isDuplicate = table === "practice_question_sets"
          ? !!(await supabase.from(table).select("set_name").eq("user_id", user.id)
              .eq("extraction_status", "completed").ilike("set_name", pattern))
              .data?.some(row => literal(row.set_name))
          : !!(await supabase.from(table).select("title").eq("user_id", user.id)
              .ilike("title", pattern)).data?.some(row => literal(row.title));
        if (current !== revision.current) return;
        setResult({ isDuplicate, loading: false, suggestions: isDuplicate
          ? [`${name} (2)`, `${name} - ${format(new Date(), 'dd MMM yyyy')}`]
          : [] });
      } catch {
        if (current === revision.current) setResult(empty);
      }
    }, 400);
  }, [table, cancel, reset]);

  return { ...result, checkName, reset };
};
