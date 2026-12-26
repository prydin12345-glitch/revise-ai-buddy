import { yearRanges } from "./assessment-rules.ts";
import type { ProfileEvidence } from "./profile-evidence.ts";
import { allocateTopics, matchesAllocation } from "./topic-allocation.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";
import type { AssessmentRule, PaperPlan } from "./paper-contract-types.ts";
import { sourceSectionName } from "./profile-source-choice.ts";
import type { ProfileTemplate, TemplateIdentity } from "./profile-template.ts";

// Reviewed scheme, common to all 7042 breadth options. The option's own
// specification supplies its topics, including the actual Part one/two boundary.
// https://www.aqa.org.uk/subjects/history/a-level/history-7042/specification/scheme-of-assessment
export function usesBreadthRule(identity: TemplateIdentity): boolean {
  const qualification = identity.qualification.replace(/[\s\u2010-\u2015-]+/g, "");
  return /^AQA$/i.test(identity.organisation) && /^History$/i.test(identity.subject) &&
    /^(?:alevel|advancedlevel)$/i.test(qualification) && /\b7042\b/.test(identity.course) &&
    /^(?:7042\s*\/\s*)?(?:(?:Component|Paper|Option)\s*)?1[A-Z]?\b/i.test(identity.component);
}

export function partNumber(title: string): 1 | 2 | undefined {
  const key = /^part\s+(one|two|1|2|i|ii)\b/i.exec(title.trim())?.[1];
  if (key) return /^(?:one|1|i)$/i.test(key) ? 1 : 2;
}

type Heading = { topic: string; start: number; end: number };

function datedHeading(topic: string): Heading[] {
  const ranges = yearRanges(topic);
  return ranges.length === 1 && ranges[0].end > ranges[0].start ? [{ topic, ...ranges[0] }] : [];
}

const span = (h: Pick<Heading, "start" | "end">) => h.end - h.start;
const contains = (outer: Heading, inner: Heading) => outer.start <= inner.start && outer.end >= inner.end;

type Period = NonNullable<AssessmentRule["period"]>;
type Group = Period["group"];
type SectionRule = AssessmentRule & { section: string };
type SlotRule = { sectionId: string; partId: string; rule: AssessmentRule };

// The scheme governs the offer, independently of which two essays are answered.
function essayPatterns(compulsory: Group): Group[][] {
  switch (compulsory) {
    case "first": return [["first", "second", "second"], ["both", "second", "second"]];
    case "second": return [["first", "first", "second"], ["first", "first", "both"]];
    case "both": return [["first", "first", "second"], ["first", "second", "second"]];
  }
}

function periodGroup(start: number, end: number, boundary: number): Group {
  return end <= boundary ? "first" : start >= boundary ? "second" : "both";
}

// Only an allocated full paper carries all four frozen periods and the choice
// partition. Individual replacements are checked against their own slot.
export function validTopicBalance(plan: PaperPlan): boolean {
  if (!plan.parts.some(p => p.assessmentRule?.period)) return true;
  const choice = plan.choiceSections?.[0];
  if (plan.choiceSections?.length !== 1 || !choice || choice.answerCount !== 2 ||
      choice.parentIds.length !== 3 || plan.parts.length !== 4) return false;
  const question = plan.parts.find(p => !choice.parentIds.includes(p.parentId));
  const compulsory = question?.assessmentRule?.period;
  if (!compulsory || question?.assessmentRule?.taskFamily !== "interpretation_evaluation") return false;
  const essays: Group[] = [];
  for (const part of plan.parts) {
    const period = part.assessmentRule?.period;
    if (!period || period.boundary !== compulsory.boundary || period.start >= period.end ||
        periodGroup(period.start, period.end, period.boundary) !== period.group) return false;
    if (part !== question) essays.push(period.group);
  }
  return matchesAllocation(essays, essayPatterns(compulsory.group));
}

// Called after the evidence and template scope have been validated. Older
// profiles may retain the labelled divisions only alongside cited topic text.
function optionPeriods(evidence: ProfileEvidence) {
  const excerpts = evidence.claims.flatMap(claim => {
    if (claim.field !== "topics" || claim.rule === "unknown") return [];
    const document = evidence.documents.find(d => d.id === claim.documentId && d.state === "active" &&
      (d.kind === "specification" || d.kind === "institution_brief"));
    const location = document?.locations.find(l => l.id === claim.locationId);
    return location ? [claim.rule === "observed" ? claim.quote : location.text] : [];
  });
  const details = evidence.topicDetails ?? [];
  const cited = [...new Set(excerpts)];
  const text = cited.join(" ");
  const topics = evidence.facts.topics.filter(topic => sourceTextIncludes(text, topic) ||
    details.some(detail => detail.topic === topic));
  const lines = [...cited, ...details.flatMap(detail => detail.sources.map(s => s.text))]
    .flatMap(excerpt => excerpt.replace(/,\s*\n\s*(?=(?:c\.?\s*)?\d)/gi, ", ").split("\n"))
    .map(line => line.trim()).filter(line => line.length <= 180);
  const paths = details.flatMap(detail => detail.path);
  const labelled = [...topics, ...lines, ...paths].filter(title => partNumber(title)).flatMap(datedHeading);
  function division(number: 1 | 2) {
    const matches = labelled.filter(h => partNumber(h.topic) === number);
    return matches.every(h => h.start === matches[0].start && h.end === matches[0].end) ? matches[0] : undefined;
  }
  const first = division(1), second = division(2);
  if (!first || !second || first.end !== second.start) return;
  const boundary = first.end;
  const periods = new Map<string, Period>();
  for (const topic of topics) {
    let [range] = datedHeading(topic);
    // An older reader may have stored the literal title without its date suffix.
    if (!range && !yearRanges(topic).length) {
      const matches = lines.filter(line => foldSourceText(line).startsWith(foldSourceText(topic) + ", ")).flatMap(datedHeading);
      if (matches.length && matches.every(h => h.start === matches[0].start && h.end === matches[0].end))
        range = matches[0];
    }
    if (!range || range.start < first.start || range.end > second.end) continue;
    const group = periodGroup(range.start, range.end, boundary);
    const path = details.find(detail => detail.topic === topic)?.path ?? [];
    if (path.some(label => partNumber(label) && group !== (partNumber(label) === 1 ? "first" : "second"))) return;
    periods.set(topic, { group, start: range.start, end: range.end, boundary });
  }
  return periods;
}

export class TopicReviewError extends Error {}
const review = "Review this profile in Profile Builder. Check the selected option’s Part one and Part two headings, dated topics and Section A and B layout before generating a full mock.";

/** Apply the reviewed scheme to a copy, preserving the user's saved profile,
 * part IDs and the canonical topic scope. Practice sets keep their own plan. */
export function allocateBreadthPaper(template: ProfileTemplate, evidence: ProfileEvidence, rules: SectionRule[]) {
  if (template.mode !== "full_mock" || !usesBreadthRule(template.identity)) return;
  const [a, b] = template.sections;
  const q1 = a.groups[0].parts[0];
  if (template.sections.length !== 2 || template.marks !== 80 ||
      sourceSectionName(a.title) !== "Section A" || sourceSectionName(b.title) !== "Section B" ||
      a.groups.length !== 1 || a.groups[0].parts.length !== 1 || q1.marks !== 30 ||
      q1.resource !== "passage" || q1.passageCount !== 3 || q1.response !== "long_form" ||
      b.answerCount !== 2 || b.groups.length !== 3 || b.groups.some(g => g.parts.length !== 1 ||
        g.parts[0].marks !== 25 || g.parts[0].response !== "long_form" || g.parts[0].resource !== "none") ||
      rules.some(r => r.section === "Section A" && r.taskFamily === "source_utility" ||
        r.section === "Section B" && (r.taskFamily || r.minimumYears && r.minimumYears !== 20)))
    throw new TopicReviewError(review);
  const periods = optionPeriods(evidence);
  const compulsory = periods?.get(q1.topic);
  if (!periods || !compulsory) throw new TopicReviewError(review);
  const eligible = [...periods].filter(([, period]) => span(period) >= 20)
    .sort(([left, l], [right, r]) => Number(!!partNumber(left)) - Number(!!partNumber(right)) || span(l) - span(r))
    .map(([topic, period]) => ({ topic, group: period.group }));
  const current = b.groups.map(g => g.parts[0].topic);
  const patterns = essayPatterns(compulsory.group);
  const essays = allocateTopics(current, eligible.filter(h => h.topic !== q1.topic), patterns)
    ?? allocateTopics(current, eligible, patterns);
  if (!essays) throw new TopicReviewError(review);
  const slotRules: SlotRule[] = [];
  const sections = template.sections.map((section, index) => ({
    ...section,
    groups: section.groups.map((group, i) => {
      const part = group.parts[0], topic = index ? essays[i] : q1.topic;
      slotRules.push({ sectionId: section.id, partId: part.id, rule: index
        ? { period: periods.get(topic)!, minimumYears: 20, excludeSingleEvent: true }
        : { period: compulsory, taskFamily: "interpretation_evaluation" } });
      const demand: typeof part.demand = index ? "AO1" : "AO3";
      const next = { ...part, topic, demand };
      if (topic !== part.topic) delete next.skillFocus;
      return { ...group, parts: [next] };
    }),
  }));
  return { template: { ...template, sections }, rules: slotRules };
}

/** Proposal design only. Ranges help choose from the existing syllabus, never establish assessment rules. */
export function balanceEssayTopics(
  template: ProfileTemplate,
  rules: SectionRule[],
  evidence?: ProfileEvidence | null,
): ProfileTemplate {
  if (evidence) {
    try {
      const allocation = allocateBreadthPaper(template, evidence, rules);
      if (allocation) return allocation.template;
    } catch (error) {
      if (!(error instanceof TopicReviewError)) throw error;
      if (template.warnings.includes(error.message)) return template;
      return { ...template, warnings: [error.message, ...template.warnings].slice(0, 20) };
    }
  }
  if (template.mode !== "full_mock" || template.addedTopics?.length || !rules.length) return template;
  const choices = template.sections.filter(s => (s.answerCount ?? s.groups.length) < s.groups.length);
  if (choices.length !== 1) return template;
  const [section] = choices;
  const name = sourceSectionName(section.title);
  const matching = rules.filter(rule => rule.section === name);
  if (matching.length !== 1 || !matching[0].minimumYears ||
    template.sections.filter(s => sourceSectionName(s.title) === name).length !== 1 ||
    section.groups.some(g => g.parts.length !== 1 || g.parts[0].response !== "long_form" ||
      g.parts[0].resource !== "none")) return template;

  const minimum = matching[0].minimumYears;
  const assigned = section.groups.flatMap(g => datedHeading(g.parts[0].topic));
  if (assigned.length !== section.groups.length) return template;
  const compulsory = template.sections.filter(s => s !== section)
    .flatMap(s => s.groups.flatMap(g => g.parts.flatMap(p => datedHeading(p.topic))));
  const eligible = template.topics.flatMap(datedHeading).filter(h => span(h) >= minimum)
    .sort((a, b) => span(a) - span(b));
  const unused = (candidate: Heading) => !assigned.some(h => h.topic === candidate.topic) &&
    !compulsory.some(h => h.topic === candidate.topic);

  // Prefer an enclosing heading. When it is already used, a different eligible
  // heading within that same period keeps the options distinct.
  for (const [index, current] of assigned.entries()) {
    if (span(current) >= minimum) continue;
    const enclosing = eligible.find(h => contains(h, current));
    if (!enclosing) continue;
    const wider = unused(enclosing) ? enclosing : eligible.find(h => unused(h) && contains(enclosing, h));
    if (wider) assigned[index] = wider;
  }
  // Keep an essay in the compulsory period. Move a redundant one only to reach
  // an uncovered end of the syllabus, preferring the most specific eligible heading.
  for (const period of compulsory) {
    const repeated = assigned.map((h, i) => contains(period, h) ? i : -1).filter(i => i >= 0);
    for (const index of repeated.slice(1).reverse()) {
      const offered = [...compulsory, ...assigned];
      const start = Math.min(...offered.map(h => h.start));
      const end = Math.max(...offered.map(h => h.end));
      const extra = eligible.find(h => unused(h) && (h.end <= period.start || h.start >= period.end) &&
        (h.start < start || h.end > end));
      if (extra) assigned[index] = extra;
    }
  }
  if (assigned.every((h, i) => h.topic === section.groups[i].parts[0].topic)) return template;
  const groups = section.groups.map((group, i) => {
    const part = { ...group.parts[0], topic: assigned[i].topic };
    if (part.topic !== group.parts[0].topic) delete part.skillFocus;
    return { ...group, parts: [part] };
  });
  return { ...template, sections: template.sections.map(s => s === section ? { ...s, groups } : s) };
}
