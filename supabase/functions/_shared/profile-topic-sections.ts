import type { ProfileEvidence } from "./profile-evidence.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";
import { scopeDocumentQualification } from "./profile-document-index.ts";

/**
 * Specifications often scope a paper as "Sections 1 - 5 and 6.1" and list the
 * actual topic names elsewhere in the same document. These helpers turn such
 * pointers into named topics using literal headings from the same upload, so
 * every expanded topic stays quote-backed.
 */
const REF_WORD =
  /^(?:(?:sections?|topics?|units?|modules?|chapters?|content|parts?)\s*)?/i;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const numberedTopic = /^(sections?|topics?|units?|modules?|chapters?|parts?)\s+(\d{1,2}(?:\.\d{1,2}){0,2})(.*)$/i;
const topicTitle = /^[ \t]*[:\u2013\u2014-][ \t]*(\p{L}.*)$/u;

function numberedTopicParts(text: string) {
  const match = text.trim().match(numberedTopic);
  if (!match) return null;
  const [, word, ref, suffix] = match;
  return { key: `${word.toLowerCase().replace(/s$/, "")} ${ref}`, suffix: suffix.trim() };
}

function bareTopicKey(text: string) {
  const parts = numberedTopicParts(text);
  return parts?.suffix === "" ? parts.key : null;
}

function numberedTopicHeading(text: string) {
  const parts = numberedTopicParts(text);
  const title = parts?.suffix.match(topicTitle)?.[1];
  return parts && title ? { key: parts.key, title: foldSourceText(title) } : null;
}

const stripTopicBullet = (line: string) => line.replace(/^\s*[●•▪◦]\s*/, "");

function verifiedNumberedName(evidence: ProfileEvidence, label: string, documentId?: string, page?: number) {
  const key = bareTopicKey(label);
  if (!key) return false;
  const topics = new Set(evidence.facts.topics.map(foldSourceText));
  const candidates = new Set(evidence.facts.topics.flatMap(topic => {
    const heading = numberedTopicHeading(topic);
    return heading?.key === key ? [heading.title] : [];
  }));
  let verified = false;
  for (const claim of evidence.claims) {
    if (claim.field !== "topics" || claim.rule !== "mandatory" || (documentId && claim.documentId !== documentId)) continue;
    const source = evidence.documents.find(document => document.id === claim.documentId);
    const location = source?.locations.find(loc => loc.id === claim.locationId);
    if (source?.authority !== "owner_supplied" || source.state !== "active" || !location ||
        (page !== undefined && page !== location.page) || !sourceTextIncludes(location.text, claim.quote)) continue;
    // A complete heading can appear within a multiline citation. A short name
    // needs the complete numbered heading in the same verified location.
    const quoteLines = claim.quote.split(/\r?\n/).map(stripTopicBullet);
    const quotedNames = new Set(quoteLines.map(foldSourceText));
    for (const name of [...quoteLines, ...location.text.split(/\r?\n/).map(stripTopicBullet)]) {
      const heading = numberedTopicHeading(name);
      if (heading?.key !== key) continue;
      const fullName = foldSourceText(name);
      if ((!quotedNames.has(fullName) && !quotedNames.has(heading.title)) ||
          (!topics.has(fullName) && !topics.has(heading.title))) continue;
      candidates.add(heading.title);
      verified = true;
    }
  }
  return verified && candidates.size === 1;
}

function stripHints(topic: string) {
  const hints: string[] = [];
  const bare = topic.replace(/\(([^)]{1,120})\)/g, (_, h: string) => {
    hints.push(h.trim());
    return " ";
  });
  return { bare: bare.replace(/\s+/g, " ").trim(), hints };
}

/** True when a topic is only a pointer to numbered sections, not a topic name. */
export function isSectionReferenceTopic(topic: string): boolean {
  const { bare } = stripHints(topic);
  const rest = bare.replace(REF_WORD, "");
  if (!/\d/.test(rest)) return false;
  return /^[\d.\s,;&\u2013\u2014-]*(?:(?:and|to|through)[\d.\s,;&\u2013\u2014-]+)*$/i.test(
    rest.replace(/\b(?:and|to|through)\b/gi, (m) => ` ${m} `),
  );
}

/** "Sections 1 - 5 and 6.1" -> ["1","2","3","4","5","6.1"]; null if unparsable. */
export function parseSectionRefs(topic: string): string[] | null {
  if (!isSectionReferenceTopic(topic)) return null;
  const rest = stripHints(topic).bare.replace(REF_WORD, "");
  const refs: string[] = [];
  for (const piece of rest.split(/\s*(?:,|;|&|\band\b)\s*/i)) {
    const p = piece.trim();
    if (!p) continue;
    const range = p.match(
      /^(\d{1,2})\s*(?:to|through|[\u2013\u2014-])\s*(\d{1,2})$/i,
    );
    if (range) {
      const a = Number(range[1]),
        b = Number(range[2]);
      if (b < a || b - a > 20) return null;
      for (let n = a; n <= b; n++) refs.push(String(n));
    } else if (/^\d{1,2}(?:\.\d{1,2}){0,2}$/.test(p)) refs.push(p);
    else return null;
  }
  return refs.length && refs.length <= 30 ? [...new Set(refs)] : null;
}

interface Heading {
  title: string;
  page: number;
  line: string;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function cleanTitle(raw: string) {
  const t = raw
    .replace(/\s*\.{2,}.*$/, "")
    .replace(/\s+\d{1,3}$/, "")
    .trim();
  if (
    t.length < 3 ||
    t.length > 90 ||
    !/^[A-Z]/.test(t) ||
    t.split(/\s+/).length > 12 ||
    /[.:;]$/.test(t)
  )
    return null;
  return t;
}

/** Candidate headings per prefix ("" or "3") for one section ref. */
function findHeadings(
  ref: string,
  pages: Array<{ page: number; text: string }>,
): Map<string, Heading[]> {
  const out = new Map<string, Heading[]>();
  const rx = new RegExp(
    `^\\s*(?:(\\d{1,2})\\.)?${esc(ref)}(?![.\\d])\\s+(.+?)\\s*$`,
  );
  for (const page of pages)
    for (const rawLine of page.text.split("\n")) {
      const m = rawLine.match(rx);
      if (!m) continue;
      const title = cleanTitle(m[2]);
      if (!title) continue;
      const key = m[1] ?? "";
      const list = out.get(key) ?? [];
      list.push({ title, page: page.page, line: rawLine.trim() });
      out.set(key, list);
    }
  return out;
}

function consistentHeading(list: Heading[]): Heading | null {
  // Repeated contents/body headings may differ in case or whitespace. Different
  // titles for the same numbering are ambiguity, not a majority-vote question.
  return new Set(list.map((heading) => norm(heading.title))).size === 1
    ? list[0]
    : null;
}

export interface SectionExpansion {
  label: string;
  topics: Heading[];
}

/** Scope the full document before applying server-validated physical page intent. */
function scopedTopicPages(
  pages: Array<{ page: number; text: string }>,
  qualification: string | undefined,
  course: string | undefined,
  selectedPages?: number[],
): Array<{ page: number; text: string }> {
  if (selectedPages && !selectedPages.length) return [];
  const ordered = [...pages].sort((a, b) => a.page - b.page);
  let scoped = scopeDocumentQualification(
    ordered.map((page) => page.text),
    qualification,
    course,
  );
  // A follow-up for a missing format/rule must not discard headings already
  // safely scoped elsewhere in the same specification. Page intent is needed
  // only to disambiguate a combined document; it never creates qualification
  // authority for an otherwise unlabelled heading.
  if (scoped.ambiguous && selectedPages?.length)
    scoped = scopeDocumentQualification(
      ordered.map((page) => page.text),
      qualification,
      course,
      selectedPages.map((physical) => ordered.findIndex((page) => page.page === physical) + 1),
    );
  return scoped.ambiguous
    ? []
    : scoped.fragments.map((fragment) => ({
        page: ordered[fragment.page - 1].page,
        text: fragment.text,
      }));
}

/** Resolve every ref under one numbering prefix, or return null (ambiguous/missing). */
export function resolveSectionTopic(
  label: string,
  pages: Array<{ page: number; text: string }>,
): SectionExpansion | null {
  const refs = parseSectionRefs(label);
  if (!refs) return null;
  const hints = stripHints(label).hints.map(norm);
  const perRef = refs.map((ref) => findHeadings(ref, pages));
  const prefixes = new Set(perRef.flatMap((m) => [...m.keys()]));
  const scored = [...prefixes]
    .map((prefix) => {
      const resolved = perRef.map((m) => m.get(prefix));
      const complete = resolved.every((r) => r?.length && consistentHeading(r));
      const hintHits = complete
        ? resolved.filter((r) =>
            hints.some((h) => norm(consistentHeading(r!)!.title).includes(h)),
          ).length
        : 0;
      return { prefix, complete, score: hintHits };
    })
    .filter((s) => s.complete)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  // Two numbering schemes that fit equally well cannot be guessed between.
  if (scored.length > 1 && scored[0].score === scored[1].score) return null;
  if (hints.length && scored[0].score === 0) return null;
  const prefix = scored[0].prefix;
  return {
    label,
    topics: perRef.map((m) => consistentHeading(m.get(prefix)!)!),
  };
}

/**
 * Replace section-pointer topics in owner-supplied evidence with named,
 * quote-backed headings from the same document. Unresolvable pointers are left
 * untouched so the safety net can ask the student for the right page.
 */
export function expandSectionTopics(
  evidence: ProfileEvidence,
  documents: Array<{
    id: string;
    pages: Array<{ page: number; text: string }>;
  }>,
  sourcePages?: Record<string, number[]>,
): ProfileEvidence {
  const e = structuredClone(evidence);
  for (const label of [...e.facts.topics]) {
    if (!isSectionReferenceTopic(label)) continue;
    // A literal named label already carries its numbering. Do not ask for
    // another page solely because the reader also returned its bare alias.
    if (verifiedNumberedName(e, label)) {
      e.facts.topics.splice(e.facts.topics.indexOf(label), 1);
      continue;
    }
    const claim =
      e.claims.find(
        (c) => c.field === "topics" && norm(label).includes(norm(c.quote)),
      ) ?? e.claims.find((c) => c.field === "topics");
    const doc = e.documents.find(
      (d) =>
        d.authority === "owner_supplied" &&
        d.id === (claim?.documentId ?? d.id),
    );
    const pages = documents.find((d) => d.id === doc?.id)?.pages;
    if (!doc || !pages?.length) continue;
    // Assessment pointers must resolve within the selected qualification/course,
    // not an AS-only section elsewhere in a combined specification. Scoping
    // preserves literal spans; map back to original physical page numbers.
    const scopedPages = scopedTopicPages(
      pages,
      e.identity.qualification,
      e.identity.course,
      sourcePages?.[doc.id],
    );
    const expansion = resolveSectionTopic(label, scopedPages);
    if (!expansion) continue;
    const names = [...new Set(expansion.topics.map((t) => t.title))];
    const newLocations = expansion.topics.filter(
      (t, i, all) => all.findIndex((x) => x.line === t.line) === i,
    );
    if (
      doc.locations.length + newLocations.length > 40 ||
      e.claims.length + names.length > 60 ||
      e.facts.topics.length - 1 + names.length > 80
    )
      continue;
    const ids = new Map<string, string>();
    newLocations.forEach((t, i) => {
      const id = `${doc.id}-topic-${doc.locations.length + i + 1}`.slice(
        0,
        100,
      );
      ids.set(t.line, id);
      doc.locations.push({
        id,
        page: t.page,
        section: "Subject content",
        text: t.line.slice(0, 1000),
      });
    });
    for (const t of expansion.topics)
      if (!e.claims.some((c) => c.field === "topics" && c.quote === t.title))
        e.claims.push({
          field: "topics",
          documentId: doc.id,
          locationId: ids.get(t.line)!,
          quote: t.title.slice(0, 200),
          rule: "mandatory",
        });
    const at = e.facts.topics.indexOf(label);
    e.facts.topics.splice(
      at,
      1,
      ...names.filter(
        (name) => !e.facts.topics.some((topic) => loose(topic) === loose(name)),
      ),
    );
  }
  return e;
}

export const SECTION_TOPIC_NEED =
  "This paper's topics are listed only as section numbers. Choose the PDF page that names those sections (for example the subject content list), so each topic can be checked.";

const pageSuffix = (s: string) =>
  s
    .replace(/\s*\((?:page|p\.?)\s*\d{1,3}\)\s*$/i, "")
    .replace(/\s*\.{2,}\s*\d{1,3}\s*$/, "")
    .replace(/\s{2,}\d{1,3}\s*$/, "")
    .trim();
const loose = (s: string) =>
  foldSourceText(pageSuffix(s)).replace(/\s*\((?:as and )?a-level only\)\s*$/, "");

/**
 * Find the specification's own numbered heading for a topic name, within the
 * selected qualification. Returns the literal heading line and title, or null.
 */
function findTopicHeading(
  topic: string,
  pages: Array<{ page: number; text: string }>,
): Heading | null {
  const want = loose(topic);
  if (want.length < 3) return null;
  const found: Heading[] = [];
  for (const page of pages)
    for (const rawLine of page.text.split("\n")) {
      const m = rawLine.match(/^\s*\d{1,2}(?:\.\d{1,2}){0,4}\s+(.+?)\s*$/);
      if (!m) continue;
      const title = cleanTitle(pageSuffix(m[1]));
      if (title && loose(title) === want)
        found.push({ title, page: page.page, line: rawLine.trim() });
    }
  // The same heading may appear in contents and body; differing titles are ambiguous.
  return consistentHeading(found);
}

function sectionPointers(text: string) {
  return [...text.matchAll(
    /\b(?:sections?|topics?|units?|modules?|chapters?|parts?)\s+\d{1,2}(?:\.\d{1,2}){0,2}(?:\s*(?:[-\u2013\u2014]|to|through|,|;|&|and)\s*\d{1,2}(?:\.\d{1,2}){0,2})*(?:\s*\([^)]{1,120}\))?/gi,
  )].filter(match => {
    // A single numbered heading is a name. A range remains a scope rule
    // even when the source labels it "Sections 1–2 – Pure Mathematics".
    const restOfLine = text.slice(match.index! + match[0].length).split(/\r?\n/, 1)[0];
    return !bareTopicKey(match[0]) || !topicTitle.test(restOfLine);
  }).map(match => match[0]);
}

function citedAssessments(text: string) {
  const pairedPapers = [...text.matchAll(/\bpapers?\s+(\d+[a-z]?)\s+(?:and|&)\s+(?:paper\s+)?(\d+[a-z]?)\b/gi)];
  return [...new Set([
    ...[...text.matchAll(/\b(?:paper|unit|component|assessment)\s*[0-9]+[a-z]?\b/gi)]
      .map(match => foldSourceText(match[0]).replace(/\s+/g, "")),
    ...pairedPapers.flatMap(([, first, second]) => [`paper${first.toLowerCase()}`, `paper${second.toLowerCase()}`]),
  ])];
}

function sharedPaperAssessment(text: string, assessments: string[]) {
  if (assessments.length !== 2 || assessments.some(name => !name.startsWith("paper")) ||
      /\b(?:not|never|different|except|excluding|unless)\b/i.test(text)) return null;
  const membership = /\b(?:papers?\s+(\d+[a-z]?)\s+(?:and|&)\s+(?:paper\s+)?(\d+[a-z]?)|both\s+papers)\b/gi;
  const sharedRule = /^\s*(?:(?:each\s+)?(?:may|can|will)\s+)?(?:(?:assess|cover|test|use|share|have)\s+(?:the\s+)?(?:same|common|shared)\s+(?:syllabus\s+)?content\b|(?:contain|include)\s+questions\s+on\s+any\s+topics?\s+from\s+[^.!?;]{1,120}\bcontent\b)/i;
  const explicit = [...text.matchAll(membership)].some(match => {
    const [, first, second] = match;
    return (!first || new Set([first, second]).size === 2 && [first, second].every(number => assessments.includes(`paper${number.toLowerCase()}`))) &&
      sharedRule.test(text.slice(match.index! + match[0].length));
  });
  if (!explicit) return null;
  // A shared-content sentence cannot override separately assigned ranges.
  const individualHeadings = [...text.matchAll(/(?:^|\n)[ \t]*(?:[●•][ \t]*)?paper\s*\d+[a-z]?\b[ \t]*(?:(?:[:\u2013\u2014-][^\r\n]*)?\r?\n|[:\u2013\u2014-][^\r\n]*$)/gi)];
  if (individualHeadings.some(heading => {
    if (sectionPointers(heading[0]).length) return true;
    const nextLine = text.slice(heading.index! + heading[0].length).split(/\r?\n/, 1)[0];
    return sectionPointers(nextLine).length > 0;
  })) return null;
  return [...assessments].sort().join("+");
}

/** Literal section pointers in one selected-assessment passage, not all content headings. */
function citedSectionScope(
  evidence: ProfileEvidence,
  documentId: string,
  pages: Array<{ page: number; text: string }>,
): { labels: string[]; topics: Heading[] | null; ambiguous?: boolean } | null {
  const labels = new Set<string>();
  let ambiguousQuote = false;
  const passages: Array<{ locationId: string; assessments: string[] }> = [];
  for (const claim of evidence.claims) {
    if (
      claim.field !== "topics" ||
      claim.documentId !== documentId ||
      claim.rule !== "mandatory"
    ) continue;
    const location = evidence.documents
      .find((document) => document.id === documentId)
      ?.locations.find((candidate) => candidate.id === claim.locationId);
    if (!location || !sourceTextIncludes(location.text, claim.quote)) continue;
    const quoted = sectionPointers(claim.quote);
    const literalPointers = sectionPointers(location.text);
    const assessmentNames = citedAssessments(location.text);
    const sharedAssessment = sharedPaperAssessment(location.text, assessmentNames);
    const contentBlock = location.text.match(
      /(?:^|\n)\s*(?:what['\u2019]s assessed|what is assessed|content overview|assessed content|topics assessed)\s*:?\s*\n([\s\S]*?)(?=\n\s*(?:assessed|questions|instructions|assessment objectives|time allowed|duration)\s*:?\s*(?:\n|$)|$)/i,
    );
    const governingPointers = (assessmentNames.length === 1 || sharedAssessment) && contentBlock
      ? sectionPointers(contentBlock[1])
      : [];
    const candidates = governingPointers.length ? governingPointers : quoted.length ? quoted.flatMap((label) => {
      // A model can quote the start of a range literally. Preserve the whole
      // source range rather than interpreting that shorter quote as its scope.
      const quotedRefs = parseSectionRefs(label);
      const matches = literalPointers.filter((literal) => {
        const refs = parseSectionRefs(literal);
        return foldSourceText(literal).startsWith(foldSourceText(label)) &&
          quotedRefs?.every((ref) => refs?.includes(ref));
      });
      if (new Set(matches.map(foldSourceText)).size > 1) ambiguousQuote = true;
      if (matches.length) {
        // A bare quote can be a shortened copy of a named line stored as its
        // own location. Only treat it as a pointer if the physical page also
        // contains that scope rule, or the number has no verified full name.
        const fragment = bareTopicKey(location.text) === bareTopicKey(label) && bareTopicKey(label) !== null;
        if (!fragment) return matches;
        const physicalPage = pages.filter(page => page.page === location.page);
        if (!physicalPage.length || physicalPage.some(page => sectionPointers(page.text).some(pointer =>
          foldSourceText(pointer).startsWith(foldSourceText(label))))) return matches;
      }
      return verifiedNumberedName(evidence, label, documentId, location.page ?? undefined) ? [] : matches.length ? matches : [label];
    }) : literalPointers;
    const distinct = [...new Set(candidates.map((candidate) => candidate.trim()))];
    if (!distinct.length) continue;
    distinct.forEach((label) => labels.add(label));
    passages.push({
      locationId: location.id,
      assessments: sharedAssessment ? [sharedAssessment] : assessmentNames,
    });
  }
  if (!labels.size) return null;
  const samePassage = new Set(passages.map((passage) => passage.locationId)).size === 1;
  const assessmentKeys = new Set(passages.flatMap((passage) => passage.assessments));
  const sameAssessment = assessmentKeys.size === 1 &&
    passages.every((passage) => passage.assessments.length === 1);
  // Complementary ranges in the same assessment passage may be expanded
  // together. Ranges belonging to different papers must never be unioned.
  if (
    ambiguousQuote || (labels.size > 1 &&
    (!(samePassage || sameAssessment) || assessmentKeys.size > 1))
  ) return { labels: [...labels], topics: null, ambiguous: true };
  const expansions = [...labels].map((label) => resolveSectionTopic(label, pages));
  return {
    labels: [...labels],
    topics: expansions.every((expansion) => expansion !== null)
      ? expansions.flatMap((expansion) => expansion!.topics)
      : null,
  };
}

export interface TopicReconciliation {
  evidence: ProfileEvidence;
  replaced: Array<{ from: string; to: string }>;
  dropped: string[];
}

/**
 * Before a reading batch is checked, make every model-proposed topic either
 * literally quote-backed or replace it with the document's own heading. A topic
 * that matches neither is removed and recorded as unresolved; it is never kept
 * without a literal source quote. Operates on unvalidated model evidence.
 */
export function reconcileTopics(
  evidence: ProfileEvidence,
  documents: Array<{ id: string; pages: Array<{ page: number; text: string }> }>,
  scope: {
    qualification: string | null;
    course: string | null;
    maxLocations?: number;
    maxClaims?: number;
    sourcePages?: Record<string, number[]>;
  },
): TopicReconciliation {
  const maxLocations = Math.min(40, scope.maxLocations ?? 40),
    maxClaims = Math.min(60, scope.maxClaims ?? 60);
  const e = structuredClone(evidence);
  const replaced: TopicReconciliation["replaced"] = [];
  const dropped: string[] = [];
  const supportText = () =>
    e.claims
      .filter((c) => c.field === "topics")
      .map((c) => {
        const loc = e.documents
          .find((d) => d.id === c.documentId)
          ?.locations.find((l) => l.id === c.locationId);
        // Only quotes that resolve to their cited passage can support a topic.
        if (!loc || !sourceTextIncludes(loc.text, c.quote)) return "";
        return c.rule === "mandatory" ? loc.text : c.quote;
      })
      .join(" \n ");
  const doc = e.documents.find((d) => d.authority === "owner_supplied");
  const raw = documents.find((d) => d.id === doc?.id)?.pages ?? [];
  let pages = raw;
  if (raw.length) {
    pages = scopedTopicPages(
      raw,
      scope.qualification ?? undefined,
      scope.course ?? undefined,
      scope.sourcePages?.[doc!.id],
    );
  }
  const selectedScope = doc ? citedSectionScope(e, doc.id, pages) : null;
  const scopedTopics = new Set(
    selectedScope?.topics?.map((heading) => loose(heading.title)) ?? [],
  );
  if (selectedScope?.ambiguous && e.conflicts.length < 30)
    e.conflicts.push(
      "Different mandatory section ranges were cited for this assessment. Add a more precise assessment overview before building the profile.",
    );
  const next: string[] = [];
  for (const topic of e.facts.topics) {
    const matchesScope =
      !selectedScope?.topics ||
      isSectionReferenceTopic(topic) ||
      scopedTopics.has(loose(topic));
    if (matchesScope && sourceTextIncludes(supportText(), topic)) {
      next.push(topic);
      continue;
    }
    const heading =
      doc && pages.length && scopedTopics.has(loose(topic))
        ? findTopicHeading(topic, pages)
        : null;
    if (
      heading &&
      doc &&
      doc.locations.length < maxLocations &&
      e.claims.length < maxClaims
    ) {
      let loc = doc.locations.find((l) => l.text === heading.line.slice(0, 1000));
      if (!loc) {
        let n = doc.locations.length + 1,
          id = `${doc.id}-heading-${n}`;
        while (doc.locations.some((l) => l.id === id)) id = `${doc.id}-heading-${++n}`;
        loc = {
          id: id.slice(0, 100),
          page: heading.page,
          section: "Subject content",
          text: heading.line.slice(0, 1000),
        };
        doc.locations.push(loc);
      }
      e.claims.push({
        field: "topics",
        documentId: doc.id,
        locationId: loc.id,
        quote: heading.title.slice(0, 200),
        rule: "mandatory",
      });
      if (!next.includes(heading.title)) next.push(heading.title);
      replaced.push({ from: topic, to: heading.title });
      continue;
    }
    dropped.push(topic);
    if (e.unresolved.length < 30)
      e.unresolved.push(
        // Rejected model wording is never echoed back as if it were evidence.
        "A topic proposed while reading was removed because it could not be matched to the selected assessment's source scope. Add any missing topic yourself when reviewing the profile.",
      );
  }
  // Keep the complete literal scope even if the model named only a subset.
  // The normal section-expansion stage names every referenced heading together;
  // if any heading is missing or ambiguous the whole pointer stays unresolved.
  for (const label of selectedScope?.labels ?? [])
    if (
      next.length < 80 &&
      !next.some((topic) => foldSourceText(topic) === foldSourceText(label))
    ) next.push(label);
  e.facts.topics = next;
  return { evidence: e, replaced, dropped };
}
