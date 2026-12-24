import { excludedChoiceClause, sourceResponseFormatQuotes } from "./profile-response-format-evidence.ts";
import type { ProfileEvidence } from "./profile-evidence.ts";
import type { ProfileTemplate } from "./profile-template.ts";
import type { ExerciseRules } from "./paper-contract-types.ts";

import { AssessmentStructureError } from "./profile-builder-diagnostics.ts";
import { criterionLabel, duplicatesLanguageCriterion } from "./paper-criterion.ts";
import { foldSourceText } from "./source-text-match.ts";

// Match complete quantities. A bare numeral (or the minutes in a longer
// duration) cannot independently establish an assessment duration.
export function durationValues(text: string): number[] {
  const values: number[] = [];
  const source = foldSourceText(text);
  const pattern = /(?<![\p{L}\d.,])(\d+)\s*-?\s*(?:(?:hours?|hrs?|heures?|horas?|stunden?|h)(?!\p{L})(?:\s*(?:and|et|y|und)?\s*(\d{1,2})(?:\s*(?:minutes?|minutos?|minuten|mins?|m)(?![\p{L}\d])|(?=$|[\s]*(?:[.,;|)]|$))))?|(?:minutes?|minutos?|minuten|mins?|m)(?!\p{L}))/gu;
  for (const match of source.matchAll(pattern)) {
    const hours = /^\d+\s*-?\s*(?:h|st)/u.test(match[0]);
    const minutes = Number(match[2] ?? 0);
    if (hours && minutes >= 60) continue;
    values.push(hours ? Number(match[1]) * 60 + minutes : Number(match[1]));
  }
  return values;
}

// A question tariff or percentage cannot certify the paper total, even if
// a reader excerpt starts after "each question". Look at its clause too.
export function markTotals(quote: string, context: string): number[] {
  const part = /(?:chaque|each|cada)\s+(?:exercice|ejercicio|exercise|question|pregunta)|(?:per|par|por)\s+(?:question|pregunta|exercice|ejercicio|exercise)|\d+\s*(?:à|to|a|-)\s*\d+\s*(?:points?|marks?|puntos?)|\d+\s+(?:points?|marks?|puntos?)\s+(?:out of|sur|de)\s+(?:twenty|vingt|veinte|\d+)/iu;
  const text = foldSourceText(quote);
  const fragments = foldSourceText(context).split(/[;.!?]/).filter(s => s.includes(text.replace(/[.;!]$/, "")));
  if (part.test(text) || fragments.some(f => part.test(f))) return [];
  return [...text.matchAll(/(?<![\d.,])(\d+)\s*(?:marks?|points?|puntos?)\b|(?:total (?:marks?|points?)|puntuación total)\s*:?\s*(\d+)(?!\d|[.,]\d|\s*%)/gu)]
    .map(m => Number(m[1] ?? m[2]));
}

type AssessmentPageSource = {documentId: string; pages: {page: number; text: string}[]};

// Model locations can be as short as the quote itself. Check for an omitted
// tariff qualifier or preceding hours in the supplied, scoped passage too.
export function checkQuantityContexts(e: ProfileEvidence, sources: AssessmentPageSource[]) {
  if (!e.identity.sourceLanguage && !e.identity.outputLanguage && !e.identity.tierApplicability) return;
  for (const c of e.claims) {
    if (c.rule === "unknown" || (c.field !== "marks" && c.field !== "durationMinutes")) continue;
    const doc = e.documents.find(d => d.id === c.documentId);
    const location = doc?.locations.find(l => l.id === c.locationId);
    if (!location || doc?.role || doc?.state !== "active") continue;
    for (const source of sources) {
      if (source.documentId !== c.documentId) continue;
      for (const page of source.pages) {
        if (page.page !== location.page) continue;
        const text = foldSourceText(page.text);
        const quote = foldSourceText(c.quote);
        if (!text.includes(foldSourceText(location.text)) || !text.includes(quote)) continue;
        if (c.field === "marks" && e.facts.marks !== null &&
            !markTotals(quote, text).includes(e.facts.marks))
          throw Error("Marks contradict their evidence.");
        if (c.field === "durationMinutes" && /^\d+\s*(?:min|m\b)/u.test(quote) &&
            text.split(quote).slice(0,-1).some(prefix => /\d+\s*(?:hours?|hrs?|heures?|horas?|stunden?|h)\s*(?:(?:and|et|y|und)\s*)?$/u.test(prefix)))
          throw Error("Duration contradicts its evidence.");
      }
    }
  }
}

const numberWords = [
  ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
  ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"],
  ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"],
];
export function countValue(word: string) {
  if (/^\d+$/.test(word)) return Number(word);
  if (word === "une" || word === "una") return 1;
  if (word === "vingt" || word === "veinte" || word === "twenty") return 20;
  return Math.max(...numberWords.map(list => list.indexOf(word)));
}

export const exercises = /(?:le (?:sujet|questionnaire) (?:comporte|comprend|contient)|l[’']épreuve (?:comporte|comprend|contient)|(?:la prueba|el examen) (?:consta de|contiene|incluye)|the (?:exam|paper) (?:contains|consists of|comprises))\s+([\p{L}\d]+)\s+(?:exercices? indépendants?|ejercicios? independientes?|independent exercises?)\b/iu;
const range = /(?:chaque exercice (?:est noté sur|vaut)|cada ejercicio vale|each exercise is worth)\s+(\d+)\s*(?:à|a|to|[-–])\s*(\d+)\s*(?:points?|puntos?|marks?)\b/iu;
const quality = /(?:la maîtrise de la langue est prise en compte à hauteur de|language quality (?:accounts for|is worth)|la calidad lingüística (?:vale|representa))\s+([\p{L}\d]+)\s+(?:points?|marks?|puntos?)\s+(?:sur|out of|de)\s+([\p{L}\d]+)/iu;
const written = /(?:épreuve écrite|examen escrito|prueba escrita|written (?:exam(?:ination)?|paper|assessment))/iu;
const choice = /(?:répond(?:re|ez) à [\p{L}\d]+ (?:des|sur) |responda a [\p{L}\d]+ de las |answer [\p{L}\d]+ (?:of|from) |au choix|facultati[fv]|répondre à (?:seulement|l.un)|choisi[rs]|optionnel|optativ|elegir|elija|opci[oó]n(?! múltiple)|choose |optional |answer any)/iu;
const references = { independent_exercises: exercises, exercise_weight: range, language_quality: quality, written_paper: written };

export function discardModelExerciseClaims(evidence: ProfileEvidence) {
  evidence.claims = evidence.claims.filter(c => c.field !== "excluded_choices" && !Object.prototype.hasOwnProperty.call(references, c.field));
}

/** Recover only literal clauses on a selected assessment page already
 * anchored by the reader's verified marks and time. No curriculum evidence. */
export function retainExerciseRules(evidence: ProfileEvidence, sources: AssessmentPageSource[]) {
  if (evidence.facts.marks == null || evidence.facts.durationMinutes == null) return evidence;
  const e = structuredClone(evidence);
  for (const {documentId, pages} of sources) {
    const doc = e.documents.find(d => d.id === documentId);
    if (!doc || doc.role || doc.state !== "active" || doc.authority !== "owner_supplied") continue;
    for (const {page, text} of pages) {
      if (!exercises.test(text)) continue;
      const anchors = e.claims.filter(c => c.documentId === documentId && c.rule !== "unknown" &&
        doc.locations.some(l => l.id === c.locationId && l.page === page) &&
        foldSourceText(text).includes(foldSourceText(c.quote)));
      if (!["marks","durationMinutes"].every(field => anchors.some(c => c.field === field))) continue;
      const durations = [...text.matchAll(/(?:durée|duración|duration|time allowed)\s*[:–-]?\s*([^\n.;]+)/giu)]
        .flatMap(m => durationValues(m[1]));
      const totals = [...text.matchAll(/(?:note globale|puntuación total|total marks)[^.!?\n]{0,80}/giu)]
        .flatMap(m => markTotals(m[0],m[0]));
      if (durations.some(n => n !== e.facts.durationMinutes) || totals.some(n => n !== e.facts.marks))
        throw Error("The documents disagree about the duration or total of this assessment.");
      if (!written.test(text) || !range.test(text) || choice.test(text) ||
          e.facts.selection === "optional" || /(?:sans|non|pas de|exclut)\s+(?:épreuve|exercices)|not a written/i.test(text))
        throw Error("The independent exercise layout needs unambiguous written assessment instructions.");
      // An assessment overview may state its formats outside the short
      // marks/time citations. Recover the same literal clauses before using
      // any practice defaults. Never promote a prohibition to permission.
      const exclusion = excludedChoiceClause(text);
      const formats = sourceResponseFormatQuotes(text, "Assessment overview");
      const retain = (field: string, quote: string) => {
        if (e.claims.some(c => c.field === field && c.rule === "mandatory" && c.documentId === documentId && c.quote === quote)) return;
        if (quote.length > 200 || doc.locations.length >= 40 || e.claims.length >= 60)
          throw Error("The assessment format needs a shorter, complete source passage.");
        let id = `verified-${page}-${field}-${doc.locations.length}`;
        while (doc.locations.some(l => l.id === id)) id += "x";
        doc.locations.push({ id, page, section: "Assessment overview", text: quote });
        e.claims.push({ field, documentId, locationId: id, quote, rule: "mandatory" });
      };
      if (exclusion) retain("excluded_choices", exclusion);
      for (const item of formats) {
        retain("formats", item.quote);
        e.facts.formats = [...new Set([...e.facts.formats, ...item.formats])];
      }
      if (e.claims.some(c => c.field === "excluded_choices") && e.facts.formats.includes("mcq_single"))
        throw new AssessmentStructureError("formats", "The assessment both includes and excludes selection questions. Check the format instructions.");
      for (const [field, pattern] of Object.entries(references)) {
        const matches = [...text.matchAll(new RegExp(pattern.source, "giu"))];
        if (new Set(matches.map(m => foldSourceText(m[0]))).size > 1)
          throw Error("The documents disagree about an assessment rule.");
        const quote = matches[0]?.[0];
        if (!quote) continue;
        const id = `verified-${page}-${field}`;
        const old = doc.locations.find(l => l.id === id);
        if (old && old.text !== quote) throw Error("Conflicting exercise evidence.");
        if (!old) doc.locations.push({id, page, section: e.identity.component, text: quote});
        for (const key of field === "independent_exercises" ? [field,"selection"] : [field])
          if (!e.claims.some(c => c.field === key && c.locationId === id && c.documentId === documentId))
            e.claims.push({field:key, documentId, locationId:id, quote, rule:"mandatory"});
      }
      if (/maîtrise de la langue|language quality|calidad lingüística/i.test(text) && !quality.test(text))
        throw Error("The weight of a paper-wide language criterion could not be verified.");
      e.facts.selection = "all_compulsory";
    }
  }
  return e;
}

export function verifiedExercises(e: ProfileEvidence): ExerciseRules | undefined {
  const anchors = e.claims.filter(c => c.field === "independent_exercises" && c.rule === "mandatory");
  if (!anchors.length) return;
  const rules = anchors.map(anchor => {
    const doc = e.documents.find(d => d.id === anchor.documentId);
    const page = doc?.locations.find(l => l.id === anchor.locationId)?.page;
    const claim = (field: keyof typeof references) => e.claims.find(c =>
      c.documentId === doc?.id && c.field === field && c.rule === "mandatory" &&
      doc?.locations.some(l => l.id === c.locationId && l.page === page))?.quote.match(references[field]);
    const count = countValue(anchor.quote.match(exercises)?.[1]?.toLowerCase() ?? "");
    const bounds = claim("exercise_weight");
    const low = Number(bounds?.[1]), high = Number(bounds?.[2]), total = e.facts.marks;
    if (!page || doc?.role || !claim("written_paper") || !bounds || count < 1 || count > 50 ||
        low < 1 || low > high || !total || total < count * low || total > count * high ||
        e.facts.selection !== "all_compulsory") throw Error("Independent exercise marks or selection contradict the source.");
    const rubric = claim("language_quality");
    const weight = rubric && countValue(rubric[1].toLowerCase());
    if (rubric && (!weight || weight < 1 || weight >= total || countValue(rubric[2].toLowerCase()) !== total))
      throw Error("Language quality must be included in the stated total.");
    return { count, minMarks: low, maxMarks: high, ...(weight && { languageMarks: weight }) };
  });
  if (new Set(rules.map(r => JSON.stringify(r))).size !== 1) throw Error("Conflicting exercise rules.");
  return rules[0];
}

export function validateExercises(t: ProfileTemplate, rules?: ExerciseRules) {
  if (!rules || t.mode !== "full_mock") return;
  const groups = t.sections.flatMap(s => s.groups);
  if (groups.length !== rules.count)
    throw new AssessmentStructureError("exerciseCount", `Use exactly ${rules.count} independent exercises. The draft contains ${groups.length}.`);
  if (t.sections.some(s => (s.answerCount ?? s.groups.length) !== s.groups.length))
    throw new AssessmentStructureError("selection", "All independent exercises are compulsory. Remove the optional choice.");
  for (const [index, group] of groups.entries()) {
    const marks = group.parts.reduce((sum, part) => sum + part.marks, 0);
    if (marks < rules.minMarks || marks > rules.maxMarks)
      throw new AssessmentStructureError("exerciseMarks", `Exercise ${index + 1} has ${marks} marks. Allocate ${rules.minMarks} to ${rules.maxMarks} marks to each exercise.`);
  }
  if (!rules.languageMarks) return;
  const parts = groups.flatMap(group => group.parts);
  if (t.sections.some(s => criterionLabel(s.title) || criterionLabel(s.id)) ||
      groups.some(g => criterionLabel(g.id)) ||
      parts.some(p => criterionLabel(p.id) || criterionLabel(p.topic)) ||
      t.designDecisions.some(d => /\b(?:part|question|exercise|exercice|ejercicio|subpart|partie|q\d+[a-z]?)\b/i.test(d) &&
        !/\b(?:whole|across|ensemble|global|script|not|never|sans|aucun)\b/i.test(d) && duplicatesLanguageCriterion(d)))
    throw new AssessmentStructureError("languageMarks", "Language quality is already assessed across the paper. Replace the separate language allocation with subject content.");
  if (parts.every(p => p.response === "mcq_single"))
    throw new AssessmentStructureError("formats", "Include written work somewhere in the paper so the language criterion can be assessed. Other parts can be single-select.");
}
