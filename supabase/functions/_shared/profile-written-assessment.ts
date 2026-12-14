import type { ProfileEvidence } from "./profile-evidence.ts";
import type { ProfileTemplate } from "./profile-template.ts";
import { sourceTextIncludes } from "./source-text-match.ts";

export const WRITTEN_PAPER_FIELD = "written_paper";
export const WRITTEN_FORMAT_WARNING =
  "The source confirms a written exam. Examly uses short and extended written responses because the source does not specify the question types.";

export function writtenPaperQuote(text: string): string | undefined {
  const written = text.match(/\bwritten[ \t]+(?:exam(?:ination)?|assessment|paper|test)\b/i);
  if (!written || !/\b(?:answer|attempt|respond to)\s+(?:all|every|each)\s+(?:of the\s+)?questions?\b/i.test(text)) return undefined;
  // A written paper may still prescribe a different response medium or a
  // constrained format. Silence about types can support a drafting choice.
  if (/\b(?:multiple[ -]+choice|single[ -]+select|true\s*(?:or|\/)\s*false|tick[ -]+box(?:es)?|matching questions?|grids?|cloze|fill(?:ing)?[ -]+in[ -]+the[ -]+blanks?|coursework|oral|practical assessment|non[ -]+written)\b/i.test(text) ||
      /\b(?:not|no|instead of|rather than)\s+(?:an?\s+)?written\b|\b(?:do not|must not|never)\s+answer\b/i.test(text)) return undefined;
  return written[0];
}

/** Examly response defaults, distinct from source-declared question formats. */
export function writtenResponseDefaults(evidence: ProfileEvidence): Array<"short_answer" | "long_form"> {
  const { facts, documents, claims, conflicts } = evidence;
  if (facts.formats.length || facts.marks === null || facts.durationMinutes === null ||
      facts.selection !== "all_compulsory" || conflicts.length) return [];
  const written = claims.some(claim => {
    if (claim.field !== WRITTEN_PAPER_FIELD || claim.rule !== "mandatory") return false;
    const document = documents.find(item => item.id === claim.documentId);
    if (document?.authority !== "owner_supplied" || document.state !== "active") return false;
    const location = document.locations.find(item => item.id === claim.locationId);
    const quote = location && writtenPaperQuote(location.text);
    return !!quote && sourceTextIncludes(claim.quote, quote) && sourceTextIncludes(location.text, claim.quote);
  });
  return written ? ["short_answer", "long_form"] : [];
}

export function discloseWrittenResponseDefaults(template: ProfileTemplate, evidence: ProfileEvidence) {
  if (template.mode === "full_mock" && writtenResponseDefaults(evidence).length &&
      !template.warnings.includes(WRITTEN_FORMAT_WARNING)) {
    if (template.warnings.length >= 20) template.warnings.pop();
    template.warnings.push(WRITTEN_FORMAT_WARNING);
  }
}
