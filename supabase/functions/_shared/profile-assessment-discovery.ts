import { timedSourceHeading } from "./profile-source-headings.ts";
import { canonical, checksum } from "./profile-template.ts";
import {
  INDEXED_DOCUMENT_LIMITS,
  parseAssessmentOptionHeading,
  scopeDocumentQualification,
  distinctPaperCodes,
  type AssessmentScopeResolution,
} from "./profile-document-index.ts";

export const ASSESSMENT_DISCOVERY_VERSION = 5;
export type SourceAssessmentKind =
  "paper" | "unit" | "component" | "assessment";
export interface AssessmentDiscoveryDocument {
  id: string;
  checksum: string;
  /** Text from each physical PDF page, in its original order. */
  pages: string[];
}
export interface AssessmentSourceReference {
  documentId: string;
  checksum: string;
  page: number;
  /** A literal excerpt, never a model-generated title or citation. */
  quote: string;
}
export interface DiscoveredAssessment {
  id: string;
  label: string;
  /** Stable matching value, separate from the presentation title. */
  canonicalComponent: string;
  componentCode?: string;
  /** Parent code printed in a course heading in the same source, not inferred
   * from an arbitrary manual component reference. */
  courseCode?: string;
  courseCodeReference?: AssessmentSourceReference;
  assessmentOption?: { parentComponent: string; headings: AssessmentSourceReference[] };
  nonExamAssessment?: true;
  kind: SourceAssessmentKind;
  qualification?: string;
  aliases: string[];
  references: AssessmentSourceReference[];
}
export interface AssessmentDiscoveryScope {
  qualification?: string;
  course?: string;
  organisation?: string;
  subject?: string;
  sourcePages?: number[];
}
export interface AssessmentDiscoveryResult {
  version: typeof ASSESSMENT_DISCOVERY_VERSION;
  candidates: DiscoveredAssessment[];
  warnings: string[];
  needsManualEntry: boolean;
  /** The source exposes conflicting labels/codes that must not be guessed. */
  ambiguous: boolean;
  optionHeadings?: Array<{ componentCode: string; reference: AssessmentSourceReference }>;
  scopeIssue?: { message: string; conflict?: true };
  resolution?: AssessmentScopeResolution;
}

/** Presentation aliases only: no fuzzy matching between different assessments. */
export function normaliseAssessmentAlias(value: string): string {
  return value
    .trim()
    .replace(/^[\s([\{]+|[\s)\]\}]+$/g, "")
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\b(paper|unit|component)\s*(\d)/g, "$1 $2")
    .replace(/\s+/g, " ");
}

const explicitComponentCode = /\b([A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2})\b/;
const componentCodeLine = /^(?:\*?\s*(?:paper|unit|component|assessment)\s+code\s*:\s*|\()?([A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2})\)?$/i;
const coverReferenceKind = /^(?:paper|unit|component|assessment|exam(?:ination)?)$/i;
const coverReferenceLabel = /\b(?:paper|unit|component|assessment|exam(?:ination)?)\s+(?:code|reference)\s*[:.]?\s*$/i;
const numberedHeading =
  /^(?:(?:\d+(?:\.\d+)*[.)]?)\s+)?(paper|unit|component)\s*(?:no\.?\s*)?([A-Za-z]?\d{1,3}[A-Za-z]{0,2})(?=$|\s|[:(\u2013\u2014-])\s*(.*)$/i;
const labelledAssessment =
  /^(assessment|examination|exam|test|component|unit)(?:\s+(?:title|name))?\s*[:\u2013\u2014-]\s*(.+)$/i;
const namedAssessment =
  /^(?:(?:final|mid[ -]?term|end.of.(?:term|course|year|module)|semester\s+\d+)\s+(?:assessment|examination|exam|test)|(?:oral|practical|written)\s+(?:examination|assessment)|practical endorsement|coursework|independent (?:investigation|research)|research investigation)\b/i;
const metadataLine =
  /^(?:what(?:'|\u2019)?s assessed|how (?:it(?:'|\u2019)?s|this is) assessed|assessment (?:overview|objectives|structure|information|criteria)|qualification at a glance|subject content|topics?|modules?|section\s|total\s|marks?\b|duration\b|time\b|calculator\b|answer\b|all questions\b|questions?\b|instructions?\b|first (?:teaching|assessment)|version\b|issue\b|page\b|contents?\b|\d+\s*(?:marks?|minutes?|hours?)\b)/i;
const instructionLine =
  /\b(?:ignore (?:all|previous|the)|system prompt|act as|return (?:json|only)|assistant:|award (?:a |the )?(?:star|approval))\b/i;
const assessmentContext =
  /\b(?:assessment (?:overview|structure|information)|qualification at a glance|written (?:exam|examination)|time allowed|\d+\s*marks|\d+\s*(?:minutes|hours))\b/i;
const genericNamedHeading =
  /^[\p{L}][\p{L}\p{N}\s,&'\u2019/()\u2013\u2014-]{2,140}$/u;

interface FoundAssessment {
  kind: SourceAssessmentKind;
  label: string;
  componentCode?: string;
  base?: string;
  qualification?: string;
  edition?: string;
  courseCode?: string;
  courseCodeReference?: AssessmentSourceReference;
  assessmentOption?: DiscoveredAssessment["assessmentOption"];
  nonExamAssessment?: true;
  references: AssessmentSourceReference[];
  aliases?: string[];
}
const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const titleCaseKind = (kind: string) =>
  kind[0].toUpperCase() + kind.slice(1).toLowerCase();
const literalReference = (
  document: AssessmentDiscoveryDocument,
  page: number,
  text: string,
): AssessmentSourceReference => ({
  documentId: document.id,
  checksum: document.checksum,
  page,
  quote: text.trim(),
});

function codeNear(
  lines: string[],
  index: number,
): { code?: string; line?: string } {
  const current = lines[index].match(explicitComponentCode);
  if (current) return { code: current[1], line: lines[index] };
  for (let offset = 1; offset <= 4; offset++) {
    const line = lines[index + offset]?.trim();
    if (line === undefined || numberedHeading.test(line) || labelledAssessment.test(line))
      break;
    const code = line.match(componentCodeLine);
    if (code) return { code: code[1], line: lines[index + offset] };
    // Only a short wrapped title or layout gap may separate a heading/code.
    if (line && !followingTitle(lines, index + offset - 1)) break;
  }
  const previous = lines[index - 1]?.trim();
  const previousCode = previous?.match(componentCodeLine);
  // A labelled code already belongs to the heading above it. It cannot also
  // verify the next paper or turn a nearby content/weighting line into a title.
  if (previousCode && !/code\s*:/i.test(previous!) &&
      !numberedHeading.test(lines[index].trim()) &&
      !labelledAssessment.test(lines[index].trim()))
    return { code: previousCode[1], line: lines[index - 1] };
  return {};
}

const codeListLine =
  /^(?:\*?\s*(?:paper|unit|component|assessment)\s+code\s*:\s*)?[A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2}(?:\s*(?:,|;|\bor\b|\band\b)\s*[A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2})+$/i;
/**
 * One paper can be entered under several codes that differ only in a final
 * letter, such as Foundation and Higher (1MA1/1F or 1MA1/1H). Each literal
 * code is a separate choice for the same heading; nothing is inferred.
 */
function variantCodes(lines: string[], index: number): { codes: string[]; line: string } | undefined {
  const read = (line: string) => [...new Set([...line.matchAll(new RegExp(explicitComponentCode.source, "g"))].map(match => match[1].toUpperCase()))];
  const own = read(lines[index]);
  if (own.length > 1) return distinctPaperCodes(own) === 1 ? { codes: own, line: lines[index] } : undefined;
  if (own.length) return undefined;
  for (let next = index + 1; next <= Math.min(index + 2, lines.length - 1); next++) {
    const line = lines[next].trim();
    if (!line) continue;
    if (!codeListLine.test(line)) return undefined;
    const codes = read(line);
    return distinctPaperCodes(codes) === 1 ? { codes, line: lines[next] } : undefined;
  }
  return undefined;
}

function coverReference(lines: string[]) {
  const header = lines.slice(0, 40).map((text, index) => ({ text: text.trim(), index })).filter(line => line.text);
  const headings = header.filter(({ text }) => numberedHeading.test(text) || labelledAssessment.test(text));
  if (headings.length !== 1) return undefined;
  const headingIndex = headings[0].index;
  const codes = [...new Set(header.flatMap(line =>
    [...line.text.matchAll(new RegExp(explicitComponentCode.source, "g"))].map(match => match[1].toUpperCase()),
  ))];
  if (codes.length !== 1) return undefined;
  for (let index = 0; index < header.length; index++) {
    const line = header[index].text;
    const match = line.match(explicitComponentCode);
    if (!match) continue;
    const before = line.slice(0, match.index).trim();
    const after = line.slice((match.index ?? 0) + match[0].length).trim();
    const previous = header[index - 1]?.text ?? "";
    const next = header[index + 1]?.text ?? "";
    if (coverReferenceLabel.test(before) || coverReferenceLabel.test(after))
      return { code: codes[0], headingIndex, lines: [line] };
    if (!before && !after && coverReferenceLabel.test(previous))
      return { code: codes[0], headingIndex, lines: [previous, line] };
    if (coverReferenceKind.test(after) && /^(?:code|reference)\s*[:.]?$/i.test(next))
      return { code: codes[0], headingIndex, lines: [line, next] };
  }
  return undefined;
}

function cleanHeadingTail(tail: string): string {
  const withoutCode = tail
    // "*Paper code: 1MA1/1F or 1MA1/1H" is a code label, never a title.
    .replace(/\*?\s*(?:paper|unit|component|assessment)\s+(?:code|reference)\s*:\s*[A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2}(?:\s*(?:,|;|\bor\b|\band\b)\s*[A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2})*\s*$/i, "")
    .replace(/\(\s*\*?\s*(?:paper|unit|component|assessment)\s+(?:code|reference)\s*:\s*[A-Za-z0-9]{3,12}\/\d{1,3}[A-Za-z]{0,2}\s*\)\s*$/i, "")
    .replace(explicitComponentCode, "")
    .replace(/\(\s*\)/g, "");
  const label = clean(
    withoutCode.replace(/^[\s:(\u2013\u2014-]+|[\s)\u2013\u2014-]+$/g, ""),
  // AO weighting tables repeat a title followed by several numeric ranges and
  // a percentage. Remove only that explicit column shape, never arbitrary
  // numbers or a legitimate year/range inside an assessment name.
  ).replace(/\s+(?:\d+(?:\.\d+)?\s*[-\u2010-\u2015]\s*\d+(?:\.\d+)?\s+){2,}\d+(?:\.\d+)?\s*%\s*$/, "");
  if (!label || metadataLine.test(label)) return "";
  // Flattened weighting tables contain "Paper 1  Paper 2" column headers
  // and "Paper 1  85  x1  85" rows. These are not alternative paper titles.
  if (numberedHeading.test(label) || /^\d+(?:[.,]\d+)?(?:\s|$)/.test(label))
    return "";
  // Sentences referring to a paper are not dropdown options.
  if (
    /^(?:and|or|is|are|will|may|must|can|should|includes?|covers?|assesses?|requires?|contains?|consists?|has|uses?|contributes?|accounts?|examines?|tests?)\b/i.test(
      label,
    )
  )
    return "";
  if (
    /[.!?]/.test(label) ||
    instructionLine.test(label) ||
    /^(?:please|complete|write|describe|explain|read|use|submit|ensure)\b/i.test(
      label,
    )
  )
    return "";
  return label.length <= 140 ? label : "";
}

function followingTitle(lines: string[], index: number, continuation = false): string {
  const next = (lines[index + 1]?.trim() ?? "").replace(/\s*\.$/, "");
  if (
    !next ||
    numberedHeading.test(next) ||
    labelledAssessment.test(next) ||
    metadataLine.test(next) ||
    /^(?:\*?\s*(?:paper|unit|component|assessment)\s+code\s*:|overview\b|\d+(?:\.\d+)?\s*%)/i.test(next) ||
    namedAssessment.test(next)
  )
    return "";
  if (
    explicitComponentCode.test(next) ||
    !genericNamedHeading.test(next) ||
    instructionLine.test(next)
  )
    return "";
  // A neighbouring paragraph cannot silently become an assessment name.
  if (
    next.split(/\s+/).length > 12 ||
    /\b(?:students?|learners?|candidates?|you|they|this|these|must|should|will|may|can)\b/i.test(
      next,
    )
  )
    return "";
  const joinedByAnd = continuation ? next.match(/^and\s+(.+)$/) : null;
  return joinedByAnd && cleanHeadingTail(joinedByAnd[1]) ? next : cleanHeadingTail(next);
}

function wrappedTitle(lines: string[], index: number, tail: string): string {
  const next = followingTitle(lines, index, true);
  // A continuation starts in lower case; a capitalised neighbouring heading
  // cannot silently become part of this title. Paragraphs/instructions are
  // already excluded by followingTitle. Bound this to one literal line.
  if (!tail || !next || !/^[\p{Ll}]/u.test(next) || next.split(/\s+/).length > 8)
    return tail;
  const joined = `${tail} ${next}`;
  return joined.length <= 140 && !metadataLine.test(next) ? joined : tail;
}

function collectPage(
  document: AssessmentDiscoveryDocument,
  page: number,
  text: string,
): FoundAssessment[] {
  const lines = text.split(/\n/),
    found: FoundAssessment[] = [];
  const contentsStart = lines.findIndex(line => /^(?:table of )?contents$/i.test(line.trim()));
  const cover = page === 1 ? coverReference(lines) : undefined;
  for (let index = 0; index < lines.length; index++) {
    const original = lines[index].trim(),
      // Only strip a separate printed page column in a contents listing.
      line = clean(contentsStart >= 0 && index > contentsStart ? original.replace(/[ \t]{2,}\d{1,3}$/, "") : original);
    if (!line || line.length > 240 || instructionLine.test(line) || componentCodeLine.test(line)) continue;
    const numbered = line.match(numberedHeading);
    const near = codeNear(lines, index);
    const covering = cover?.headingIndex === index ? cover : undefined;
    if (numbered) {
      if (/^\s*\([^)]*\)\s+(?:paper|unit|component)\s*\d+\s*\(/i.test(numbered[3])) continue;
      const kind = numbered[1].toLowerCase() as SourceAssessmentKind;
      const base = `${titleCaseKind(kind)} ${numbered[2]}`;
      const rawTail = numbered[3];
      const cleanedTail = cleanHeadingTail(rawTail);
      const tail = wrappedTitle(lines, index, cleanedTail);
      // Bare headings are useful; running references such as "Paper 1 is..."
      // and optional instructions such as "Paper 1 or Paper 2" are not.
      if (
        rawTail &&
        !tail &&
        !explicitComponentCode.test(rawTail) &&
        !/^[\s:(\u2013\u2014-]*(?:what(?:'|\u2019)?s assessed|how it(?:'|\u2019)?s assessed)/i.test(
          rawTail,
        )
      )
        continue;
      const extraTitle = tail || (!rawTail ? followingTitle(lines, index) : "");
      const references = [literalReference(document, page, original)];
      if (extraTitle && !tail)
        references.push(literalReference(document, page, lines[index + 1]));
      if (tail !== cleanedTail)
        references.push(literalReference(document, page, lines[index + 1]));
      if (near.line && near.line.trim() !== original)
        references.push(literalReference(document, page, near.line));
      if (!near.code && covering)
        references.push(...covering.lines.map(text => literalReference(document, page, text)));
      const code = near.code ?? covering?.code;
      const variants = variantCodes(lines, index);
      if (variants) {
        const variantReferences = [literalReference(document, page, original)];
        if (variants.line.trim() !== original)
          variantReferences.push(literalReference(document, page, variants.line));
        for (const variant of variants.codes)
          found.push({
            kind,
            base,
            label: extraTitle ? `${base} — ${extraTitle}` : base,
            componentCode: variant,
            aliases: [`${base}${cleanedTail ? ` — ${cleanedTail}` : ""}`],
            references: [...variantReferences],
          });
        continue;
      }
      found.push({
        kind,
        base,
        label: extraTitle ? `${base} — ${extraTitle}` : base,
        ...(code ? { componentCode: code } : {}),
        aliases: [...new Set([line, `${base}${cleanedTail ? ` — ${cleanedTail}` : ""}`])],
        references,
      });
      continue;
    }
    const labelled = line.match(labelledAssessment);
    if (labelled) {
      const name = cleanHeadingTail(labelled[2]);
      if (!name || name.length > 180) continue;
      const references = [literalReference(document, page, original)];
      if (near.line && near.line.trim() !== original)
        references.push(literalReference(document, page, near.line));
      if (!near.code && covering)
        references.push(...covering.lines.map(text => literalReference(document, page, text)));
      const code = near.code ?? covering?.code;
      const kind = /^(?:component|unit)$/i.test(labelled[1])
        ? (labelled[1].toLowerCase() as SourceAssessmentKind)
        : "assessment";
      found.push({
        kind,
        label: name,
        ...(code ? { componentCode: code } : {}),
        references,
      });
      continue;
    }
    const named = line.match(namedAssessment);
    const context = lines.slice(Math.max(0, index - 3), index + 5).join("\n");
    if (named) {
      const rawTail = line.slice(named[0].length);
      const tail = cleanHeadingTail(rawTail);
      if (
        rawTail.trim() &&
        !tail &&
        !explicitComponentCode.test(rawTail) &&
        !metadataLine.test(rawTail.replace(/^[\s:(\u2013\u2014-]+/, ""))
      )
        continue;
      const name = tail ? `${clean(named[0])} — ${tail}` : clean(named[0]);
      const references = [literalReference(document, page, original)];
      if (near.line && near.line.trim() !== original)
        references.push(literalReference(document, page, near.line));
      found.push({
        kind: "assessment",
        label: name,
        ...(near.code ? { componentCode: near.code } : {}),
        references,
      });
      continue;
    }
    if (timedSourceHeading(lines, index)) {
      found.push({
        kind: "assessment",
        label: line,
        references: [literalReference(document, page, original)],
      });
      continue;
    }
    // Named components without "Paper" must have a literal component code or
    // explicit assessment context, rather than merely being a topic heading.
    const name = cleanHeadingTail(line);
    const nameWithoutCode = clean(
      line.replace(explicitComponentCode, "").replace(/\(\s*\)/g, ""),
    );
    const knownNamedAssessment =
      /^(?:breadth (?:in|of)|depth (?:in|of)|unified)\s+[\p{L}\s]+$/iu.test(
        nameWithoutCode,
      );
    if (
      (!near.code &&
        !(knownNamedAssessment && assessmentContext.test(context))) ||
      !name ||
      !genericNamedHeading.test(name) ||
      metadataLine.test(name)
    )
      continue;
    const references = [literalReference(document, page, original)];
    if (near.line && near.line.trim() !== original)
      references.push(literalReference(document, page, near.line));
    found.push({
      kind: "component",
      label: name,
      ...(near.code ? { componentCode: near.code } : {}),
      references,
    });
  }
  return found;
}

function mergeReferences(
  target: AssessmentSourceReference[],
  additions: AssessmentSourceReference[],
) {
  for (const reference of additions)
    if (
      !target.some((existing) => canonical(existing) === canonical(reference))
    )
      target.push(reference);
  target.sort(
    (a, b) =>
      a.checksum.localeCompare(b.checksum) ||
      a.page - b.page ||
      a.quote.localeCompare(b.quote),
  );
  // Repeated running headers can appear hundreds of times. These are citations
  // for dropdown identity only; no assessment rules are truncated here.
  const codeReferences = target.filter(reference => explicitComponentCode.test(reference.quote)).slice(-3);
  target.splice(8);
  // A late appendix may be the only literal code evidence. Never discard that
  // evidence while retaining the inferred heading/code association.
  for (const reference of codeReferences)
    if (!target.includes(reference)) {
      let replace = target.length - 1;
      while (replace >= 0 && codeReferences.includes(target[replace])) replace--;
      if (replace >= 0) target[replace] = reference;
    }
  target.sort((a, b) => a.checksum.localeCompare(b.checksum) || a.page - b.page || a.quote.localeCompare(b.quote));
}

function mergeAssessment(target: FoundAssessment, other: FoundAssessment) {
  mergeReferences(target.references, other.references);
  if (target.assessmentOption && other.assessmentOption)
    mergeReferences(target.assessmentOption.headings, other.assessmentOption.headings);
  target.aliases = [...new Set([
    ...(target.aliases ?? []), target.label,
    ...(other.aliases ?? []), other.label,
  ])].sort();
}

/** Exact source aliases only. A shared bare paper name cannot select between
 * distinct components, qualifications or conflicting source titles. */
export function resolveSourceAssessment(
  candidates: readonly DiscoveredAssessment[],
  value: string,
): DiscoveredAssessment | null {
  const key = normaliseAssessmentAlias(value);
  if (!key) return null;
  const exactId = candidates.find(candidate => candidate.id === value);
  if (exactId) return exactId;
  const matches = candidates.filter(candidate =>
    [candidate.componentCode, candidate.canonicalComponent, candidate.label, ...candidate.aliases]
      .some(alias => alias && normaliseAssessmentAlias(alias) === key),
  );
  if (matches.length) return matches.length === 1 ? matches[0] : null;
  const codes = [...value.matchAll(new RegExp(explicitComponentCode.source, "g"))];
  if (codes.length !== 1) return null;
  const title = normaliseAssessmentAlias(value.replace(codes[0][0], "").replace(/\(\s*\)/g, ""));
  const combined = candidates.filter(candidate =>
    candidate.componentCode?.toLowerCase() === codes[0][1].toLowerCase() &&
    [candidate.label, ...candidate.aliases].some(alias => normaliseAssessmentAlias(alias) === title));
  return combined.length === 1 ? combined[0] : null;
}

const sameScope = (a: FoundAssessment, b: FoundAssessment) =>
  a.qualification === b.qualification && a.edition === b.edition &&
  (!a.courseCode || !b.courseCode || a.courseCode === b.courseCode);

function sourceEdition(pages: string[]): string | undefined {
  for (const page of pages)
    for (const line of page.split("\n")) {
      const edition = clean(line).match(/^(?:Specification\s*[-\u2010-\u2015:]\s*)?((?:Issue|Version)\s+\d[\w.\s,\u2010-\u2015-]*?)(?:\s*©.*)?$/i);
      if (edition) return normaliseAssessmentAlias(edition[1]);
    }
  return undefined;
}

function sourceCourseCode(
  assessment: FoundAssessment,
  documents: AssessmentDiscoveryDocument[],
): { courseCode: string; courseCodeReference: AssessmentSourceReference } | undefined {
  const prefix = assessment.componentCode?.match(/^([A-Za-z0-9]{3,12})\/\d{1,3}[A-Za-z]{0,2}$/)?.[1];
  if (!prefix) return;
  const code = prefix.toUpperCase();
  const declared = new RegExp(`(?:\\(\\s*${code}\\s*\\)|\\b(?:course|specification|subject|qualification)\\s+(?:code|number)\\s*:\\s*${code}\\b)`, "i");
  for (const document of documents) {
    if (!assessment.references.some(reference => reference.checksum === document.checksum)) continue;
    for (const [index, page] of document.pages.entries())
      for (const line of page.split("\n")) {
        if (line.length > 240 || instructionLine.test(line) ||
          !/\b(?:GCE|GCSE|A[\s\u2010-\u2015-]*level|AS|qualification|specification|course|subject)\b/i.test(line) ||
          !declared.test(line)) continue;
        return { courseCode: code, courseCodeReference: literalReference(document, index + 1, line) };
      }
  }
}

const optionsOverview = /^(?:\d+(?:\.\d+)*\s+)?(?:(?:specification|qualification|course) at a glance|assessment (?:overview|structure|options))$/i;
const qualificationSection = /^(?:\d+(?:\.\d+)*\s+)?(?:AS|A[- ]level)\s*$/i;
const optionPage = /\s*\(pages?\s+(\d{1,3})\)\s*$/i;
const levelOnly = /\s*\((A\s*[-–]?\s*level|AS)\s+only\)\s*$/i;
const levelKey = (value: string) => /^(?:A(?:\s*[-–]\s*|\s*)level|advanced level)$/i.test(value.trim()) ? "A-level" :
  /^AS(?:[ -]?level)?$/i.test(value.trim()) ? "AS" : undefined;
const optionTitleKey = (value: string) => normaliseAssessmentAlias(clean(value).replace(levelOnly, ""))
  .replace(/(\d)\s*-\s*(?=c?\d)/gi, "$1-");
const datedOptionTitle = /^(.*?)\b((?:c\.?)?\d{3,4})\s*-\s*(?:c\.?)?(\d{3,4})$/i;

/** Some specification covers print the qualification, subject and (code)
 * on separate lines. Require the complete title at the top of this source. */
function splitCoverCourse(document: AssessmentDiscoveryDocument, scope: AssessmentDiscoveryScope) {
  const qualification = levelKey(scope.qualification ?? "");
  if (!qualification || !scope.subject?.trim()) return;
  const heading = document.pages[0].trimStart().match(
    /^([^\n]{1,40})\n\s{0,20}([^\n]{1,120})\n\s{0,20}\([ \t]*([A-Z0-9]{4,12})[ \t]*\)[^\S\n]*(?=\n|$)/i,
  );
  if (!heading || levelKey(clean(heading[1]).replace(/[\u2010-\u2015]/g, "-")) !== qualification ||
      clean(heading[2]).toLowerCase() !== clean(scope.subject).toLowerCase()) return;
  const courseCode = heading[3].toUpperCase();
  if (!/\d/.test(courseCode) || /^(19|20)\d{2}$/.test(courseCode)) return;

  // A single cover cannot assign uncoded rows in a multi-course source.
  for (const page of document.pages) {
    for (const line of page.split("\n")) {
      const text = line.trim();
      const other = text.match(/^(?:(?:AS|A[ -]?level)\b.{0,100})?\(\s*([A-Z0-9]{3,12})\s*\)$/i)?.[1] ??
        text.match(/^(?:course|qualification|specification)\s+code\s*:\s*([A-Z0-9]{3,12})$/i)?.[1] ??
        ((numberedHeading.test(text) || componentCodeLine.test(text)) ? text.match(explicitComponentCode)?.[1].split("/")[0] : undefined);
      if (other && /\d/.test(other) && other.toUpperCase() !== courseCode) return;
    }
  }
  return { courseCode, courseCodeReference: literalReference(document, 1, heading[0]) };
}

function declaredOptionCourse(document: AssessmentDiscoveryDocument, qualification: string | undefined) {
  if (!qualification) return;
  const declarations = new Map<string, AssessmentSourceReference>();
  document.pages.slice(0, 4).forEach((page, index) => {
    for (const line of page.split("\n")) {
      const match = line.trim().match(/^(AS(?:[ -]level)?|A[ -]level)\s*\(\s*([A-Z0-9]{3,12})\s*\)$/i);
      if (match && levelKey(match[1]) === qualification && /\d/.test(match[2]))
        declarations.set(match[2].toUpperCase(), literalReference(document, index + 1, line));
    }
  });
  if (declarations.size === 1) {
    const [courseCode, courseCodeReference] = declarations.entries().next().value!;
    return { courseCode, courseCodeReference };
  }
}

function numberedSourcePages(pages: string[]) {
  const printed = new Map<number, number[]>();
  pages.forEach((page, index) => {
    const text = page.trimEnd();
    const last = text.slice(text.lastIndexOf("\n") + 1).trim();
    const mark = last.match(/^(\d{1,3})(?:\s{2,}\S.*)?$/)?.[1] ?? last.match(/\s{2,}(\d{1,3})$/)?.[1];
    if (mark) printed.set(Number(mark), [...(printed.get(Number(mark)) ?? []), index + 1]);
  });
  return printed;
}

function readOptionHeading(document: AssessmentDiscoveryDocument, page: number, code: string, title: string) {
  const target = optionTitleKey(title);
  const lines = document.pages[page - 1].split("\n");
  const matches = lines.flatMap((line, index) => {
    const heading = parseAssessmentOptionHeading(line);
    if (heading?.code !== code) return [];
    for (let end = index; end < Math.min(index + 3, lines.length); end++) {
      const candidate = [heading.title, ...lines.slice(index + 1, end + 1)].join(" ");
      if (optionTitleKey(candidate) === target) {
        return [lines.slice(index, end + 1).map(text => literalReference(document, page, text))];
      }
    }
    return [];
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function shorterAsTitle(
  document: AssessmentDiscoveryDocument,
  fragments: ReturnType<typeof scopeDocumentQualification>["fragments"],
  code: string,
  title: string,
) {
  const full = optionTitleKey(title).match(datedOptionTitle);
  if (!full) return;
  const variants = new Map<string, { title: string; reference: AssessmentSourceReference }>();
  for (const fragment of fragments) {
    if (fragment.qualification !== "AS") continue;
    for (const line of fragment.text.split("\n")) {
      const heading = parseAssessmentOptionHeading(line);
      if (heading?.code !== code) continue;
      const key = optionTitleKey(heading.title);
      const shorter = key.match(datedOptionTitle);
      if (shorter && shorter[1] === full[1] && shorter[2] === full[2] && Number(shorter[3]) < Number(full[3]))
        variants.set(key, { title: heading.title.trim(), reference: literalReference(document, fragment.page, line) });
    }
  }
  if (variants.size === 1) return variants.values().next().value;
}

function collectReferencedOptions(
  document: AssessmentDiscoveryDocument,
  fragments: ReturnType<typeof scopeDocumentQualification>["fragments"],
  qualification: string | undefined,
  sourcePages: number[] | undefined,
) {
  const level = levelKey(qualification ?? "");
  const course = declaredOptionCourse(document, level);
  const codes = new Set<string>();
  const selected: FoundAssessment[] = [];
  const parents = new Set<string>();
  const optionHeadings: NonNullable<AssessmentDiscoveryResult["optionHeadings"]> = [];
  const printed = numberedSourcePages(document.pages);
  let startPage = 0;
  let firstBody = Infinity;
  let parent: RegExpMatchArray | null = null;
  overview: for (const [pageIndex, text] of document.pages.entries()) {
    const page = pageIndex + 1;
    if (page >= firstBody || (startPage && page > startPage + 4)) break;
    const lines = text.split("\n");
    for (const [lineIndex, raw] of lines.entries()) {
      const line = raw.trim();
      if (!startPage && optionsOverview.test(line)) { startPage = page; continue; }
      if (!startPage) continue;
      if (qualificationSection.test(line)) break overview;
      const component = line.match(numberedHeading);
      if (component && /^\d{1,2}$/.test(component[2])) { parent = component; continue; }
      const row = parseAssessmentOptionHeading(line);
      if (!parent || !row || parent[2] !== row.code.slice(0, -1)) continue;
      const code = row.code;
      const parentComponent = `${titleCaseKind(parent[1])} ${parent[2]}`;
      const listLines = [raw];
      let title = row.title;
      for (let next = lineIndex + 1; !optionPage.test(title) && next < Math.min(lineIndex + 3, lines.length); next++) {
        const continuation = lines[next].trim();
        if (!continuation || parseAssessmentOptionHeading(continuation) || numberedHeading.test(continuation) || qualificationSection.test(continuation)) break;
        listLines.push(lines[next]);
        title += ` ${continuation}`;
      }
      const reference = title.match(optionPage);
      if (!reference) return;
      const printedPage = Number(reference[1]);
      const mapped = (printed.get(printedPage) ?? []).filter(physical => physical > page);
      // Front matter can shift the printed numbers. One footer or an exact
      // physical-page match can locate the body, but never proves its title.
      const bodyPage = mapped.length === 1 ? mapped[0]
        : !mapped.length && printedPage > page && printedPage <= document.pages.length ? printedPage : undefined;
      title = clean(title.replace(optionPage, ""));
      if (instructionLine.test(title) || codes.has(code) || codes.size >= 50) return;
      const body = bodyPage && readOptionHeading(document, bodyPage, code, title);
      // Do not open an option range if a listed sibling cannot be located.
      if (!body) return;
      firstBody = Math.min(firstBody, body[0].page);
      const only = title.match(levelOnly)?.[1];
      const restrictedLevel = only && levelKey(only);
      const fullTitle = title.replace(levelOnly, "").replace(/(\d[–-])\s+(?=c?\d)/gi, "$1");
      codes.add(code);
      optionHeadings.push({ componentCode: code, reference: body[0] });
      parents.add(parentComponent);
      if (restrictedLevel && restrictedLevel !== level) continue;
      if (sourcePages && !sourcePages.includes(page) && !sourcePages.includes(body[0].page)) continue;
      const shorter = level === "AS" ? shorterAsTitle(document, fragments, code, fullTitle) : undefined;
      selected.push({
        kind: parent[1].toLowerCase() as SourceAssessmentKind,
        label: `${code} ${shorter?.title ?? fullTitle}`,
        componentCode: code,
        ...(level ? { qualification: level } : {}),
        ...course,
        assessmentOption: { parentComponent, headings: [body[0]] },
        references: [...listLines.map(part => literalReference(document, page, part)), ...body,
          ...(shorter ? [shorter.reference] : [])],
        aliases: [`${titleCaseKind(parent[1])} ${code}`, ...(shorter ? [`${code} ${fullTitle}`] : [])],
      });
    }
  }
  if (codes.size < 2) return;
  const coursework = new Map<string, FoundAssessment>();
  for (const fragment of fragments) for (const line of fragment.text.split("\n")) {
    const match = line.trim().match(numberedHeading);
    const wording = match?.[3].match(/^(.*?)\s*[(\u2013\u2014-]\s*(?:non[- ]exam assessment|coursework)(?:\)|\s|$)/i);
    if (!match || !wording || !cleanHeadingTail(wording[1])) continue;
    const base = `${titleCaseKind(match[1])} ${match[2]}`;
    parents.add(base);
    const restriction = line.trim().match(levelOnly)?.[1];
    if (restriction && levelKey(restriction) !== level) continue;
    if (coursework.has(base)) continue;
    coursework.set(base, {
      label: `${base} — ${cleanHeadingTail(wording[1])}`,
      base,
      kind: match[1].toLowerCase() as SourceAssessmentKind,
      ...(level ? { qualification: level } : {}),
      ...course,
      nonExamAssessment: true,
      references: [literalReference(document, fragment.page, line)],
    });
  }
  return { options: [...selected, ...coursework.values()], parents, optionHeadings };
}

/**
 * Extracts choices from source text only. It neither verifies course identity
 * nor awards approval; callers bind the result to an owned request receipt and
 * still validate the chosen assessment before any draft or saved profile.
 */
export async function discoverSourceAssessments(
  documents: AssessmentDiscoveryDocument[],
  scope: AssessmentDiscoveryScope = {},
): Promise<AssessmentDiscoveryResult> {
  if (!documents.length || documents.length > 3)
    throw Error("Choose between one and three readable assessment sources.");
  const seen = new Set<string>();
  for (const document of documents) {
    if (
      !document.id ||
      document.id.length > 120 ||
      seen.has(document.id) ||
      !/^[a-f0-9]{64}$/.test(document.checksum)
    )
      throw Error("Invalid or duplicate source document.");
    seen.add(document.id);
    if (
      !document.pages.length ||
      document.pages.length > INDEXED_DOCUMENT_LIMITS.maxPages ||
      document.pages.some((page) => typeof page !== "string") ||
      document.pages.reduce((sum, page) => sum + page.length, 0) >
        INDEXED_DOCUMENT_LIMITS.maxCharacters
    )
      throw Error("The source exceeds the supported reading limits.");
  }
  const warnings: string[] = [];
  let qualificationAmbiguity = false;
  let resolution: AssessmentScopeResolution | undefined;
  let scopeIssue: AssessmentDiscoveryResult["scopeIssue"];
  const optionHeadings: NonNullable<AssessmentDiscoveryResult["optionHeadings"]> = [];
  const found = documents
    .flatMap((document) => {
      const edition = sourceEdition(document.pages);
      const scoped = scopeDocumentQualification(
        document.pages,
        scope.qualification,
        scope.course,
        scope.sourcePages,
      );
      if (scoped.excludedCourses?.length)
        warnings.push(
          "Some source components belong to a different course code and were not offered for this selection.",
        );
      if (scoped.ambiguous) {
        qualificationAmbiguity = true;
        resolution ??= scoped.resolution;
        if (scoped.reason) {
          warnings.push(scoped.reason);
          if (!scopeIssue || (scoped.conflict && !scopeIssue.conflict))
            scopeIssue = { message: scoped.reason, ...(scoped.conflict ? { conflict: true } : {}) };
        }
        // A known qualification must not receive choices from an unpartitioned
        // AS/A-level comparison table. The student can supply its assessment brief.
        if (scope.qualification?.trim()) return [];
      }
      const cover = !scoped.ambiguous && scoped.qualifications.length <= 1 && splitCoverCourse(document, scope);
      const verifiedOptions = !scoped.ambiguous ? collectReferencedOptions(document, scoped.fragments,
        scope.qualification || (scoped.qualifications.length === 1 ? scoped.qualifications[0] : undefined),
        scope.sourcePages,
      ) : undefined;
      if (verifiedOptions) optionHeadings.push(...verifiedOptions.optionHeadings);
      return [...scoped.fragments.flatMap((fragment) =>
        collectPage(document, fragment.page, fragment.text)
          .filter(assessment => !assessment.base || !verifiedOptions?.parents.has(assessment.base)).map(
          (assessment) => {
            if (edition) assessment.edition = edition;
            if (cover && (!assessment.componentCode || assessment.componentCode.toUpperCase().startsWith(cover.courseCode + "/")))
              Object.assign(assessment, cover);
            if (fragment.qualification)
              assessment.qualification = fragment.qualification;
            if (fragment.qualificationReference)
              mergeReferences(assessment.references, [
                literalReference(
                  document,
                  fragment.qualificationReference.page,
                  fragment.qualificationReference.text,
                ),
              ]);
            if (fragment.courseReference)
              mergeReferences(assessment.references, [
                literalReference(
                  document,
                  fragment.courseReference.page,
                  fragment.courseReference.text,
                ),
              ]);
            return assessment;
          },
        ),
      ), ...(verifiedOptions?.options.map(assessment => ({ ...assessment, edition })) ?? [])];
    })
    .filter((assessment) => {
      const course = scope.course?.trim();
      // Compare only an explicit supplied code, not a guessed qualification name.
      if (
        !course ||
        !/^[A-Za-z0-9]{3,12}$/.test(course) ||
        !/\d/.test(course)
      )
        return true;
      const declaredCourse = assessment.courseCode ?? assessment.componentCode?.match(explicitComponentCode)?.[1].split("/")[0];
      if (!declaredCourse) return true;
      const matches = declaredCourse.toLowerCase() === course.toLowerCase();
      if (!matches)
        warnings.push(
          "Some source components belong to a different course code and were not offered for this selection.",
        );
      return matches;
    });
  const groups = new Map<string, FoundAssessment>();
  for (const assessment of found) {
    const key = canonical({
      label: normaliseAssessmentAlias(assessment.label),
      code: assessment.componentCode?.toLowerCase() ?? "",
      kind: assessment.kind,
      qualification: assessment.qualification ?? "",
      edition: assessment.edition ?? "",
      ...(assessment.courseCode ? { course: assessment.courseCode } : {}),
      ...(assessment.nonExamAssessment ? { nonExamAssessment: true } : {}),
    });
    const existing = groups.get(key);
    if (existing) mergeAssessment(existing, assessment);
    else {
      const item = { ...assessment, references: [] };
      mergeReferences(item.references, assessment.references);
      groups.set(key, item);
    }
  }
  let values = [...groups.values()];
  // A coded appendix row ("Paper 1: CODE") and a named overview describe
  // one identity only when both its title and code are unique in that scope.
  // Require a shared source before attaching a code to an uncoded title.
  const absorbed = new Set<FoundAssessment>();
  for (const bare of values) {
    if (!bare.base || bare.label !== bare.base || !bare.componentCode) continue;
    const peers = values.filter(other => other !== bare && sameScope(other, bare) && other.base === bare.base);
    const titles = peers.filter(other => other.label !== other.base);
    if (new Set(titles.map(other => normaliseAssessmentAlias(other.label))).size !== 1 ||
        new Set([bare, ...peers].flatMap(other => other.componentCode ? [other.componentCode.toLowerCase()] : [])).size !== 1) continue;
    const target = titles.find(other => other.componentCode) ?? titles.find(other =>
      other.references.some(reference => bare.references.some(code => code.checksum === reference.checksum)));
    if (!target) continue;
    target.componentCode = bare.componentCode;
    mergeAssessment(target, bare);
    absorbed.add(bare);
  }
  values = values.filter(item => !absorbed.has(item));
  for (const item of values) {
    if (!item.base || item.label !== item.base || !item.componentCode) continue;
    const named = values.filter(
      (other) =>
        !other.base &&
        other.kind === "component" &&
        sameScope(other, item) &&
        other.componentCode?.toLowerCase() ===
          item.componentCode?.toLowerCase(),
    );
    if (named.length === 1) {
      item.label = `${item.base} — ${named[0].label}`;
      mergeAssessment(item, named[0]);
    }
  }
  // A short contents entry and its detailed heading refer to one option when
  // there is exactly one supported detailed/code-bearing identity for that base.
  const collapsed = values.filter((item) => {
    // A second file may repeat the same assessment without the course cover.
    if (!item.courseCode) {
      const declared = values.filter(other => other.courseCode && sameScope(other, item) &&
        other.kind === item.kind && other.componentCode === item.componentCode &&
        other.nonExamAssessment === item.nonExamAssessment &&
        normaliseAssessmentAlias(other.label) === normaliseAssessmentAlias(item.label));
      if (declared.length === 1) {
        mergeAssessment(declared[0], item);
        return false;
      }
    }
    if (!item.base && item.componentCode) {
      const numbered = values.find(
        (other) =>
          other.base &&
          sameScope(other, item) &&
          other.componentCode?.toLowerCase() ===
            item.componentCode?.toLowerCase() &&
          normaliseAssessmentAlias(other.label).endsWith(
            `- ${normaliseAssessmentAlias(item.label)}`,
          ),
      );
      if (numbered) {
        mergeAssessment(numbered, item);
        return false;
      }
    }
    // A title repeated without a code can join its uniquely coded identity;
    // different explicit codes are never collapsed because they share a title.
    if (!item.componentCode) {
      const coded = values.filter(other => other !== item && other.componentCode &&
        sameScope(other, item) && other.kind === item.kind &&
        normaliseAssessmentAlias(other.label) === normaliseAssessmentAlias(item.label));
      if (coded.length === 1) {
        mergeAssessment(coded[0], item);
        return false;
      }
    }
    if (!item.base || item.label !== item.base || item.componentCode) return true;
    const detailed = values.filter(
      (other) =>
        other !== item &&
        other.base === item.base &&
        sameScope(other, item) &&
        (other.label !== other.base || other.componentCode),
    );
    const identities = detailed.filter(other => other.componentCode || !detailed.some(coded =>
      coded.componentCode && sameScope(coded, other) &&
      normaliseAssessmentAlias(coded.label) === normaliseAssessmentAlias(other.label)));
    if (identities.length === 1) {
      mergeAssessment(identities[0], item);
      return false;
    }
    return true;
  });
  const ambiguity = new Map<string, Set<string>>();
  for (const assessment of collapsed) {
    const alias = normaliseAssessmentAlias(assessment.base ?? assessment.label);
    const keys = ambiguity.get(alias) ?? new Set<string>();
    keys.add(
      `${assessment.qualification ?? ""}:${assessment.edition ?? ""}:${assessment.courseCode ?? ""}:${assessment.componentCode?.toLowerCase() ?? ""}:${normaliseAssessmentAlias(assessment.label)}`,
    );
    ambiguity.set(alias, keys);
  }
  // Entry variants of one paper (Foundation/Higher codes under one literal
  // heading) are distinct, selectable choices, not conflicting versions.
  const entryVariants = (alias: string) => {
    const items = collapsed.filter(assessment =>
      normaliseAssessmentAlias(assessment.base ?? assessment.label) === alias);
    return items.every(item => item.componentCode) &&
      distinctPaperCodes(items.map(item => item.componentCode!)) === 1 &&
      new Set(items.map(item =>
        `${item.qualification ?? ""}:${item.edition ?? ""}:${item.courseCode ?? ""}:${normaliseAssessmentAlias(item.label)}`)).size === 1;
  };
  const ambiguous =
    qualificationAmbiguity ||
    [...ambiguity.entries()].some(([alias, keys]) => keys.size > 1 && !entryVariants(alias));
  if (ambiguous)
    warnings.push(
      "The sources list more than one version or component for the same assessment name. Check the matching course and source before choosing.",
    );
  if (ambiguous && !resolution)
    resolution = {
      field: "source",
      question:
        "Which PDF page shows the assessment overview for your selected course?",
    };
  if (collapsed.length > 50)
    return {
      version: ASSESSMENT_DISCOVERY_VERSION,
      candidates: [],
      warnings: [
        "The sources contain too many assessment choices to identify safely. Use the assessment overview or enter its exact name for checking.",
      ],
      needsManualEntry: true,
      ambiguous: true,
      ...(scopeIssue ? { scopeIssue } : {}),
    };
  const candidates = await Promise.all(
    collapsed.map(async (assessment): Promise<DiscoveredAssessment> => {
      const sameBase = assessment.base ? collapsed.filter(other =>
        other.base === assessment.base && other.qualification === assessment.qualification) : [];
      const canonicalComponent = assessment.componentCode ??
        (assessment.base && sameBase.length === 1 ? assessment.base : assessment.label);
      const sourceIdentity = {
        kind: assessment.kind,
        component: normaliseAssessmentAlias(canonicalComponent),
        code: assessment.componentCode?.toLowerCase() ?? "",
        // Preserve real conflicts sharing a code rather than making their IDs
        // collide. In the normal unique case, presentation titles are not IDs.
        ...(assessment.componentCode && collapsed.some(other => other !== assessment &&
          other.componentCode?.toLowerCase() === assessment.componentCode?.toLowerCase() &&
          other.qualification === assessment.qualification)
          ? { conflictingLabel: normaliseAssessmentAlias(assessment.label) } : {}),
        qualification: assessment.qualification ?? "",
        // Source checksums already pin the edition. A coded paper's identity
        // must survive blank/default course fields, subject aliases and local
        // versus server parsing of a cover's typography.
        ...(!assessment.componentCode ? { edition: assessment.edition ?? "" } : {}),
        sources: [
          ...new Set(
            assessment.references.map((reference) => reference.checksum),
          ),
        ].sort(),
      };
      const identity = assessment.componentCode ? sourceIdentity : {
        ...sourceIdentity,
        requestedQualification: scope.qualification?.trim().toLowerCase() ?? "",
        subject: scope.subject?.trim().toLowerCase() ?? "",
        course: scope.course?.trim().toLowerCase() ?? "",
        organisation: scope.organisation?.trim().toLowerCase() ?? "",
      };
      return {
        id: `source-assessment-${(await checksum(canonical(identity))).slice(0, 24)}`,
        label: assessment.label,
        canonicalComponent,
        ...(assessment.componentCode
          ? { componentCode: assessment.componentCode }
          : {}),
        ...(assessment.courseCode && assessment.courseCodeReference
          ? { courseCode: assessment.courseCode, courseCodeReference: assessment.courseCodeReference }
          : sourceCourseCode(assessment, documents)),
        kind: assessment.kind,
        ...(assessment.assessmentOption ? { assessmentOption: assessment.assessmentOption } : {}),
        ...(assessment.nonExamAssessment ? { nonExamAssessment: true } : {}),
        ...(assessment.qualification
          ? { qualification: assessment.qualification }
          : {}),
        aliases: [
          ...new Set([
            assessment.label,
            ...(assessment.aliases ?? []),
            ...(assessment.base ? [assessment.base] : []),
            ...(assessment.componentCode ? [assessment.componentCode] : []),
          ]),
        ].filter(alias => alias.length <= 180),
        references: assessment.references,
      };
    }),
  );
  if (!candidates.length && !scopeIssue?.conflict)
    warnings.push(
      "We could not find a clear assessment heading in these sources. Enter the exact assessment name from your brief so it can be checked.",
    );
  return {
    version: ASSESSMENT_DISCOVERY_VERSION,
    candidates,
    warnings: [...new Set(warnings)],
    needsManualEntry: !candidates.length,
    ambiguous,
    ...(optionHeadings.length ? { optionHeadings } : {}),
    ...(scopeIssue ? { scopeIssue } : {}),
    ...(resolution ? { resolution } : {}),
  };
}
