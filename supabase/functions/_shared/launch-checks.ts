import { eligibleProfile, paperFor } from "./launch-assessments.ts";
import { canonical } from "./profile-template.ts";
import { resolveRegisteredSource } from "./profile-source-registry.ts";
import { resolveSavedTemplate } from "./profile-template-context.ts";
import { fingerprint } from "./profile-fingerprint.ts";
import { launchAccess, standalone, ukLevel, ukSubject } from "./launch-policy.ts";

export function permittedProposal(request: any) {
  const paper = paperFor(request?.identity);
  return !!paper && request.action === "propose" && request.mode === "full_mock" &&
    !request.upload && !request.sourceUrl && !request.unverified && !request.fromProposalId &&
    (paper.kind === "facts"
      ? !request.presetId && request.sourceId === paper.id
      : !request.sourceId && request.presetId === paper.id);
}

// For redacted attempt snapshots compare the digest made before the source
// passages were removed. For owned profiles also check the complete evidence.
export function permittedContext(context: any, redacted = false) {
  if (!eligibleProfile({ profile_template: context })) return false;
  const paper = paperFor(context.template.identity)!;
  if (paper.kind === "preset") return true;
  const registered = canonical(resolveRegisteredSource(paper.id));
  return context.evidenceVersion === fingerprint(registered) &&
    (redacted || canonical(context.evidence) === registered);
}
export function allowedExam(row: any, access: ReturnType<typeof launchAccess>) {
  if (!access.reference && (!standalone(row) || [row.exam_format].flat().some((f) => f?.use_original_structure))) {
    return false;
  }
  if (access.curriculum) return true;
  const context = row.generation_context;
  return !!row.profile_id && context?.resolved_by === "server" && context.profile_id === row.profile_id &&
    context.subject_name === row.subject_id && permittedContext(context.profile_template?.context, true);
}
export async function ownedPaper(db: any, owner: string, id: string, subject: string) {
  if (!id || !subject) return false;
  const { data, error } = await db.from("subject_exam_profiles").select("*").eq("user_id", owner).eq("id", id)
    .maybeSingle();
  if (
    error || data?.subject_name !== subject || !eligibleProfile(data) || !permittedContext(data.profile_template)
  ) return false;
  try {
    const resolved = resolveSavedTemplate(data, true);
    return !!resolved && (data.profile_template.origin === "catalogue"
      ? !resolved.generic && resolved.approval.status === "approved"
      : resolved.generic);
  } catch {
    return false;
  }
}
export async function allowedQuiz(db: any, owner: string, row: any, access: ReturnType<typeof launchAccess>) {
  if (!access.resources && !standalone(row)) return false;
  if (access.curriculum) return true;
  if (!ukSubject(row.subject_id)) return false;
  if (row.profile_id) {
    return (!row.generation_context || allowedExam(row, { ...access, reference: access.resources })) &&
      await ownedPaper(db, owner, row.profile_id, row.subject_id);
  }
  const saved = row.generation_context;
  return !row.exam_board && ukLevel(row.educational_tier) &&
    (!saved ||
      (saved.uk_topic_practice === true && !saved.profile_id && !saved.exam_board &&
        saved.educational_tier === row.educational_tier));
}

// Use the live role record on service-role writes. A session, signup metadata
// or the ability to read a past submission never proves access to new work.
export async function canCreateRevision(db: any, owner: string, access: ReturnType<typeof launchAccess>) {
  if (access.classes) return true;
  const { data, error } = await db.from("user_roles").select("role,metadata")
    .eq("user_id", owner).eq("is_active", true);
  if (error || !Array.isArray(data)) return false;
  const primary = data.find((row) => row.metadata?.is_primary === true);
  return primary ? primary.role === "student" : data.length === 1 && data[0].role === "student";
}
