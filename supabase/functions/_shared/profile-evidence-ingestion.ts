import { z } from "zod";
import {
  applyCatalogueTier,
  EXTRACTION_SYSTEM,
  modelEvidenceSchema,
  validateEvidence,
  type ProfileEvidence,
} from "./profile-evidence.ts";
import { resolveReviewedAssessmentRules } from "./profile-reviewed-assessment-rules.ts";

// Request only permissible upload metadata. The internal parser still accepts
// an echoed curriculum role or printed URL on older replies and checkpoints.
const evidenceDocument = modelEvidenceSchema.shape.documents.element;
const uploadDocument = evidenceDocument
  .omit({ role: true })
  .extend({ authority: z.literal("owner_supplied"), url: z.null() });
export const uploadEvidenceSchema = modelEvidenceSchema.extend({
  documents: z.array(uploadDocument).min(1).max(5),
});

// Normalize representation only at the reader boundary. The persisted schema
// and the subsequent checks against the actual bytes and page remain strict.
const location = evidenceDocument.shape.locations.element;
export function uploadReplyLocation(text = location.shape.text) {
  return z.preprocess(value => {
    if (!value || typeof value !== "object" || Array.isArray(value) || !("page" in value)) return value;
    const { page } = value;
    return typeof page === "string" && /^[1-9]\d{0,2}$/.test(page)
      ? { ...value, page: Number(page) } : value;
  }, location.extend({ text }));
}

export const uploadReplySchema = modelEvidenceSchema.extend({
  documents: z.array(evidenceDocument.extend({
    checksum: z.string().regex(/^[A-Fa-f0-9]{64}$/).toLowerCase(),
    locations: z.array(uploadReplyLocation()).max(40),
  })).min(1).max(5),
});

export const UPLOAD_EXTRACTION_SYSTEM = EXTRACTION_SYSTEM +
  " For every uploaded document return authority: owner_supplied and url: null, even when the text prints a source URL. Omit role. Do not emit claims for formats when empty, or selection or calculator when unknown. Cite the full paper total separately from per-question marks.";

/** Only upload text can explain a copied source credit. Never fetch a link,
 * promote an upload to a registered source or use the credit as evidence. */
export function bindUploadedDocument(
  document: ProfileEvidence["documents"][number],
  source: { checksum: string; pages: { text: string }[] },
  index: number,
) {
  const field = `Upload ownership check failed for evidence.documents[${index}]`;
  if (document.checksum !== source.checksum) throw Error(field + ".checksum");
  if (document.authority !== "owner_supplied") throw Error(field + ".authority");
  if (document.url !== null) {
    const printed = source.pages.some(page =>
      page.text.match(/\bhttps?:\/\/[^\s<>"']+/giu)?.some(link =>
        link === document.url || link.replace(/[.,;:)\]]+$/, "") === document.url));
    if (!printed) throw Error(field + ".url");
    document.url = null;
  }
  // Only the verified index can give an upload a curriculum-only role.
  delete document.role;
}

/**
 * Call only after matching model document IDs, checksums and literal locations
 * to the owned upload. The model never supplies catalogue or official authority.
 */
export function completeOwnedAssessmentEvidence(raw: unknown): ProfileEvidence {
  const parsed = modelEvidenceSchema.parse(raw);
  if (
    parsed.documents.some(
      (document) =>
        document.authority !== "owner_supplied" || document.url !== null,
    )
  )
    throw Error(
      "Uploaded evidence cannot nominate an official source authority.",
    );
  const evidence = applyCatalogueTier(parsed);
  const reviewed = resolveReviewedAssessmentRules(evidence.identity);
  if (reviewed) {
    for (const field of ["selection", "calculator"] as const) {
      const value = evidence.facts[field];
      if (value !== "unknown" && value !== reviewed.facts[field]) {
        evidence.conflicts.push(
          `The uploaded ${field} rule conflicts with the reviewed instructions for this component. Check the course, version and source.`,
        );
        continue;
      }
      if (field === "selection")
        evidence.facts.selection = reviewed.facts.selection;
      else evidence.facts.calculator = reviewed.facts.calculator;
      // Preserve source quotes; a contradictory instruction must still fail
      // validation. The new supporting claim points to a real reviewed cover.
      evidence.claims.push(
        ...reviewed.claims.filter((claim) => claim.field === field),
      );
    }
    if (
      evidence.documents.some((document) =>
        reviewed.documents.some((source) => source.id === document.id),
      )
    )
      throw Error(
        "An uploaded source cannot replace a reviewed document identity.",
      );
    evidence.documents.push(...reviewed.documents);
    evidence.conflicts = [...new Set(evidence.conflicts)];
  }
  return validateEvidence(evidence);
}
