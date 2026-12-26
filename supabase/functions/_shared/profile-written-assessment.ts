import { choiceStyles, mandatedFormats } from "./profile-response-format-evidence.ts";
import { verifiedExercises } from "./profile-assessment-facts.ts";
import type { ProfileEvidence } from "./profile-evidence.ts";
import type { ProfileTemplate } from "./profile-template.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";

export const WRITTEN_PAPER_FIELD = "written_paper";
export const WRITTEN_FORMAT_WARNING =
  "The source confirms a written exam without specifying question types. Examly chooses short or extended responses to suit the subject and marks.";

export const WRITTEN_SELECTION_WARNING =
  "The source does not say which questions to answer. Examly makes every question compulsory for this practice paper.";

export function writtenPaperQuote(text: string): string | undefined {
  const written = text.match(/\bwritten\s+(?:exam(?:ination)?|assessment|paper|test)\b|épreuve\s+écrite|examen\s+(?:écrit|escrito)|prueba\s+escrita/iu);
  if (!written) return;
  const context = foldSourceText(text);
  if (/\b(?:coursework|oral|practical assessment|non[ -]+written)\b/i.test(context) ||
      /(?:\b(?:not|no|never|without|instead of|rather than|sans|pas de|sin)\s+(?:(?:an?|une?|una?)\s+)?(?:written|épreuve|examen|prueba)|\b(?:do not|must not|never)\s+answer\b)/i.test(context)) return;
  const clause = text.split(/[.!?;●•]/).find(part => part.includes(written[0]));
  if (clause && /\b(?:teaching|teachers?|lessons?|homework|practice|revision|sample|example|excluded|instead)\b|\b(?:may|might|could|optional|not)\s+(?:be\s+)?(?:an?\s+)?written\b|\bwritten\s+(?:exam(?:ination)?|assessment|paper|test)\s+(?:is\s+)?(?:not\s+(?:required|assessed)|optional)\b/i.test(clause)) return;
  return written[0];
}

// The reader strips model-supplied written_paper claims. Only a literal,
// scoped assessment recovered by the server can enable practice choices.
function verifiedWrittenPaper(evidence: ProfileEvidence) {
  const { facts, documents, claims, conflicts } = evidence;
  if (facts.marks === null || facts.durationMinutes === null || conflicts.length) return false;
  return claims.some(claim => {
    if (claim.field !== WRITTEN_PAPER_FIELD || claim.rule !== "mandatory") return false;
    const document = documents.find(item => item.id === claim.documentId);
    if (document?.authority !== "owner_supplied" || document.role || document.state !== "active") return false;
    const location = document.locations.find(item => item.id === claim.locationId);
    const quote = location && writtenPaperQuote(location.text);
    return !!quote && sourceTextIncludes(claim.quote, quote) && sourceTextIncludes(location.text, claim.quote);
  });
}

export function practiceSelection(evidence: ProfileEvidence) {
  return evidence.facts.selection === "unknown" && verifiedWrittenPaper(evidence)
    ? "all_compulsory" as const : undefined;
}

/** Examly response defaults, distinct from source-declared question formats. */
export function writtenResponseDefaults(evidence: ProfileEvidence): ProfileEvidence["facts"]["formats"] {
  if (evidence.facts.formats.length || evidence.conflicts.length ||
      evidence.facts.marks === null || evidence.facts.durationMinutes === null) return [];
  if (verifiedExercises(evidence)) return evidence.claims.some(c => c.field === "excluded_choices")
    ? ["short_answer", "long_form"] : ["short_answer", "long_form", "mcq_single"];
  return verifiedWrittenPaper(evidence) ? ["short_answer", "long_form"] : [];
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

export function requiredResponseFormats(evidence: ProfileEvidence) {
  return [...new Set(evidence.claims.flatMap(claim => {
    if (claim.field !== "formats" || claim.rule === "unknown") return [];
    const doc = evidence.documents.find(d => d.id === claim.documentId);
    const location = doc?.locations.find(l => l.id === claim.locationId);
    if (!location || !doc || doc.role || doc.state !== "active" ||
        !["specification", "institution_brief"].includes(doc.kind)) return [];
    return mandatedFormats(claim.quote, location.text, location.section);
  }))];
}

export function writtenDraftConstraints(evidence: ProfileEvidence, mode: ProfileTemplate["mode"] = "full_mock") {
  const defaults = writtenResponseDefaults(evidence);
  const exercises = verifiedExercises(evidence);
  const selection = mode === "full_mock" && practiceSelection(evidence);
  const required = mode === "full_mock" ? requiredResponseFormats(evidence) : [];
  return {
    ...(required.length ? { requiredResponseFormats: required } : {}),
    ...(selection ? { practiceSelection: selection } : {}),
    permittedChoiceStyles: permittedChoiceStyles(evidence),
    ...(defaults.length ? { writtenResponseDefaults: defaults } : {}),
    ...(exercises ? { verifiedExercises: exercises } : {}),
  };
}

export function writtenPracticeNotices(evidence: ProfileEvidence): string[] {
  const notices: string[] = [];
  const defaults = writtenResponseDefaults(evidence);
  if (defaults.length) notices.push(defaults.includes("mcq_single")
    ? "The source does not specify question types. Examly can use written responses, single-select questions and true/false items as practice formats."
    : WRITTEN_FORMAT_WARNING);
  if (practiceSelection(evidence)) notices.push(WRITTEN_SELECTION_WARNING);
  return notices;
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
  const notices = writtenPracticeNotices(evidence);
  if (notices.length) {
    // Reserve space for every disclosure, including after edits at the limit.
    template.warnings = [...template.warnings.filter(text => text !== WRITTEN_FORMAT_WARNING &&
      text !== WRITTEN_SELECTION_WARNING && !notices.includes(text)).slice(0, 20 - notices.length), ...notices];
  }
}
