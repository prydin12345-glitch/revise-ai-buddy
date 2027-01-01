import { APPROVAL_REVISION_RECORDS, PRESET_APPROVAL_RECORDS } from "./preset-approval-records.ts";
import { REVIEWED_ASSESSMENT_COURSES, reviewedAssessmentIdentity } from "./profile-assessment-catalogue.ts";
import type { TemplateIdentity } from "./profile-template.ts";

export interface LaunchPaper {
  id: string;
  kind: "preset" | "facts";
  identity: TemplateIdentity;
}
export const launchPapers: LaunchPaper[] = [
  ...PRESET_APPROVAL_RECORDS.filter((e) =>
    e.status === "approved" && e.mode === "full_mock" && e.country === "GB" &&
    ["GCSE", "A-level"].includes(e.qualification) &&
    APPROVAL_REVISION_RECORDS.some((r) => r.id === e.approvalRecord && r.presetVersions.includes(e.id))
  )
    .map((e) => ({
      id: e.id,
      kind: "preset" as const,
      identity: {
        country: e.country,
        educationSystem: e.educationSystem,
        stage: "Secondary",
        qualification: e.qualification,
        subject: e.subject,
        organisation: e.organisation,
        course: e.courseCode,
        component: e.component,
        specificationVersion: e.specificationVersion,
        tier: e.tier,
      },
    })),
  ...REVIEWED_ASSESSMENT_COURSES.filter((c) => c.country === "GB" && ["GCSE", "A-level"].includes(c.qualification))
    .flatMap((course) =>
      course.papers.flatMap((p) =>
        course.tiers.map((t) => ({
          id: p.sources[t],
          kind: "facts" as const,
          identity: reviewedAssessmentIdentity(course.id, p.id, t)!,
        }))
      )
    ),
];
export function papersFor(subject: string) {
  return launchPapers.filter((p) => p.identity.subject.toLowerCase() === subject?.trim().toLowerCase());
}
export function paperFor(identity?: Record<string, unknown>) {
  if (
    !identity || identity.institution || identity.module ||
    (identity.outputLanguage && identity.outputLanguage !== "en")
  ) return;
  return launchPapers.find((p) => Object.entries(p.identity).every(([k, v]) => identity[k] === v));
}
export function eligibleProfile(profile: any) {
  const c = profile?.profile_template;
  const paper = paperFor(c?.template?.identity);
  return !!(paper && c.resolved_by === "server" && c.template.mode === "full_mock" &&
    (!profile.subject_name || papersFor(profile.subject_name).includes(paper)) &&
    (paper.kind === "preset"
      ? c.origin === "catalogue" && c.presetId === paper.id &&
        PRESET_APPROVAL_RECORDS.some((record) =>
          record.id === paper.id && record.settingsCanonical === c.profileSettingsCanonical
        )
      : c.origin === "source_backed_ai" && Array.isArray(c.evidence?.documents) &&
        c.evidence.documents.length > 0 &&
        c.evidence.documents.every((doc: any) => doc.authority === "official_registered") && !c.presetId));
}
