import { supabase } from '@/integrations/supabase/client';

export const STANDARD_EXAM_MINUTES = 60;

/**
 * The timer a new exam starts with, before anyone changes it.
 * - No exam profile: on, at the standard length.
 * - A profile with a time limit: on, at that limit.
 * - A profile without one: off. It can still be switched on for this exam.
 */
export function startingTimer(profile: { time_limit_minutes?: number | null } | null) {
  if (!profile) return { enabled: true, duration: STANDARD_EXAM_MINUTES };
  const minutes = profile.time_limit_minutes;
  return minutes && minutes > 0
    ? { enabled: true, duration: minutes }
    : { enabled: false, duration: STANDARD_EXAM_MINUTES };
}

/** The timer already saved for an exam, or null when it has none yet. */
export async function loadSavedTimer(examId: string) {
  const { data, error } = await supabase
    .from('exam_timer')
    .select('enabled, duration_minutes')
    .eq('exam_id', examId)
    .maybeSingle();
  if (error) throw error;
  return data ? { enabled: !!data.enabled, duration: data.duration_minutes ?? STANDARD_EXAM_MINUTES } : null;
}
