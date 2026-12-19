// Saved progress for a batched paper. Each accepted batch is written here as
// soon as it is merged, so a slow or interrupted provider call can never
// discard questions that were already produced. One run of the generator must
// fit inside the function's wall-clock limit; when its time slice is spent the
// run pauses and a fresh worker continues from these rows. The whole-request
// call and time ceilings are carried across runs, never reset.

export const CHECKPOINT_TABLE = 'exam_generation_checkpoints';
export const MAX_GENERATION_CONTINUATIONS = 3;

export interface GenerationProgress { calls: number; ms: number; }

export interface GenerationCheckpoint { rows: any[]; stimulus: any[]; }

export class GenerationPausedError extends Error {
  constructor(reason: string, public readonly progress: GenerationProgress) {
    super(reason);
    this.name = 'GenerationPausedError';
  }
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');

/** Identifies the saved layout, so rows are never reused for a different plan. */
export async function checkpointPlanKey(plan: { parts: any[] }): Promise<string> {
  const layout = plan.parts.map(p => [p.questionNumber, p.parentId, p.marks, p.topic, p.responseType, p.resource,
    // Preserve existing keys on attempts frozen before assessment rules.
    ...(p.assessmentRule ? [p.partId, p.passageCount, p.assessmentRule.taskFamily,
      p.assessmentRule.minimumYears, p.assessmentRule.excludeSingleEvent] : []),
    ...(p.assessmentRule?.period ? [p.assessmentRule.period.start, p.assessmentRule.period.end,
      p.assessmentRule.period.group, p.assessmentRule.period.boundary] : [])]);
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(layout))));
}

const first = (data: any) => (Array.isArray(data) ? data[0] : data) ?? null;

export async function loadCheckpoint(supabase: any, examId: string, userId: string, planKey: string): Promise<GenerationCheckpoint | null> {
  const { data, error } = await supabase.from(CHECKPOINT_TABLE)
    .select('plan_key, rows, stimulus').eq('exam_id', examId).eq('user_id', userId).maybeSingle();
  const row = first(data);
  if (error || !row || row.plan_key !== planKey || !Array.isArray(row.rows)) return null;
  return { rows: row.rows, stimulus: Array.isArray(row.stimulus) ? row.stimulus : [] };
}

/** Best effort: a failed save costs resumability, never the paper being written. */
export async function saveCheckpoint(supabase: any, examId: string, userId: string, planKey: string, checkpoint: GenerationCheckpoint): Promise<void> {
  const { error } = await supabase.from(CHECKPOINT_TABLE).upsert({
    exam_id: examId, user_id: userId, plan_key: planKey,
    rows: checkpoint.rows, stimulus: checkpoint.stimulus, updated_at: new Date().toISOString(),
  }, { onConflict: 'exam_id' });
  if (error) console.warn(`[checkpoint] progress could not be saved: ${error.message}`);
}

export async function clearCheckpoint(supabase: any, examId: string): Promise<void> {
  const { error } = await supabase.from(CHECKPOINT_TABLE).delete().eq('exam_id', examId);
  if (error) console.warn(`[checkpoint] progress could not be cleared: ${error.message}`);
}

/** A generation the user starts gets the full number of continuations. */
export async function resetContinuations(supabase: any, examId: string): Promise<void> {
  await supabase.from(CHECKPOINT_TABLE).update({ continuations: 0 }).eq('exam_id', examId);
}

/** Atomically takes one of the bounded continuations for this exam. */
export async function claimContinuation(supabase: any, examId: string, userId: string): Promise<boolean> {
  const { data } = await supabase.from(CHECKPOINT_TABLE).select('continuations').eq('exam_id', examId).eq('user_id', userId).maybeSingle();
  const row = first(data);
  if (!row) {
    // Paused before any batch was saved: record the continuation anyway so
    // repeated stalls stay bounded.
    const { error } = await supabase.from(CHECKPOINT_TABLE)
      .insert({ exam_id: examId, user_id: userId, plan_key: '', rows: [], stimulus: [], continuations: 1 });
    return !error;
  }
  const used = Number(row.continuations ?? 0);
  if (used >= MAX_GENERATION_CONTINUATIONS) return false;
  const { data: claimed, error } = await supabase.from(CHECKPOINT_TABLE).update({ continuations: used + 1 })
    .eq('exam_id', examId).eq('user_id', userId).eq('continuations', used).select('exam_id');
  return !error && Array.isArray(claimed) && claimed.length === 1;
}

/** Proves a continuation request came from this function, bound to its exam, owner and carried budget. */
export async function continuationToken(secret: string, examId: string, userId: string, progress: GenerationProgress): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const message = `generation-continuation:${examId}:${userId}:${progress.calls}:${progress.ms}`;
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

export function readProgress(value: unknown): GenerationProgress | null {
  const calls = Number((value as any)?.calls), ms = Number((value as any)?.ms);
  return Number.isInteger(calls) && calls >= 0 && Number.isInteger(ms) && ms >= 0 ? { calls, ms } : null;
}
