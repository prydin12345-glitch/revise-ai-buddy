import { countValue } from "./profile-assessment-facts.ts";
import { foldSourceText } from "./source-text-match.ts";
import { scopeDocumentQualification } from "./profile-document-index.ts";
import type { AssessmentRule } from "./paper-contract-types.ts";
import type { TemplateIdentity } from "./profile-template.ts";

const numberWords = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const number = `(?:${numberWords.join("|")}|\\d{1,2})`;
const question = "(?:questions?|essays?(?:\\s+questions?)?|alternatives?|options?)";
const fromPool = new RegExp(
  `\\b(${number})(?:\\s+(${question}))?\\s+(?:from|out of|of)\\s+(?:(?:the|following|available)\\s+){0,2}(${number})(?:\\s+(${question}))?\\b`, "g",
);
const poolThenAnswer = new RegExp(
  `\\b(${number})\\s+${question}\\s+[^.!?]{0,90}?\\b(?:answer|choose|select)\\s+(${number})\\b`, "g",
);
const listedPool = new RegExp(
  `\\b(?:answer|choose|select)\\s+(?:any\\s+)?(${number})(?:\\s+${question})?\\s+(?:from|of)\\s+questions\\s+(\\d{1,2}(?:\\s*(?:,\\s*(?:and|or)?|and|or)\\s*\\d{1,2})+)`, "g",
);
const eachMarks = new RegExp(
  `\\beach\\s+${question}(?: in this section)?\\s+(?:is worth|carries|has|is allocated)\\s+(\\d{1,2})\\s+marks?\\b|\\b(\\d{1,2})\\s+marks?\\s+(?:per|for each)\\s+${question}\\b`, "g",
);
const namedSection = /(?:^|\n)[ \t]*(?:[•●][ \t]*)?(?:(?:in|there (?:is|will be) a compulsory question in)[ \t]+)?(section|sección|part|partie|parte)[ \t]+([a-z]|\d{1,2})\b/gi;
const nextAssessment = /\n[ \t]*(?:paper|unit|component)[ \t]+\d{1,2}[a-z]?\b/i;
const explicitExtracts = new RegExp(
  `\\b(${number})\\s+(?:(?:short |written |historical |primary |secondary |source )?extracts?|(?:written |primary |secondary )?sources?)\\s+(?:(?:will|shall|must) be (?:provided|given|supplied|set for evaluation)|are (?:provided|given|supplied))\\b`, "g",
);
const negatedChoice = /\b(?:(?:do|does|did|must|should|may|can|could|will|shall)\s+not|don't|doesn't|mustn't|shouldn't|can't|cannot|never|not\s+(?:allowed|permitted)\s+to)(?:\s+[\w'-]+){0,4}\s+(?:answer|choose|select|attempt)\b/;
const conditionalChoice = new RegExp(`\\b(?:(?:not|up to|at most|at least|no more than|no fewer than)\\s+${number}|except|unless|excluding|subject to)\\b`);

const count = (s: string) => /^\d+$/.test(s) ? Number(s) : numberWords.indexOf(s) + 1;

export interface VerifiedChoiceSection {
  section: string;
  answerCount: number;
  groupCount: number;
  marksPerGroup: number;
}

export interface WrittenExtractSection {
  section: string;
  passageCount: number;
}

interface ChoicePassage {
  section: string;
  text: string;
  ambiguous: boolean;
  answerCount?: number;
  groupCount?: number;
  rule: VerifiedChoiceSection | null;
}

export interface CompulsorySourceSection {
  section: string;
  marks: number;
  allQuestions?: true;
}

/** A model may mislabel a supported written stimulus as a conflict. Only
 * discard complete notes whose stated rules are all verified. */
export function isVerifiedWrittenStimulusNote(
  note: string,
  extracts: WrittenExtractSection[],
  compulsory: CompulsorySourceSection[],
): boolean {
  const stimulusSection = "((?:section|part) (?:[a-z]|\\d{1,2}))";
  const stimulusLabel = "(?:mandatory|compulsory) (?:written )?(?:stimulus|extract) section";
  const stimulusExtractCount = "(" + number + ") (?:written |historical |source )?extracts?";
  const stimulusMarks = "(?: \\((\\d{1,2}) marks?\\))?";
  const stimulusNote = new RegExp(
    "^" + stimulusSection + " is a " + stimulusLabel + " (?:requiring|with) " + stimulusExtractCount + stimulusMarks + "\\.?$",
  );
  const compulsoryStimulusNote = new RegExp(
    "^" + stimulusLabel + ": " + stimulusSection + " contains (?:one|a|1) compulsory question" +
    "(?: linked to historical interpretations)? (?:where|and) " + stimulusExtractCount + " will be provided" + stimulusMarks + "\\.?$",
  );
  const text = foldSourceText(note);
  const compulsoryMatch = text.match(compulsoryStimulusNote);
  const match = compulsoryMatch ?? text.match(stimulusNote);
  if (!match) return false;
  const [, heading, extractCount, marks] = match;
  const section = sourceSectionName(heading);
  if (!extracts.some(rule => rule.section === section && rule.passageCount === count(extractCount))) return false;
  if (!compulsoryMatch && marks === undefined) return true;
  return compulsory.some(rule => rule.section === section && (marks === undefined || rule.marks === Number(marks)));
}

function sectionPassages(text: string, limit = 650) {
  const anchors = [...text.matchAll(namedSection)];
  return anchors.map((anchor, i) => ({
    section: `${anchor[1].toLowerCase().startsWith("part") ? "Part" : "Section"} ${anchor[2].toUpperCase()}`,
    text: text.slice(anchor.index, Math.min(anchors[i + 1]?.index ?? text.length, anchor.index + limit)).split(nextAssessment)[0].trim(),
  }));
}

// An older citation may retain more than one assessment block. Keep the
// selected qualification and numbered assessment, including its parent when
// the saved component identifies an option (e.g. 1A under Component 1).
export function assessmentBlocks(source: string, identity: TemplateIdentity) {
  const scope = scopeDocumentQualification([source], identity.qualification, identity.course);
  if (scope.ambiguous) return [];
  const component = identity.component.match(/(?:^|\/|(?:component|paper|unit)\s+)0*(\d{1,2})([a-z]?)\b/i);
  return scope.fragments.flatMap(({ text }) => {
    const headings = [...text.matchAll(/^[ \t]*(?:\d+(?:\.\d+)*[.)]?[ \t]+)?(?:component|paper|unit)[ \t]+0*(\d{1,2})([a-z]?)\b/gim)];
    if (!headings.length) return [text];
    return headings.flatMap((heading, i) => {
      if (!component || component[1] !== heading[1] || (heading[2] && heading[2].toLowerCase() !== component[2].toLowerCase())) return [];
      const block = text.slice(heading.index, headings[i + 1]?.index);
      // A flattened comparison row has no reliable assignment of its clauses.
      return /\b(?:component|paper|unit)\s+\d/.test(foldSourceText(block.slice(heading[0].length))) ? [] : [block];
    });
  });
}

const interpretations = /\b(?:evaluate|assess|judge) (?:the )?(?:(?:views|arguments|interpretations) of historians|historians' (?:views|arguments|interpretations)|historical interpretations|how convincing (?:the |these )?(?:arguments|interpretations))\b/;
const utility = /\b(?:evaluate|assess|judge) (?:the )?(?:(?:value|utility|usefulness) of |how useful )(?:(?:the|these|three|two|primary|written|contemporary|historical|supplied|provided|\d+) ){0,4}(?:sources?|extracts?)\b/;
const yearMinimum = /\b(?:(?:each|every) (?:essay|question)|essays|questions)\b[^.!?;]{0,180}?\b(?:cover(?:s|ing)?|span(?:s|ning)?) (?:(?:a )?period of )?(?:(?:a )?minimum (?:period )?of|at least) (\d{1,4}) years?\b/g;
const eventExclusion = /\b(?:questions?|essays?)\b[^.!?;]{0,120}\b(?:single|specific|individual|particular) events?,? (?:will not be set|are prohibited|are not permitted)\b|\b(?:questions?|essays?) (?:must|will) not (?:focus on|be (?:focused on|limited to|confined to|set on)) (?:a |one )?(?:single|specific|individual|particular) events?\b/;

/** Only literal assessment instructions can establish a skill or time span.
 * Return every value so inconsistent requirements cannot be settled by order. */
export function sourceAssessmentRulePassages(source: string, identity: TemplateIdentity) {
  if (!/\b(?:section|part)\s+[a-z0-9]/i.test(source)) return [];
  const blocks = assessmentBlocks(source, identity)
    .flatMap(block => block.split(/(?<=[.!?;])[ \t]+(?=(?:section|part)\s+(?:[a-z]|\d{1,2})\b)/i));
  return blocks.flatMap(block => sectionPassages(block, 1000)).flatMap(passage => {
    const rules: AssessmentRule[] = [];
    for (const clause of foldSourceText(passage.text).split(/[.!?;]+/)) {
      if (/\b(?:may|might|could|can|optional|if|unless|except|example|instead of|rather than|either|or|one of|some|only one|teaching|taught|study programme)\b/.test(clause)) continue;
      if (eventExclusion.test(clause)) rules.push({ excludeSingleEvent: true });
      if (/\b(?:no|not|never|without|cannot|needn't|mustn't)\b/.test(clause)) continue;
      if (interpretations.test(clause)) rules.push({ taskFamily: "interpretation_evaluation" });
      if (utility.test(clause)) rules.push({ taskFamily: "source_utility" });
      for (const match of clause.matchAll(yearMinimum)) {
        if (Number(match[1]) > 0) rules.push({ minimumYears: Number(match[1]) });
      }
    }
    return rules.length ? [{ ...passage, rules }] : [];
  });
}

/** Template headings may add a descriptive suffix to the literal section ID. */
export function sourceSectionName(title: string): string | null {
  const m = foldSourceText(title).match(/^(section|sección|part|partie|parte)\s+([a-z]|\d{1,2})\b/);
  return m ? `${m[1].startsWith("part") ? "Part" : "Section"} ${m[2].toUpperCase()}` : null;
}

// Bind the entire imperative to an explicit pool of questions. Do not
// treat choices of subparts, negative instructions or MCQs as whole groups.
const translatedPool = /(?:^|[.:;]\s*)(?:(?:répondre|répondez) à ([\p{L}\d]+) (?:des|sur (?:les )?)(?:\s*)([\p{L}\d]+) questions(?: suivantes)?|(?:responda|conteste|responder|contestar) (?:a )?([\p{L}\d]+) de las ([\p{L}\d]+) preguntas(?: siguientes)?)(?=\s*(?:[.:;]|\(|$))/gu;
export function hasSubpartChoice(text: string) {
  return /(?:responda|conteste|elija|escoja) (?:solo )?(?:a )?[\p{L}\d]+ de (?:los|las) [\p{L}\d]+ (?:apartados?|subpreguntas?)|(?:répondez|répondre) à [\p{L}\d]+ des [\p{L}\d]+ sous-questions?/u.test(foldSourceText(text));
}

function questionCounts(text: string) {
  const pairs = [
    ...[...text.matchAll(translatedPool)].map(([, a, b, c, d]) => [countValue(a ?? c), countValue(b ?? d)]),
    ...[...text.matchAll(fromPool)].flatMap(([, take, first, pool, last]) => first || last ? [[count(take), count(pool)]] : []),
    ...[...text.matchAll(poolThenAnswer)].map(([, pool, take]) => [count(take), count(pool)]),
    ...[...text.matchAll(listedPool)].flatMap(([, take, list]) => {
      const names = list.match(/\d+/g) ?? [];
      return new Set(names).size === names.length ? [[count(take), names.length]] : [];
    }),
  ];
  return new Map(pairs.filter(([take, pool]) => take > 0 && take < pool && pool <= 50).map(pair => [pair.join("/"), pair]));
}

function positiveChoiceText(text: string) {
  return text.split(/[.!?;]+/).filter(clause =>
    !negatedChoice.test(clause) && !conditionalChoice.test(clause)).join(". ");
}

// Match the whole instruction so qualifications and compound choices are
// never mistaken for a fixed pool. A following question-types row is separate.
function sectionInstruction(text: string) {
  return foldSourceText(text)
    .replace(/^(?:[•●]\s*)?(?:in )?(?:section|sección|part|partie|parte) (?:[a-z]|\d{1,2})\b\s*[:.-]?\s*/, "")
    .split(/ (?:[•●]\s*)?question types?\s*:/)[0].replace(/[.;]$/, "");
}

function eitherQuestions(text: string) {
  const row = sectionInstruction(text).match(/^(?:answer|choose|select) either (question \d{1,2}(?: or question \d{1,2})+)(?:\s*\(\s*(\d{1,2}) marks?\s*\))?$/);
  if (!row) return;
  const ids = row[1].match(/\d+/g)!.map(Number);
  if (ids.includes(0) || ids.length > 50 || new Set(ids).size !== ids.length) return;
  return { groupCount: ids.length, marksPerGroup: Number(row[2] ?? 0) };
}

export function hasQuestionChoiceCount(text: string): boolean {
  return questionCounts(positiveChoiceText(foldSourceText(text))).size > 0 ||
    !!eitherQuestions(text) || sectionPassages(text).some(passage => !!eitherQuestions(passage.text));
}

export function hasOptionalQuestionInstruction(text: string): boolean {
  const optionalExamSelection =
    /\b(?:choose|select|answer)\s+(?:(?:any|either|only|one|two|three|four|five|six|\d+)\s+){1,3}(?:of\s+)?(?:the\s+)?(?:following\s+)?(?:questions?|sections?)\b|\beither\s+(?:question|section)\s+[a-z0-9]+\s+or\s+(?:(?:question|section)\s+)?[a-z0-9]+\b|\banswer\s+question\s*\d+\s+or\s+(?:question\s*)?\d+\b|\banswer\s+all\s+questions[^.!?]{0,100}\band\s+(?:only\s+)?(?:one|two|three|\d+)\s+questions?\s+from\b|\b(?:except|excluding)\s+questions?\s*\d+/i;
  return optionalExamSelection.test(text) || hasQuestionChoiceCount(text);
}

/** Locate literal section spans; parse only a fixed count and an equal mark tariff. */
export function sourceChoicePassages(source: string): ChoicePassage[] {
  return sectionPassages(source).flatMap<ChoicePassage>(passage => {
    const either = eitherQuestions(passage.text);
    if (either) {
      const { groupCount, marksPerGroup } = either;
      const rule = marksPerGroup ? { section: passage.section, answerCount: 1, groupCount, marksPerGroup } : null;
      return [{ ...passage, answerCount: 1, groupCount, ambiguous: false, rule }];
    }
    const notes = positiveChoiceText(foldSourceText(passage.text));
    const counts = questionCounts(notes);
    if (!counts.size) return [];
    if (counts.size !== 1) return [{ ...passage, ambiguous: true, rule: null }];
    const [answerCount, groupCount] = counts.values().next().value!;
    const marks = (() => {
      const marks = new Set([
        ...[...notes.matchAll(/(?:chaque question (?:vaut|est notée sur)|cada pregunta (?:vale|se calificará sobre)) (\d{1,2}) (?:points?|puntos?)\b/g)].map(([, value]) => Number(value)),
        ...[...notes.matchAll(eachMarks)].map(([, before, after]) => Number(before ?? after)),
        ...[...notes.matchAll(/\b(\d{1,2})\s*[x×]\s*(\d{1,2})\s+marks?\b/g)]
          .filter(([, taken]) => Number(taken) === answerCount).map(([, , per]) => Number(per)),
      ]);
      if (answerCount === 1 && !marks.size) {
        // On a choose-one rule the parenthesised marks are what the single
        // chosen question is worth. A heading's other marks mean nothing here.
        const row = notes.match(/^(?:in )?(?:section|sección|part|partie|parte)\s+[a-z0-9]+[^.;]{0,125}\(\s*(?:calificación máxima:\s*)?(\d{1,2})\s+(?:marks?|puntos?|points?)\s*\)/);
        if (row) marks.add(Number(row[1]));
      }
      return marks;
    })();
    const marksPerGroup = marks.values().next().value;
    const rule: VerifiedChoiceSection | null = marks.size === 1 && marksPerGroup && marksPerGroup <= 99
      ? { section: passage.section, answerCount, groupCount, marksPerGroup } : null;
    return [{ ...passage, answerCount, groupCount, ambiguous: marks.size > 1, rule }];
  });
}

export function sourceWrittenExtractPassages(source: string) {
  return sectionPassages(source).flatMap(passage => {
    const notes = foldSourceText(passage.text);
    const counts = new Set([...notes.matchAll(explicitExtracts)].map(([, value]) => count(value)));
    const passageCount = counts.values().next().value;
    return counts.size === 1 && passageCount && passageCount <= 5 ? [{ ...passage, passageCount }] : [];
  });
}

export function sourceCompulsoryPassages(source: string) {
  return sectionPassages(source).flatMap<CompulsorySourceSection & { text: string }>(passage => {
    const all = sectionInstruction(passage.text).match(/^(?:answer all questions|répondez à toutes les questions|responda a todas las preguntas)\s*\(\s*(\d{1,3}) (?:marks?|points?|puntos?)\s*\)$/);
    if (all && Number(all[1]) > 0 && Number(all[1]) <= 300) {
      return [{ ...passage, marks: Number(all[1]), allQuestions: true }];
    }
    const notes = foldSourceText(passage.text);
    if (!/\b(?:one|a|1)\s+compulsory\s+question\b/.test(notes) || questionCounts(notes).size) return [];
    const marks = new Set([
      ...[...notes.matchAll(/\b(?:this |the )?question\s+(?:is worth|carries|has|is allocated)\s+(\d{1,2})\s+marks?\b/g)].map(([, value]) => Number(value)),
      ...[...notes.matchAll(/\(\s*(\d{1,2})\s+marks?\s*\)/g)].map(([, value]) => Number(value)),
    ]);
    const total = marks.values().next().value;
    return marks.size === 1 && total ? [{ ...passage, marks: total }] : [];
  });
}
