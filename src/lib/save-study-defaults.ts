import { supabase } from "@/integrations/supabase/client";
import { residenceValue, studyPreferenceValues, validStudyDefaults, type StudyDefaults } from "./study-defaults";

// Defaults are account preferences. Saved subjects, profiles and attempts keep
// their own identities when the student changes education system.
export async function saveStudyDefaults(draft: StudyDefaults, saveResidence: boolean, clear: {id:string;exam_board:string}[] = []) {
  if (!validStudyDefaults(draft, false)) throw new Error("Check your study details.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in again.");
  if (saveResidence) {
    const { error } = await supabase.from("user_profiles")
      .upsert({ id: user.id, country: residenceValue(draft) }, { onConflict: "id" });
    if (error) throw error;
  }
  const {error} = clear.length ? await supabase.rpc("save_curriculum_change", {
    p_values:studyPreferenceValues(draft), p_clear:clear,
  }) : await supabase.from("user_preferences").upsert(
    { user_id: user.id, ...studyPreferenceValues(draft) },
    { onConflict: "user_id" },
  );
  if (error) throw error;
  return user.id;
}
