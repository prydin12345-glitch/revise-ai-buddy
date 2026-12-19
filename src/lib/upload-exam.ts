import { supabase } from "@/integrations/supabase/client";

/** Supabase puts profile review guidance in the HTTP response body. */
export async function uploadExam(body: FormData) {
  const { data, error } = await supabase.functions.invoke<{ draftId: string; hasQuestionChoices: boolean }>(
    "upload-exam", { body },
  );
  if (error) {
    const response = error.context;
    if (response instanceof Response && response.status === 422 && !response.bodyUsed) {
      const details = await response.clone().json().catch(() => null);
      if (typeof details?.error === "string" && details.error.trim())
        throw new Error(details.error.slice(0, 500));
    }
    throw error;
  }
  return data;
}
