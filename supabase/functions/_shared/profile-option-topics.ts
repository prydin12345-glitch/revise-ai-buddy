import type { ProfileEvidence } from "./profile-evidence.ts";
import { INDEXED_DOCUMENT_LIMITS, indexDocumentPages, type DocumentSelection } from "./profile-document-index.ts";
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

function contentHeadings(spans: PageSpan[], optionHeadings: string[]) {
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
      // Preserve a qualification annotation broken across two physical lines.
      if (/\(\s*A[-\u2010-\u2015]?$/i.test(line) && /^\s*level\s+only\)/i.test(lines[at + 1] ?? "")) end++;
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
        if (previous && bullet.test(previous) && !/[.!?]$/.test(previous)) continue;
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

/** Recover names only for a confirmed, independently located option. The index
 * supplies exact selected-option slices, with qualification and sibling blocks
 * already removed. No topic can be sourced from shared assessment rules. */
export function recoverSelectedOptionTopics(evidence: ProfileEvidence, documents: OptionSource[]): ProfileEvidence {
  if (evidence.facts.topics.length || evidence.topicDetails?.length) return evidence;
  const candidates: Array<{ document: ProfileEvidence["documents"][number]; headings: Heading[] }> = [];
  for (const { id, checksum, pages, selection } of documents) {
    const selected = selection.optionHeadings?.filter(heading => heading.selected) ?? [];
    if (selected.length !== 1 || !pages.length) continue;
    const document = evidence.documents.find(source => source.id === id && source.checksum === checksum &&
      source.authority === "owner_supplied" && source.state === "active" &&
      ["specification", "institution_brief"].includes(source.kind));
    if (!document || new Set(pages.map(page => page.page)).size !== pages.length ||
      pages.some(({ page }) => !Number.isInteger(page) || page < 1 || page > INDEXED_DOCUMENT_LIMITS.maxPages)) continue;
    const texts = Array<string>(Math.max(...pages.map(page => page.page))).fill("");
    for (const page of pages) texts[page.page - 1] = page.text;
    const index = indexDocumentPages(texts, { ...selection, includeTopicContent: true });
    if (!index.coverage.complete || !index.optionContent?.length) continue;
    const headings = contentHeadings(index.optionContent, selected.map(heading => heading.text));
    if (headings.length) candidates.push({ document, headings });
  }
  if (!candidates.length) return evidence;
  const { document, headings } = candidates[0];
  const scope = (values: Heading[]) => values.map(value => foldSourceText(value.title)).sort().join("\n");
  if (candidates.some(candidate => scope(candidate.headings) !== scope(headings)) ||
    evidence.claims.length + headings.length > 60) return evidence;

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
    facts: { ...evidence.facts, topics: headings.map(heading => heading.title) },
    documents: evidence.documents.map(source => source === document ? { ...source, locations } : source),
    claims,
  };
}
