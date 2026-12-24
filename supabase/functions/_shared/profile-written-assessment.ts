import { choiceStyles } from "./profile-response-format-evidence.ts";
import { verifiedExercises } from "./profile-assessment-facts.ts";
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
export function writtenResponseDefaults(evidence: ProfileEvidence): ProfileEvidence["facts"]["formats"] {
  const { facts, documents, claims, conflicts } = evidence;
  if (facts.formats.length || facts.marks === null || facts.durationMinutes === null ||
      facts.selection !== "all_compulsory" || conflicts.length) return [];
  if (verifiedExercises(evidence)) return claims.some(c => c.field === "excluded_choices")
    ? ["short_answer", "long_form"] : ["short_answer", "long_form", "mcq_single"];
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

export function permittedChoiceStyles(evidence: ProfileEvidence) {
  if (!evidence.facts.formats.length)
    return writtenResponseDefaults(evidence).includes("mcq_single") ? ["multiple_choice", "true_false"] : [];
  if (!evidence.facts.formats.includes("mcq_single")) return [];
  return [...new Set(evidence.claims.flatMap(c => {
    if (c.field !== "formats" || c.rule === "unknown") return [];
    const doc = evidence.documents.find(d => d.id === c.documentId);
    const location = doc?.locations.find(l => l.id === c.locationId);
    if (!doc || doc.role || !location || doc.state !== "active" ||
        (c.rule === "observed" && !["specification", "institution_brief"].includes(doc.kind))) return [];
    return choiceStyles(doc.authority === "official_registered" ? location.text : c.quote, location.text, location.section);
  }))];
}

export function writtenDraftConstraints(evidence: ProfileEvidence) {
  const defaults = writtenResponseDefaults(evidence);
  const exercises = verifiedExercises(evidence);
  return {
    permittedChoiceStyles: permittedChoiceStyles(evidence),
    ...(defaults.length ? { writtenResponseDefaults: defaults } : {}),
    ...(exercises ? { verifiedExercises: exercises } : {}),
  };
}

// A draft, regenerated proposal and edited save must all include the same
// disclosure. Never rely on a generated warning to describe the calculation.
export function discloseWrittenResponseDefaults(template: ProfileTemplate, evidence: ProfileEvidence) {
  if (template.mode !== "full_mock") return;
  const exercises = verifiedExercises(evidence);
  if (exercises) {
    const disclose = (list: string[], text: string) => {
      if (list.includes(text)) return;
      if (list.length >= 20) list.pop();
      list.unshift(text);
    };
    disclose(template.designDecisions, "Use every independent exercise in the fixed set. The source does not offer a choice.");
    if (exercises.languageMarks)
      disclose(template.warnings, `Language quality counts once for ${exercises.languageMarks} of ${template.marks} points. Examly scales the raw subject score to ${template.marks - exercises.languageMarks} and grades the whole script for language. This is a practice calculation.`);
  }
  const warning = exercises && writtenResponseDefaults(evidence).includes("mcq_single")
    ? "The source does not specify question types. Examly can use written responses, single-select questions and true/false items as practice formats."
    : WRITTEN_FORMAT_WARNING;
  if (exercises) template.warnings = template.warnings.filter(text => text !== WRITTEN_FORMAT_WARNING);
  if (writtenResponseDefaults(evidence).length && !template.warnings.includes(warning)) {
    if (template.warnings.length >= 20) template.warnings.pop();
    template.warnings.push(warning);
  }
}
