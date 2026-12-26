import { validateEvidence, type ProfileEvidence } from "./profile-evidence.ts";
import { assessmentBlocks, hasOptionalQuestionInstruction } from "./profile-source-choice.ts";
import { hasFormatMandate, mandatedFormats, mentionsResponseFormat, sourceResponseFormatQuotes } from "./profile-response-format-evidence.ts";
import { WRITTEN_PAPER_FIELD, writtenPaperQuote } from "./profile-written-assessment.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";

type Source = { documentId: string; pages: { page: number; text: string }[] };

// A partial instruction is enough to veto a default, even where the reader
// cannot establish the pool, number to answer or marks for each alternative.
function choiceHint(text: string) {
  // Selecting an answer inside an item does not make the item optional.
  const s = foldSourceText(text).replace(
    /\b(?:choose|select) (?:only )?(?:one|the) (?:correct |best )?(?:answer|response)\b/g, "");
  return hasOptionalQuestionInstruction(s) ||
    /\b(?:choice|selection) of (?:which )?questions?\b|\b(?:see|refer to) [^.!?;]{0,60}\bwhich questions? to answer\b/.test(s) ||
    /\b(?:choose|either|select|optional|choice of|except|excluding)\b[^.!?;●•]{0,60}\b(?:questions?|q\d+|essays?|parts?|sections?|topics?|options?|exercises?)\b/.test(s) ||
    /\b(?:answer|attempt|choose|select)\s+(?:either|any|only|one|two|three|four|five|six|\d+)\b|\b(?:questions?|sections?|parts?|exercises?) (?:are |is )?(?:optional|may be omitted|can be omitted)\b|\bq\d+ or q\d+\b/.test(s) ||
    /au choix|choisi[rs]|facultati[fv]|optionnel|optativ|elija|elegir|escoja|répond(?:re|ez) à [\p{L}\d]+ (?:des|sur) |(?:responda|conteste) (?:a )?[\p{L}\d]+ de las /u.test(s);
}

// Recover an actual, unqualified paper-wide instruction separately from the
// medium. Never upgrade a section-specific or negative instruction to a fact.
const compulsory = /(?:^|[.!?;●•\n])\s*((?:(?:students|candidates|you)\s+must\s+)?answer\s+all\s+questions|all\s+questions\s+are\s+compulsory|répond(?:re|ez) à toutes les questions|(?:responder|responda|conteste|contestar) (?:a )?todas las preguntas)\s*(?=[.!?;●•\n]|$)/iu;
const partial = /(?:\b(?:answer|attempt|respond to) (?:all|every|each)|all questions|compulsory|répond(?:re|ez) à toutes|todas las preguntas)/iu;

/** Inspect the entire selected assessment before retaining bounded literal
 * claims. Only uploaded source pages already checked by the reader are passed. */
export function recoverWrittenQuestionLayout(evidence: ProfileEvidence, sources: Source[]): ProfileEvidence {
  const { facts } = evidence;
  if (facts.marks === null || facts.durationMinutes === null || evidence.conflicts.length ||
      (facts.formats.length && facts.selection !== "unknown" && !sources.some(source =>
        source.pages.some(p => hasFormatMandate(p.text)))) ||
      evidence.claims.some(c => c.field === WRITTEN_PAPER_FIELD)) return evidence;

  const next = structuredClone(evidence);
  const blocks = sources.flatMap(source => {
    const doc = next.documents.find(d => d.id === source.documentId);
    if (!doc || doc.role || doc.authority !== "owner_supplied" || doc.state !== "active") return [];
    return source.pages.flatMap(({ page, text }) => assessmentBlocks(text, next.identity)
      .map(passage => ({ doc, page, passage: passage.trim() })));
  });
  const anchored = blocks.filter(({ doc, page, passage }) =>
    ["marks", "durationMinutes"].every(field => next.claims.some(c =>
      c.field === field && c.rule !== "unknown" && c.documentId === doc.id &&
      doc.locations.some(l => l.id === c.locationId && l.page === page) &&
      sourceTextIncludes(passage, c.quote))));
  if (!anchored.length) return evidence;

  // Do not let an earlier excerpt hide instructions in another supplied
  // passage, including a follow-up read or a separately uploaded cover.
  const paper = anchored.map(block => ({ ...block, written: writtenPaperQuote(block.passage) }))
    .find(block => block.written);
  if (paper && facts.selection !== "optional" && blocks.some(({ passage }) => choiceHint(passage)))
    return evidence;

  for (const { doc, page, passage } of anchored) {
    for (const { quote, formats } of sourceResponseFormatQuotes(passage, "Assessment overview")) {
      const mandated = mandatedFormats(quote, passage, "Assessment overview").length > 0;
      if (facts.formats.length && !mandated) continue;
      if (formats.every(format => next.facts.formats.includes(format)) && (!mandated ||
          next.claims.some(c => c.field === "formats" && c.documentId === doc.id && c.quote === quote))) continue;
      if (!retain(doc, page, "formats", quote)) return evidence;
      next.facts.formats = [...new Set([...next.facts.formats, ...formats])];
    }
  }
  if (!paper?.written || (next.facts.formats.length && facts.selection !== "unknown")) return validateEvidence(next);

  // Other pages can rule out a fallback. Only anchored pages establish
  // positive facts. Do not copy a format from unrelated teaching material.
  if (!next.facts.formats.length && blocks.some(block =>
    (anchored.includes(block) || /question (?:types?|formats?)|assessment (?:overview|instructions)|\b(?:paper|exam|test|questions?)\b/i.test(block.passage)) &&
    mentionsResponseFormat(block.passage))) return evidence;

  if (facts.selection === "unknown") {
    if (!["specification", "institution_brief"].includes(paper.doc.kind)) return validateEvidence(next);
    const all = paper.passage.match(compulsory)?.[1];
    const ambiguous = blocks.some(({ passage }) =>
      partial.test(foldSourceText(passage)) && (!all || !sourceTextIncludes(passage, all) ||
        /\bsection\s+[a-z0-9]\b/i.test(passage)));
    if (ambiguous) return validateEvidence(next);
    if (all) {
      if (!retain(paper.doc, paper.page, "selection", all)) return evidence;
      next.facts.selection = "all_compulsory";
    }
  }
  if (!next.facts.formats.length || next.facts.selection === "unknown")
    retain(paper.doc, paper.page, WRITTEN_PAPER_FIELD, paper.written);
  return validateEvidence(next);

  function retain(doc: ProfileEvidence["documents"][number], page: number, field: string, quote: string) {
    if (next.claims.length >= 60 || doc.locations.length >= 40 || quote.length > 200) return false;
    let id = "assessment-format-" + (doc.locations.length + 1);
    while (doc.locations.some(location => location.id === id)) id += "x";
    doc.locations.push({ id, page, section: "Assessment overview", text: quote });
    next.claims.push({ field, documentId: doc.id, locationId: id, quote, rule: "mandatory" });
    return true;
  }
}
