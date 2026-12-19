import type { ProfileEvidence } from "./profile-evidence.ts";
import type { PaperMode } from "./paper-contract-types.ts";
import { yearRanges } from "./assessment-rules.ts";
import { partNumber, usesBreadthRule } from "./profile-topic-balance.ts";
import { INDEXED_DOCUMENT_LIMITS, indexDocumentPages, parseAssessmentOptionHeading, type DocumentSelection } from "./profile-document-index.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";

interface PageSpan { page: number; text: string }
interface OptionSource {
  id: string;
  checksum: string;
  pages: PageSpan[];
  selection: DocumentSelection;
}
interface Heading { page: number; title: string; quote: string }

const division = /^(?:part|section|chapter|module|topic|theme|unit)\s+(?:\d{1,2}|[ivx]{1,5}|one|two|three|four|five|six|seven|eight|nine|ten)\s*[:.\u2013\u2014-]\s*\p{L}/iu;
const bullet = /^(?:[•●▪◦‣–-]\s+|[a-z]\)\s+)/u;
const furniture = /^(?:\d{1,3}\s+)?(?:visit for the most up-to-date specification|table of contents|assessment (?:overview|objectives)|(?:content|topics|overview)\s*$)/i;
const instructional = /^(?:this (?:option|section|part|topic)|(?:students?|learners?|candidates?)\s+(?:will|should|must|can|need)|(?:study|learn|understand|explain|describe|evaluate|calculate|demonstrate|identify|analyse|analyze|assess|compare|discuss)\b)/i;

function namedHeading(text: string) {
  return text.length <= 180 && /^\p{Lu}/u.test(text) && !/[.!?;:]$/.test(text) &&
    !instructional.test(text) && !furniture.test(text);
}

/** A short title with a list of content items is a stronger structure signal
 * than capitalization alone. Inquiry questions and running prose are not headings. */
function startsContentList(lines: string[], at: number) {
  let count = 0;
  for (let i = at; i < Math.min(lines.length, at + 5); i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (bullet.test(line)) {
      if (/\?\s*$/.test(line)) return false;
      if (++count === 2) return true;
    } else if (!count || division.test(line) || furniture.test(line) || /[.?!:]\s*$/.test(line)) return false;
  }
  return false;
}

function contentHeadings(spans: PageSpan[], optionHeadings: string[], datedOption: boolean) {
  const headings: Heading[] = [];
  const optionKeys = new Set(optionHeadings.map(foldSourceText));
  let pending: Heading | undefined;
  let previousPage: number | undefined;
  for (const span of spans) {
    if (previousPage !== undefined && span.page !== previousPage + 1) pending = undefined;
    const lines = span.text.split("\n");
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at].trim();
      if (!line || optionKeys.has(foldSourceText(line))) continue;
      let end = at;
      // Some title lines wrap immediately before their printed date range.
      const next = lines[at + 1]?.trim() ?? "";
      if (datedOption && line.endsWith(",") && /^(?:c\.?\s*)?\d/i.test(next) && yearRanges(next).length === 1) end++;
      // Preserve a qualification annotation broken across two physical lines.
      if (/\(\s*A[-\u2010-\u2015]?$/i.test(lines[end].trim()) && /^\s*level\s+only\)/i.test(lines[end + 1] ?? "")) end++;
      const quote = lines.slice(at, end + 1).join("\n").trim();
      const title = quote.replace(/([\p{L}][\u2010-\u2015-])[ \t]*\r?\n[ \t]*(?=\p{L})/gu, "$1").replace(/\s+/g, " ");
      if (!namedHeading(title)) continue;
      if (division.test(title)) {
        const heading = { page: span.page, title, quote };
        pending = undefined;
        if (startsContentList(lines, end + 1)) headings.push(heading);
        else pending = heading;
      } else if (startsContentList(lines, end + 1)) {
        const previous = lines[at - 1]?.trim();
        // A capitalised line immediately after an unfinished bullet can be
        // the rest of that bullet. Require a boundary before using it as a title.
        if (previous && bullet.test(previous) && !/[.!?]$/.test(previous) &&
          !(datedOption && yearRanges(title).length === 1)) continue;
        if (pending) headings.push(pending);
        pending = undefined;
        headings.push({ page: span.page, title, quote });
      }
      at = end;
    }
    previousPage = span.page;
  }
  const labels = new Set<string>();
  return headings.filter(heading => {
    const key = foldSourceText(heading.title);
    if (labels.has(key) || heading.quote.length > 200 || !sourceTextIncludes(heading.quote, heading.title)) return false;
    labels.add(key);
    return true;
  });
}

/** Supplement a partial read only when both labelled divisions are present in
 * the selected option and meet at a single explicit boundary. */
function missingDatedHeadings(headings: Heading[], evidence: ProfileEvidence) {
  const parts = headings.filter(heading => partNumber(heading.title));
  if (parts.length !== 2 || partNumber(parts[0].title) !== 1 || partNumber(parts[1].title) !== 2) return [];
  const [first, second] = parts.map(heading => yearRanges(heading.title));
  if (first.length !== 1 || second.length !== 1 || first[0].end !== second[0].start) return [];
  const key = (topic: string) => foldSourceText(topic).replace(/\s*\(a[- ]level only\)$/, "");
  const short = (title: string) => key(title).replace(/,\s*(?:c\.?\s*)?\d{3,4}\s*-\s*(?:c\.?\s*)?\d{2,4}$/, "");
  const known = new Map(evidence.facts.topics.map(topic => [key(topic), topic]));
  for (const topic of known.keys()) {
    const part = partNumber(topic);
    if (part && ![key(parts[part - 1].title), short(parts[part - 1].title)].includes(topic)) return [];
    if (headings.filter(h => short(h.title) === topic).length > 1) return [];
  }
  const start = headings.indexOf(parts[0]), change = headings.indexOf(parts[1]);
  return headings.flatMap((heading, index) => {
    const { title } = heading;
    if (index < start || known.has(key(title))) return [];
    const period = index < change ? first[0] : second[0];
    const dates = yearRanges(title);
    if (dates.length !== 1 || period.start > dates[0].start || dates[0].end > period.end) return [];
    // Retain the existing topic identity, recording the literal date suffix
    // as additional evidence only when the abbreviated heading is unique.
    const existing = known.get(short(title));
    if (!existing) return [heading];
    if (evidence.claims.some(c => c.field === "topics" && c.rule === "mandatory" && sourceTextIncludes(c.quote, title))) return [];
    return [{ ...heading, title: existing }];
  });
}

/** Recover names only for a confirmed, independently located option. The index
 * supplies exact selected-option slices, with qualification and sibling blocks
 * already removed. No topic can be sourced from shared assessment rules. */
export function recoverSelectedOptionTopics(evidence: ProfileEvidence, documents: OptionSource[], mode: PaperMode): ProfileEvidence {
  const supplement = evidence.facts.topics.length > 0;
  const breadth = mode === "full_mock" && usesBreadthRule(evidence.identity);
  if (supplement && !breadth) return evidence;
  if (!supplement && evidence.topicDetails?.length) return evidence;
  const candidates: Array<{ document: ProfileEvidence["documents"][number]; headings: Heading[] }> = [];
  for (const { id, checksum, pages, selection } of documents) {
    const selected = selection.optionHeadings?.filter(heading => heading.selected) ?? [];
    if (selected.length !== 1 || !pages.length) continue;
    if (breadth) {
      const code = parseAssessmentOptionHeading(selected[0].text)?.code;
      if (!code || !new RegExp("\\b" + code + "\\b", "i").test(evidence.identity.component)) continue;
    }
    const document = evidence.documents.find(source => source.id === id && source.checksum === checksum &&
      source.authority === "owner_supplied" && source.state === "active" &&
      ["specification", "institution_brief"].includes(source.kind));
    if (!document || new Set(pages.map(page => page.page)).size !== pages.length ||
      pages.some(({ page }) => !Number.isInteger(page) || page < 1 || page > INDEXED_DOCUMENT_LIMITS.maxPages)) continue;
    const texts = Array<string>(Math.max(...pages.map(page => page.page))).fill("");
    for (const page of pages) texts[page.page - 1] = page.text;
    const index = indexDocumentPages(texts, { ...selection, includeTopicContent: true });
    if (!index.coverage.complete || !index.optionContent?.length) continue;
    const headings = contentHeadings(index.optionContent, selected.map(heading => heading.text), breadth);
    if (headings.length) candidates.push({ document, headings });
  }
  if (!candidates.length) return evidence;
  const { document, headings: selectedHeadings } = candidates[0];
  const scope = (values: Heading[]) => values.map(value => foldSourceText(value.title)).sort().join("\n");
  if (candidates.some(candidate => scope(candidate.headings) !== scope(selectedHeadings))) return evidence;
  const headings = supplement ? missingDatedHeadings(selectedHeadings, evidence) : selectedHeadings;
  const topics = [...new Set([...evidence.facts.topics, ...headings.map(heading => heading.title)])];
  if (!headings.length || evidence.claims.length + headings.length > 60 ||
    topics.length > 400) return evidence;

  const locations = [...document.locations];
  const claims = [...evidence.claims];
  for (const heading of headings) {
    let location = locations.find(item => item.page === heading.page && item.text.includes(heading.quote));
    if (!location) {
      if (locations.length >= 40) return evidence;
      let id = `selected-option-topic-${locations.length + 1}`;
      while (locations.some(item => item.id === id)) id += "x";
      location = { id, page: heading.page, section: "Selected option subject content", text: heading.quote };
      locations.push(location);
    }
    claims.push({ field: "topics", documentId: document.id, locationId: location.id, quote: heading.quote, rule: "mandatory" });
  }
  return {
    ...evidence,
    facts: { ...evidence.facts, topics },
    documents: evidence.documents.map(source => source === document ? { ...source, locations } : source),
    claims,
  };
}
