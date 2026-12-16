import { yearRanges } from "./assessment-rules.ts";
import type { AssessmentRule } from "./paper-contract-types.ts";
import { sourceSectionName } from "./profile-source-choice.ts";
import type { ProfileTemplate } from "./profile-template.ts";

type Heading = { topic: string; start: number; end: number };

function datedHeading(topic: string): Heading[] {
  const ranges = yearRanges(topic);
  return ranges.length === 1 && ranges[0].end > ranges[0].start ? [{ topic, ...ranges[0] }] : [];
}

const span = (h: Heading) => h.end - h.start;
const contains = (outer: Heading, inner: Heading) => outer.start <= inner.start && outer.end >= inner.end;

/** Proposal design only. Ranges help choose from the existing syllabus, never establish assessment rules. */
export function balanceEssayTopics(
  template: ProfileTemplate,
  rules: Array<AssessmentRule & { section: string }>,
): ProfileTemplate {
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
  const groups = section.groups.map((group, i) => ({
    ...group, parts: [{ ...group.parts[0], topic: assigned[i].topic }],
  }));
  return { ...template, sections: template.sections.map(s => s === section ? { ...s, groups } : s) };
}
