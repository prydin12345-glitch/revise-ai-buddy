import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";

type SourceResponseFormat = "mcq_single" | "short_answer" | "long_form";

// Keep line wraps within a sentence, but separate assessment bullets and
// clauses so teaching guidance or a prohibition cannot become a format fact.
const clauses = (text: string) =>
  text.match(/[^.!?;●•]+[.!?;]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
const teaching =
  /\b(?:enseigne(?:ment|r)|cours|entraînement|actividades|enseñanza|práctica|teach(?:er|ers|ing)?|taught|learn(?:ing)?|lessons?|classroom|homework|revision|practi[cs]e|practising|practicing|sample answers?)\b/i;
const negative =
  /\b(?:sans|aucune?|pas|ni|interdites?|sin|ninguna?|excluye|excepto|no|not|never|without|neither|nor|cannot|can't|won't|isn't|aren't|doesn't|don't|shouldn't|zero|exclud(?:e|es|ed|ing)|prohibit(?:ed)?|forbidden|unassessed|unnecessary|removed|replaced|except)\b|\b(?:instead of|rather than)\b/i;
const marking = /\b(?:marking|marked|mark[ -]*schemes?|examiners?|rubrics?|descriptors?|award(?:ing|ed)? marks?)\b/;
const multipleChoice = /\b(?:multiple[ -]+choice|qcms?|choix multiples?|(?:opción|elección) múltiple|mcqs?|single[ -]+select)\b/;
const binaryChoice = /\b(?:true\s*(?:or|\/|-)\s*false|vrai\s*(?:ou|\/|-)\s*faux|verdadero\s*(?:o|\/|-)\s*falso)\b/;
const choice = (s: string) => multipleChoice.test(s) || binaryChoice.test(s);
const unsupportedContext = (text: string) => {
  const s = foldSourceText(text);
  return teaching.test(s) || negative.test(s);
};

function contextualClauses(text: string) {
  let heading = "";
  return clauses(text).map((clause) => {
    // Carry literal headings over bullets, e.g. "Teaching activities:\n• Essay
    // questions" or "This paper does not include:\n• Short-answer questions".
    const headings = [...clause.matchAll(/(?:^|\n)[ \t]*([^\n.!?;●•]{1,120}:)[ \t]*(?=\r?\n|$)/g)];
    if (headings.length) heading = headings[headings.length - 1][1];
    return { text: clause, context: `${heading} ${clause}` };
  });
}

function classify(clause: string, contexts: string[], section: string): SourceResponseFormat[] {
  const formats: SourceResponseFormat[] = [];
  const s = foldSourceText(clause);
  const includesChoiceContext = contexts.some(context => choice(context));
  if (choice(s))
    formats.push("mcq_single");
  const short =
    /\bréponses? (?:courtes?|brèves?)|respuestas? (?:cortas?|breves?)|short[ -]+(?:and[ -]+long[ -]+)?(?:structured[ -]+)?(?:answers?|responses?|open(?:[ -]+(?:answers?|responses?))?)\b|\bstructured[ -]+(?:questions?|answers?|responses?)\b/;
  const shortQuestion = /\b(?:short|(?:single|one|1)[ -]+mark)[ -]+questions?\b/;
  const extendedProblem = /\b(?:multi[ -]?step[ -]+(?:problems?|questions?|calculations?)|extended[ -]+problems?)\b/g;
  const withoutExtendedProblems = s.replace(extendedProblem, " ");
  const shortCalculation = /\bcalculations?\b/.test(withoutExtendedProblems);
  const stimulusQuestion =
    /\b(?:data[ -]+response|source[ -]+based|case[ -]+study)[ -]+questions?\b|\bquestions?[ -]+(?:based[ -]+on|using)[ -]+(?:a[ -]+)?(?:sources?|case[ -]+stud(?:y|ies))\b/;
  const multipart =
    /\bmulti[ -]?part\b|\b(?:(?:broken[ -]+down|divided|split)[ -]+into|with|compris(?:e|es|ing)|contain(?:s|ing)?)[ -]+(?:(?:a[ -]+number[ -]+of|several|multiple|two|three|four|five|six|\d+)[ -]+)?(?:parts|sub[ -]?questions)\b/;
  if (short.test(s) || shortCalculation || (!includesChoiceContext && shortQuestion.test(s)) ||
      (stimulusQuestion.test(s) && multipart.test(s)))
    formats.push("short_answer");
  // A levels-of-response mark scheme can also apply to shorter answers.
  // Check the enclosing text even when the quote omits the marking guidance.
  const levelsQuestion = /\blevels?[ -]+of[ -]+response\b/.test(s) &&
    !marking.test(foldSourceText(section)) && !contexts.some(context => marking.test(context));
  if (
    levelsQuestion ||
    /\b(?:réponses? (?:longues?|développées?)|preguntas? de desarrollo|respuestas? (?:largas?|extensas?)|extended[ -]+(?:(?:open[ -]+)?responses?|answers?|writing|prose|essays?|questions?)|essays?|long[ -]+(?:form|answers?|responses?)|open[ -]+responses?)\b/.test(s) ||
    (!includesChoiceContext && s !== withoutExtendedProblems)
  )
    formats.push("long_form");
  return formats;
}

/**
 * The quote must itself name the format (and multipart structure for stimulus
 * questions). Check its enclosing source clause too: quoting "essay questions"
 * from "No essay questions" must never turn that prohibition into evidence.
 * A section heading can exclude teaching material, never establish a format.
 */
export function sourceResponseFormats(
  quote: string,
  locationText = quote,
  section = "",
): SourceResponseFormat[] {
  if (unsupportedContext(section)) return [];
  const sourceClauses = contextualClauses(locationText);
  const formats = new Set<SourceResponseFormat>();
  for (const clause of clauses(quote)) {
    if (unsupportedContext(clause)) continue;
    const contexts = sourceClauses.filter((s) => sourceTextIncludes(s.text, clause));
    if (
      !contexts.length ||
      contexts.some((s) => unsupportedContext(s.context))
    )
      continue;
    // The length or number of marks can describe multiple-choice questions
    // too. Keep that context when the quoted fragment omits the choice wording.
    const enclosing = contexts.map(({ context }) => foldSourceText(context));
    for (const format of classify(clause, enclosing, section)) formats.add(format);
  }
  return [...formats];
}

// A prohibition or an overlong clause is not positive evidence, but it
// also isn't silence. Keep it from authorising a broader practice format.
export function mentionsResponseFormat(text: string) {
  return contextualClauses(text).some(({ text, context }) => {
    const s = foldSourceText(context);
    return !teaching.test(s) && (classify(text, [s], "").length > 0 ||
      /\b(?:tick[ -]+box(?:es)?|matching questions?|grids?|cloze|fill(?:ing)?[ -]+in[ -]+the[ -]+blanks?)\b/.test(s));
  });
}

// A list of permitted styles does not by itself require one of each.
// Use only unqualified, positive instructions for the paper as a whole.
export function hasFormatMandate(text: string) {
  return /(?:^|[^\p{L}])(?:(?:paper|examination|exam|test|assessment) (?:must|shall|will) (?:include|contain|comprise)|(?:mandatory|required) (?:question types|response formats)|(?:épreuve|examen) doit (?:comporter|inclure)|(?:examen|prueba) debe incluir)\b/u.test(foldSourceText(text));
}

export function mandatedFormats(quote: string, context: string, section: string) {
  if (!hasFormatMandate(quote)) return [];
  return clauses(quote).flatMap(clause => {
    const qualified = clauses(context).some(s => sourceTextIncludes(s, clause) &&
      /\b(?:or|may|might|could|if|either|one of|optional|examples?|such as|ou|o)\b/u.test(foldSourceText(s)));
    if (qualified || !hasFormatMandate(clause)) return [];
    return sourceResponseFormats(clause, context, section);
  });
}

/** Recover complete literal clauses; never cut off a qualifier at 200 chars. */
export function sourceResponseFormatQuotes(text: string, section = "") {
  return clauses(text).flatMap((clause) => {
    const quote = clause.replace(/\s+/g, " ").trim();
    if (quote.length > 200 || !classify(quote, [], section).length) return [];
    const formats = sourceResponseFormats(quote, text, section);
    return formats.length ? [{ quote, formats }] : [];
  });
}

// Both styles use a single-select input, but a cited true/false format does
// not establish permission to substitute a conventional four-option item.
export function choiceStyles(quote: string, context: string, section: string) {
  const styles = new Set<"multiple_choice" | "true_false">();
  for (const clause of clauses(quote)) {
    if (!sourceResponseFormats(clause, context, section).includes("mcq_single")) continue;
    const text = foldSourceText(clause);
    if (multipleChoice.test(text)) styles.add("multiple_choice");
    if (binaryChoice.test(text)) styles.add("true_false");
  }
  return [...styles];
}

export function excludedChoiceClause(text: string) {
  return clauses(text).find(clause => {
    const folded = foldSourceText(clause);
    return !teaching.test(folded) && negative.test(folded) && choice(folded);
  });
}
