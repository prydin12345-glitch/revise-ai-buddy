import { profileNeedsSetup, unfinishedProfileMessage } from './profile-readiness.ts';
import {EDEXCEL_ALEVEL_BIOLOGY_B_ID} from './assessment-tier.ts';
import {edexcelBiologyBContentIssue} from './edexcel-alevel-biology-b-scope.ts';
import {selectVisualAssessment,applyVisualAssessment,seededVisualRows} from './biology-visual-assessment.ts';
import {buildPaperPlan} from './biology-paper-contract.ts';
import type {SavedVisualAssessment} from './biology-visual-types.ts';
import { TopicReviewError } from './profile-topic-balance.ts';
import { snapshotTemplate } from './profile-template-context.ts';
import { PHYSICS_GENERATION_VERSION } from './physics-generation-policy.ts';
import {buildPhysicsPaperPlan, type PhysicsPaperPlan} from './physics-paper-plan.ts';
import { evaluateApproval } from './preset-approval.ts';
// Backend counterpart of src/lib/profile-context.ts.
//
// The client may claim a profile, a board, a level and a tier. The backend
// never trusts those: it re-reads the profile the caller OWNS and rebuilds the
// context from it, then validates the tier against the course catalogue.

import {
  type AssessmentTier,
  isValidAssessmentTierFor,
  normaliseAssessmentTier,
  supportsAssessmentTier,
  resolveCourseAssessmentTier,
} from "./assessment-tier.ts";
import { profileCourseId, resolvePaperSelection, type ResolvedPaperSelection } from './course-selection.ts';

export const GENERATION_CONTEXT_VERSION = 2;

export interface ResolvedGenerationContext extends ResolvedPaperSelection {
  physicsPaperPlan?: PhysicsPaperPlan | null;
  profileTemplate?: ReturnType<typeof snapshotTemplate>;
  profileApproval?: ReturnType<typeof evaluateApproval>;
  visualAssets?: SavedVisualAssessment;
  outputLanguage?: string;
  contextVersion: number;
  subjectName: string;
  profileId: string | null;
  profileName: string | null;
  examBoard: string | null;
  educationalTier: string | null;
  assessmentTier: AssessmentTier | null;
  assessmentTierSupported: boolean;
  courseId: string | null;
}

export class ProfileContextError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ProfileContextError";
    this.status = status;
  }
}

const clean = (v?: string | null) => {
  const t = (v ?? "").trim();
  return t.length ? t : null;
};

export interface ResolveArgs {
  practice?: boolean;
  ukPractice?: boolean;
  userId: string;
  subjectName: string;
  /** Optional: a profile the caller claims. Must belong to the caller. */
  profileId?: string | null;
  /** Client-supplied fallbacks, used only when the profile has no value. */
  examBoard?: string | null;
  educationalTier?: string | null;
  assessmentTier?: string | null;
}

/**
 * Loads the owned profile (if any), merges the context and validates the tier.
 * Throws ProfileContextError for a foreign/unknown profile or an illegal tier.
 */
export const resolveProfileContext = async (
  // deno-lint-ignore no-explicit-any
  supabase: any,
  args: ResolveArgs,
): Promise<ResolvedGenerationContext> => {
  // deno-lint-ignore no-explicit-any
  let profile: any = null;

  if (args.profileId && args.profileId !== "all_topics") {
    const { data, error } = await supabase
      .from("subject_exam_profiles")
      .select("*")
      .eq("id", args.profileId)
      .eq("user_id", args.userId)
      .maybeSingle();
    if (error) throw new ProfileContextError("Could not load exam profile", 500);
    if (!data) throw new ProfileContextError("Exam profile not found", 404);
    if (profileNeedsSetup(data)) throw new ProfileContextError(unfinishedProfileMessage, 422);
    profile = data;
  }

  const subjectName = clean(profile?.subject_name) ?? args.subjectName;


  // Only a row loaded through the ownership filter can supply trusted provenance.
  let savedTemplate: ReturnType<typeof snapshotTemplate>;
  try {
    savedTemplate = profile ? snapshotTemplate(profile, { practice: args.practice }) : null;
  } catch (error) {
    if (error instanceof TopicReviewError) throw new ProfileContextError(error.message, 422);
    throw error;
  }
  const profileApproval = profile ? evaluateApproval(profile, profile.profile_template?.presetId) : undefined;
  if (savedTemplate?.plan) {
    const identity = savedTemplate.context.template.identity;
    const physicsPaperPlan = /\bphysics\b/i.test(identity.subject)
      ? buildPhysicsPaperPlan(savedTemplate.plan, {subject:identity.subject, evidence:profile.profile_template?.evidence}) : null;
    return {
      contextVersion: GENERATION_CONTEXT_VERSION,
      subjectName: identity.subject,
      profileId: profile.id,
      profileName: clean(profile.profile_name),
      examBoard: identity.organisation,
      educationalTier: identity.qualification,
      assessmentTier: identity.tier,
      assessmentTierSupported: identity.tier === 'foundation' || identity.tier === 'higher',
      courseId: savedTemplate.plan.courseId,
      paperId: identity.component,
      componentCode: savedTemplate.plan.componentCode ?? null,
      specificationVersion: identity.specificationVersion,
      paperContract: null,
      profileTemplate: savedTemplate,
      profileApproval,
      ...(physicsPaperPlan ? {physicsPaperPlan} : {}),
    };
  }

  // A reviewed template above is authoritative. For other new attempts,
  // read the learner's own defaults once and freeze the exam language.
  // Registered paper contracts already specify their own course and
  // language conventions. Do not overlay a later account preference.
  const [subject, preferences] = args.ukPractice || profile?.paper_blueprint?.paperContract
    ? [{data:null,error:null}, {data:null,error:null}]
    : await Promise.all([
    supabase.from("user_subjects").select("exam_board,educational_tier")
      .eq("user_id",args.userId).eq("subject_name",subjectName).maybeSingle(),
    supabase.from("user_preferences").select("language,preferred_exam_board,preferred_educational_level")
      .eq("user_id",args.userId).maybeSingle(),
  ]);
  if (subject.error || preferences.error) throw new ProfileContextError("Could not load study settings.",500);
  const examBoard = clean(profile?.exam_board) ?? clean(subject.data?.exam_board)
    ?? clean(args.examBoard) ?? clean(preferences.data?.preferred_exam_board);
  const educationalTier = clean(profile?.educational_tier) ?? clean(args.educationalTier)
    ?? clean(subject.data?.educational_tier) ?? clean(preferences.data?.preferred_educational_level);
  const language = clean(preferences.data?.language);
  let outputLanguage: string | undefined;
  if (language && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(language)) {
    try { outputLanguage = Intl.getCanonicalLocales(language)[0]; }
    catch { throw new ProfileContextError("Check your exam language in Settings."); }
  }
  const lookup = { subject: subjectName, examBoard, educationalTier, courseId: profileCourseId(profile?.paper_blueprint) };
  const supported = supportsAssessmentTier(lookup);

  // `assessment_tier` may be absent until its migration has been applied.
  const rawTier = profile
    ? (profile.assessment_tier as string | null | undefined) ?? null
    : args.assessmentTier ?? null;

  if (!isValidAssessmentTierFor(rawTier, lookup)) {
    throw new ProfileContextError(
      `Assessment tier "${rawTier}" is not valid for this course`,
      400,
    );
  }

  const tier = resolveCourseAssessmentTier(rawTier, lookup);
  let selection: ResolvedPaperSelection;
  try { selection = resolvePaperSelection(lookup, tier, profile?.paper_blueprint); }
  catch (error) { throw new ProfileContextError(error instanceof Error ? error.message : 'Invalid course selection'); }
  if(selection.courseId===EDEXCEL_ALEVEL_BIOLOGY_B_ID){
    const issue=edexcelBiologyBContentIssue(profile?.topics??[]);
    if(issue)throw new ProfileContextError(issue);
  }
  let visualAssets:SavedVisualAssessment|undefined;
  if(selection.visualPolicy){
    visualAssets=selectVisualAssessment(selection.paperContract!.mode as 'full_mock'|'short_practice');
    const plan=applyVisualAssessment(buildPaperPlan(selection.paperContract!.mode,tier,selection.courseId!,selection.paperId,selection.paperContract!.contractVersion),visualAssets)!;
    await seededVisualRows(plan); // Verify shipped bytes before spending any model call.
  }
  return {
    ...(outputLanguage ? {outputLanguage} : {}),
    ...(savedTemplate ? {profileTemplate: savedTemplate} : {}),
    ...(profileApproval ? {profileApproval} : {}),
    ...(visualAssets?{visualAssets}:{}),
    contextVersion: GENERATION_CONTEXT_VERSION,
    subjectName,
    profileId: profile?.id ?? null,
    profileName: clean(profile?.profile_name),
    examBoard,
    educationalTier,
    assessmentTier: tier,
    assessmentTierSupported: supported,
    ...selection,
  };
};

/** Marks a snapshot the backend itself produced after an ownership check. */
export const SERVER_RESOLVED_MARKER = "server";

export const toStoredGenerationContext = (
  ctx: ResolvedGenerationContext,
): Record<string, unknown> => ({
  context_version: ctx.contextVersion,
  subject_name: ctx.subjectName,
  ...(ctx.outputLanguage ? {output_language:ctx.outputLanguage} : {}),
  ...(ctx.physicsPaperPlan ? {physics_paper_plan:{
    ...ctx.physicsPaperPlan,
    // Shared attempts retain the checked allocation, not private upload ids.
    // Full evidence and its references remain in the owner-scoped profile.
    topics:ctx.physicsPaperPlan.topics.map(topic => ({...topic,sourceReferences:[]})),
    practical:{...ctx.physicsPaperPlan.practical,sourceReferences:[]},
  }} : {}),
  ...(/\bphysics\b/i.test(ctx.subjectName)
    ? {physics_generation_version: PHYSICS_GENERATION_VERSION} : {}),
  profile_id: ctx.profileId,
  profile_name: ctx.profileName,
  exam_board: ctx.examBoard,
  educational_tier: ctx.educationalTier,
  assessment_tier: ctx.assessmentTier,
  course_id: ctx.courseId,
  paper_id: ctx.paperId,
  component_code: ctx.componentCode,
  paper_contract: ctx.paperContract,
  ...(ctx.profileTemplate ? {profile_template:ctx.profileTemplate} : {}),
  ...(ctx.profileApproval ? {profile_approval:{status:ctx.profileApproval.status,presetId:ctx.profileApproval.entry?.id??null}} : {}),
  ...(ctx.responseFormats ? {response_formats:ctx.responseFormats} : {}),
  ...(ctx.visualAssets?{visual_assets:ctx.visualAssets}:{}),
  ...(ctx.specificationVersion ? {specification_version:ctx.specificationVersion} : {}),
  ...(ctx.curriculum ? {curriculum:ctx.curriculum} : {}),
  resolved_by: SERVER_RESOLVED_MARKER,
  resolved_at: new Date().toISOString(),
});

/**
 * A stored snapshot may only be REUSED when the backend wrote it. The JSON
 * marker ALONE does not establish trust: the database also forbids any
 * authenticated client from writing, changing or clearing generation_context
 * (see the guard trigger), and the snapshot must still describe the same
 * profile as the row that carries it.
 */
export const isServerResolvedContext = (value: unknown): boolean =>
  !!value &&
  typeof value === "object" &&
  (value as Record<string, unknown>).resolved_by === SERVER_RESOLVED_MARKER &&
  [1, GENERATION_CONTEXT_VERSION].includes((value as Record<string, unknown>).context_version as number);

/** Does a trusted-looking snapshot actually belong to this row? */
const matchesRow = (
  ctx: Record<string, unknown>,
  // deno-lint-ignore no-explicit-any
  row: any,
): boolean => {
  const rowProfile = row?.profile_id ?? null;
  const ctxProfile = (ctx.profile_id as string | null) ?? null;
  const normalised = rowProfile === "all_topics" ? null : rowProfile;
  return ctxProfile === normalised;
};

/** Reads the tier out of a stored snapshot, ignoring anything client-supplied. */
export const storedAssessmentTier = (value: unknown): AssessmentTier | null => {
  if (!isServerResolvedContext(value)) return null;
  return normaliseAssessmentTier(
    (value as Record<string, unknown>).assessment_tier as string | null,
  );
};


/** Prompt fragment so the model actually honours the tier. */
export const assessmentTierPrompt = (
  ctx: Pick<ResolvedGenerationContext, "assessmentTier" | "courseId">,
): string => {
  if (ctx.assessmentTier === "not_tiered") return "ASSESSMENT: untiered qualification. Foundation/Higher grade caps do not apply. Follow the saved course and paper.";
  if (ctx.assessmentTier === "foundation") {
    return "ASSESSMENT TIER: Foundation. Stay within Foundation-tier content and demand; do not use Higher-tier-only material. Grade range 1-5.";
  }
  if (ctx.assessmentTier === "higher") {
    return "ASSESSMENT TIER: Higher. Use Higher-tier content and demand, including Higher-only material. Grade range 4-9.";
  }
  return "";
};

/**
 * Establishes the authoritative course snapshot for a practice set.
 *
 * - A snapshot already written BY THE SERVER (marker + matching profile) is
 *   reused unchanged, so retries and later profile edits never change an
 *   existing attempt.
 * - Anything else is discarded and re-resolved from the profile the caller
 *   actually owns, then persisted. Persistence is MANDATORY: if the write
 *   fails, or matches no owned row, generation stops before any AI call.
 * - `setData.exam_board` / `setData.educational_tier` are aligned to the
 *   resolved values so prompts, stored fields and cache identity all agree.
 */
export const establishGenerationContext = async (
  // deno-lint-ignore no-explicit-any
  supabase: any,
  setId: string,
  userId: string,
  // deno-lint-ignore no-explicit-any
  setData: any,
): Promise<Record<string, unknown>> => {
  const existing = setData?.generation_context ?? null;

  if (
    isServerResolvedContext(existing) &&
    matchesRow(existing as Record<string, unknown>, setData)
  ) {
    applyContextToSet(setData, existing);
    return existing as Record<string, unknown>;
  }

  if (existing) {
    console.warn(
      `[context] discarding untrusted generation_context on set ${setId} (resolved_by=${
        (existing as Record<string, unknown>).resolved_by ?? "none"
      })`,
    );
  }

  const resolved = await resolveProfileContext(supabase, {
    practice: true,
    ukPractice: setData.__ukPractice === true,
    userId,
    subjectName: setData?.subject_id ?? "",
    profileId: setData?.profile_id ?? null,
    examBoard: setData?.exam_board ?? null,
    educationalTier: setData?.educational_tier ?? null,
  });
  // A new quiz has its own validated four-choice contract. A same-numbered
  // full-paper question may be true/false, and must not change this quiz key.
  const stored = { ...toStoredGenerationContext(resolved), practice_mcq_version: 1, ...(setData.__ukPractice ? {uk_topic_practice:true} : {}) };

  // Mandatory persistence. Without a stored snapshot there is nothing to reuse
  // on a retry, so we must not spend an AI call.
  const { data, error } = await supabase
    .from("practice_question_sets")
    .update({ generation_context: stored })
    .eq("id", setId)
    .eq("user_id", userId)
    .select("id");

  if (error) {
    throw new ProfileContextError(
      `Could not store generation context: ${error.message}`,
      500,
    );
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new ProfileContextError(
      "Could not store generation context: no owned practice set matched",
      403,
    );
  }

  applyContextToSet(setData, stored);
  return stored;
};


/** Keeps the in-memory set row in step with the authoritative snapshot. */
// deno-lint-ignore no-explicit-any
const applyContextToSet = (setData: any, ctx: Record<string, unknown> | unknown) => {
  if (!setData || !ctx || typeof ctx !== "object") return;
  const c = ctx as Record<string, unknown>;
  if (typeof c.exam_board === "string" && c.exam_board) {
    setData.exam_board = c.exam_board;
  }
  if (typeof c.educational_tier === "string" && c.educational_tier) {
    setData.educational_tier = c.educational_tier;
  }
};
