// Only the Auth service may grant these individual QA capabilities. Never read
// user_metadata, a request parameter, a role or local storage for authorization.
export const capabilities = ["curriculum", "documents", "reference", "resources", "classes", "chat"] as const;
export type Capability = typeof capabilities[number];
export function launchAccess(user?: { app_metadata?: Record<string, unknown> } | null) {
  const grants = user?.app_metadata?.examly_qa;
  return Object.fromEntries(
    capabilities.map((key) => [key, Array.isArray(grants) && grants.includes(key)]),
  ) as Record<Capability, boolean>;
}
export const practiceSubjects = [
  "Mathematics",
  "Maths",
  "Biology",
  "Chemistry",
  "Physics",
  "Combined Science",
  "English Language",
  "English Literature",
  "English",
  "History",
  "Geography",
  "French",
  "Spanish",
  "German",
  "Computer Science",
  "Business",
  "Economics",
  "Psychology",
  "Religious Studies",
];
export const ukSubject = (s: string) =>
  practiceSubjects.some((name) => name.toLowerCase() === s?.trim().toLowerCase());
export const ukLevels = ["GCSE", "A-level"];
export const ukLevel = (s: string) => /^(?:level2_gcse|level3_a_level|gcse|a[ _-]?level)$/i.test(s);

export function unavailable(headers: HeadersInit) {
  return Response.json({ error: "This action is unavailable for independent revision." }, { status: 403, headers });
}
export const serviceCapability: Record<string, Capability> = {
  "generate-rationale": "chat",
  "ai-tutor-chat": "chat",
  "polish-question": "reference",
  "regenerate-question": "reference",
  "analyze-exam": "reference",
  "derive-exam-topics": "reference",
  "extract-resource-pack": "resources",
  "generate-resource-pack": "resources",
  "classify-subject": "curriculum",
  "suggest-subject-topics": "curriculum",
};
export function standalone(row: Record<string, unknown>) {
  return !row.example_questions_file_url && !row.specification_file_url && !row.resource_pack_id &&
    !row.file_url && (!row.resource_mode || row.resource_mode === "none");
}
