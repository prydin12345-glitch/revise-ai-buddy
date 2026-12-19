import type { AssessmentRule, PlannedPart } from "./paper-contract-types.ts";

// Require a connected period. Two incidental dates (e.g. "in 1100 and 1150")
// do not establish that the intervening years are part of the task.
export function yearRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const period = /\b(between\s+)?(?:c(?:irca)?\.?\s*)?(\d{1,4})\s*(BCE?|AD|CE)?\s*([-\u2010-\u2015−]|to\b|until\b|through\b|and\b)\s*(?:c(?:irca)?\.?\s*)?(\d{1,4})\s*(BCE?|AD|CE)?\b/gi;
  for (const [, between, first, era1, link, last, era2] of text.matchAll(period)) {
    if (link.toLowerCase() === "and" && !between) continue;
    if (!era1 && !era2 && (first.length < 3 || last.length < 2)) continue;
    const bc1 = /^bc/i.test(era1 ?? era2 ?? "");
    const bc2 = /^bc/i.test(era2 ?? era1 ?? "");
    let end = Number(last);
    // A shortened end year stays within its century. Do not infer rollover.
    if (!era1 && !era2 && last.length === 2) end += Math.floor(Number(first) / 100) * 100;
    if (!Number(first) || !end) continue;
    const start = bc1 ? 1 - Number(first) : Number(first);
    if (bc2) end = 1 - end;
    if (end > start) ranges.push({ start, end });
  }
  return ranges;
}

// An unrelated background period cannot stand in for the assessed dates.
// The claim in a "validity of this view" essay is itself part of the task.
export function assessedPeriod(text: string): { start: number; end: number } | null {
  const ranges = yearRanges(text);
  const [range] = ranges;
  if (!range || ranges.some(r => r.start !== range.start || r.end !== range.end)) return null;
  const clauses = text.replace(/\bc(?:irca)?\.\s*(?=\d)/gi, "c").split(/[.?!]["'”’]?\s+|\n\s*\n/);
  const command = /\b(?:assess|evaluate|examine|discuss|analyse|explain|judge|to what extent|how (?:far|convincing|persuasive))\b/i;
  const refersBack = /\b(?:this (?:view|statement|claim|argument|interpretation)|do you agree)\b/i;
  if (clauses.some(c => command.test(c)) && !clauses.some((clause, i) =>
    (command.test(clause) || refersBack.test(clauses[i + 1] ?? "")) && yearRanges(clause).length
  )) return null;
  return range;
}

function directions(rule: AssessmentRule): string {
  const notes = [];
  if (rule.taskFamily === "interpretation_evaluation")
    notes.push("Ask how convincing the arguments in the interpretations are, using contextual knowledge. Evaluate each argument. Do not set a source utility task.");
  if (rule.taskFamily === "source_utility")
    notes.push("Ask students to assess the value or usefulness of the sources as evidence for the stated enquiry, using contextual knowledge.");
  if (rule.minimumYears)
    notes.push(`Assess developments within the planned topic across at least ${rule.minimumYears} years.`);
  if (rule.period) {
    const { start, end, group, boundary } = rule.period;
    notes.push("Use the assigned topic, copying its full label exactly into topic_tag. This assignment takes priority over older design notes.");
    const limits = start + "–" + end;
    notes.push(`State one connected date range in the assessed task or claim, entirely within ${limits}. Use full years.`);
    if (group === "both")
      notes.push(`Cover both parts. Start before ${boundary} and finish after ${boundary}.`);
  } else if (rule.minimumYears) notes.push("State the whole period explicitly in the question (start year to end year).");
  if (rule.excludeSingleEvent)
    notes.push("Assess broad developments over time. Do not centre the task on one event, even within a longer date range.");
  return notes.join(" ");
}

export function assessmentRuleInstructions(parts: readonly PlannedPart[]): string {
  return parts.flatMap(part => part.assessmentRule ? [
    'Q' + part.questionNumber + ' required assessment: ' + directions(part.assessmentRule) +
      ' Reflect this in the task and its private answer.',
  ] : []).join("\n");
}

// Match the object of an evaluative command. A reference to an argument in
// the context alone cannot turn a source-utility question into an evaluation.
function matchesTask(task: string, family: AssessmentRule["taskFamily"]): boolean {
  const utility = /\b(?:value|utility|usefulness) of (?:[^.?!]{0,80}\b)?(?:sources?|extracts?|documents?|accounts?|evidence|testimon(?:y|ies))\b|\bhow (?:useful|valuable)\b|\b(?:value|usefulness|utility) (?:as evidence|to (?:a|an|the) historian)\b/i.test(task);
  if (family === "source_utility") return utility;
  if (utility || /\b(?:assess|evaluate) the validity of this view\b/i.test(task)) return false;
  return /\b(?:how (?:far )?|to what extent [^.?!]{0,90})(?:convincing|persuasive)\b/i.test(task) ||
    /\b(?:assess|evaluate|judge|weigh|examine|critically discuss)\b[^.?!]{0,130}\b(?:arguments?|interpretations?|views?|claims?|perspectives?|convincing|persuasive)\b/i.test(task);
}

// Deliberately narrow. An event can be evidence in an essay about long-term
// developments. Catch explicit event outcomes even with a date range appended.
function focusesOnOneEvent(task: string): boolean {
  const event = /\b(?:battle|siege|treaty|assassination|coronation|invasion|uprising|revolt|election|rebellion|coup)\b/i;
  const outcome = /\b(?:causes? of|reasons? for|outcome of|success of|failure of|victory at|defeat at|triumph at|outbreak of|win|won|lose|lost)\b/i;
  return task.split(/[.?!;]/).some(clause => {
    const target = clause.search(event);
    if (target >= 0) {
      const before = clause.slice(Math.max(0, target - 75), target);
      const after = clause.slice(target, target + 85);
      return outcome.test(before) || /\b(?:won|lost|failed|succeeded|took place|occurred)\b/i.test(after);
    }
    return /\b(?:failure|success|outcome) of the (?:First|Second|Third|Fourth|\d+(?:st|nd|rd|th)) [A-Z][a-z]+\b/.test(clause);
  });
}

// Only the visible question counts. A topic label, answer key or booklet date
// cannot establish what the student has been asked to do.
export function assessmentRuleIssue(rule: AssessmentRule, text: string): string | null {
  const task = text.replace(/\s+/g, " ");
  const { taskFamily, minimumYears, excludeSingleEvent, period } = rule;
  if (taskFamily && !matchesTask(task, taskFamily)) return directions(rule);
  if (period) {
    const range = assessedPeriod(text);
    if (!range || range.start < period.start || range.end > period.end ||
      (minimumYears && range.end - range.start < minimumYears))
      return directions(rule);
    if (period.group === "both" &&
      (period.boundary === undefined || range.start >= period.boundary || range.end <= period.boundary))
      return directions(rule);
  } else if (minimumYears && !yearRanges(task).some(({ start, end }) => end - start >= minimumYears))
    return directions(rule);
  if (excludeSingleEvent && focusesOnOneEvent(task)) return directions(rule);
  return null;
}
