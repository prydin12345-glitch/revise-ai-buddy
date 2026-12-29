import { buildCacheKey, type CacheIdentityInput } from "./cache-utils.ts";
import { practicePlan } from "./practice-plan.ts";

// A pointer contains no copy of the student's questions, notes or attachments.
// An old-format cache entry or deleted source can never supply a new quiz.
export function practiceCacheKey(
  base: CacheIdentityInput,
  owner: string,
  set: any,
  region: string,
  revision?: string,
) {
  const plan = practicePlan(set);
  const { resolved_at: _date, ...context } = set.generation_context ?? {};
  return buildCacheKey({
    ...base,
    practice: {
      version: 3,
      owner,
      region,
      profile: set.profile_id ?? null,
      revision,
      context,
      topics: set.subtopics,
      difficultyMode: plan.mode,
      mcq: plan.mcq,
      written: plan.written,
      graphs: set.include_graphs,
      tables: set.include_tables,
      resources: set.resource_mode,
      pack: set.resource_pack_id,
      notes: set.notes,
      examples: set.example_questions_file_url,
      specification: set.specification_file_url,
    },
  });
}

/** Reuse only an untouched, owned quiz, once. Never shuffle letter keys,
 * reorder a progression or resurrect a deleted question from a cached copy. */
export async function takeUnusedQuiz(
  db: any,
  key: string,
  owner: string,
  target: string,
  profileId: string | null,
) {
  const { data: entry } = await db.from("question_generation_cache")
    .select("id,questions").eq("cache_key", key).gt("expires_at", new Date().toISOString()).maybeSingle();
  const source = entry?.questions?.source;
  if (!entry?.id || !source || source === target) return;
  const { data, error } = await db.from("practice_question_sets")
    .select(
      "id,user_id,profile_id,status,extraction_status,practice_questions(*),practice_question_answers(id),practice_set_progress(id)",
    )
    .eq("id", source).eq("user_id", owner).maybeSingle();
  if (
    error || data?.id !== source || data.user_id !== owner || (data.profile_id ?? null) !== profileId ||
    data.status === "archived" || data.extraction_status !== "completed" ||
    data.practice_question_answers?.length !== 0 || data.practice_set_progress?.length !== 0 ||
    !Array.isArray(data.practice_questions) || !data.practice_questions.length
  ) return;
  const claim = await db.from("question_generation_cache").delete().eq("id", entry.id).eq("cache_key", key)
    .select("id").maybeSingle();
  if (claim.error || claim.data?.id !== entry.id) return;
  return data.practice_questions.map(({ id: _id, created_at: _created, ...row }: any) => ({
    ...row,
    set_id: target,
    profile_id: profileId,
  }))
    .sort((a: any, b: any) => Number(a.question_number) - Number(b.question_number));
}
