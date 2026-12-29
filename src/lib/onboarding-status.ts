import { supabase } from "@/integrations/supabase/client";

export async function setupComplete(userId: string) {
  // A teacher may also have a historical student row. Tutors complete a
  // separate step, and legacy rows can predate the goals flag.
  const {data,error} = await supabase.from("user_onboarding_status")
    .select("subjects_completed, goals_completed, tutor_profile_completed, completed_at, last_step")
    .eq("user_id", userId);
  if (error) throw error;
  return !!data?.some(row => row.subjects_completed &&
    (row.goals_completed || row.tutor_profile_completed || row.completed_at || !row.last_step));
}
