import {
  type StatsProfile,
  statsSubjectKey,
  type StatsTopicAnswer,
  validStatsMark,
} from './subject-profile-stats';
import type { ExamItem } from './dashboard-stats';

export interface ExamQuestionRow {
  id: string;
  exam_id: string;
  question_number: string;
  marks: number;
  topic_tag: string | null;
  root_question_number?: string | null;
}
export interface ExamAnswerRow {
  id: string;
  exam_id: string;
  question_id: string;
  score: number | null;
  submitted_at: string | null;
}
export interface Curriculum {
  identity?: unknown;
  exam_board?: string | null;
  qualification_level?: string | null;
  educational_tier?: string | null;
  tier?: unknown;
}
export interface FrozenSubmission {
  id: string;
  exam_id: string;
  exam_choice_marking: unknown;
  exams?: (Curriculum & { parts?: unknown; choices?: unknown }) | null;
}
export interface TopicProfile extends StatsProfile {
  identity?: unknown;
  topics?: string[];
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function label(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

// A profile owns its syllabus. Use the attempt's frozen identity before current
// settings, and never fall back to the student's present account defaults.
export function topicScope(
  parentId: string,
  profileId: string | null,
  source: Curriculum,
  profile?: TopicProfile,
) {
  const identity = record(source.identity) ? source.identity : record(profile?.identity) ? profile.identity : {};
  const level = label(identity.qualification) || source.qualification_level || source.educational_tier ||
    profile?.educationLevel;
  const board = label(identity.organisation) || source.exam_board || profile?.examBoard;
  const tier = label(identity.tier) || label(source.tier) || profile?.assessmentTier;
  const parts = [
    identity.country,
    identity.educationSystem,
    identity.stage,
    level,
    board,
    tier,
    identity.course,
    identity.specificationVersion,
    identity.institution,
    identity.module,
  ];
  // Bare historic subject labels cannot establish curriculum equivalence.
  const isolated = !profileId && !(level && board);
  return {
    curriculumKey: JSON.stringify([
      ...parts.map((value) => statsSubjectKey(label(value))),
      isolated ? parentId : null,
    ]),
    scopeLabel: [profile?.name, level, board, tier === 'not_tiered' ? null : tier, identity.educationSystem]
      .map(label).filter(Boolean).join(' · '),
  };
}

/** The frozen SQL markCaps are keyed by published question ID, including
 * compulsory parts. A timed-out paper may have fewer caps than totalMarks.
 * Never infer a route from draft answers, the live selection or answer order. */
export function eligibleStatsQuestions(questions: ExamQuestionRow[], total: number, frozen?: FrozenSubmission) {
  const snapshot = frozen?.exam_choice_marking;
  if (snapshot == null) {
    const choices = frozen?.exams?.choices;
    if ((Array.isArray(choices) && choices.length) || questions.reduce((n, q) => n + q.marks, 0) > total + 1e-8) {
      return null;
    }
    return questions;
  }
  if (!record(snapshot) || snapshot.totalMarks !== total || !record(snapshot.markCaps)) return null;
  const caps = snapshot.markCaps;
  const selected = questions.filter((q) => Object.prototype.hasOwnProperty.call(caps, q.id));
  if (
    selected.length !== Object.keys(caps).length || selected.some((q) => caps[q.id] !== q.marks) ||
    selected.reduce((n, q) => n + q.marks, 0) > total + 1e-8
  ) return null;
  return selected;
}

export function latestExamAnswers(answers: ExamAnswerRow[]) {
  const latest = new Map<string, ExamAnswerRow>();
  const time = (row: ExamAnswerRow) => Date.parse(row.submitted_at || '') || 0;
  for (const answer of answers) {
    const previous = latest.get(answer.question_id);
    if (
      !previous || time(answer) > time(previous) || (time(answer) === time(previous) && answer.id > previous.id)
    ) {
      latest.set(answer.question_id, answer);
    }
  }
  return latest;
}

// Match the same frozen part identities used by template validation and
// publication. A question's current display label need not equal its topic tag.
function plannedParts(raw: unknown) {
  const map = new Map<string, { partId: string; parentId: string; topic: string; marks: number }>();
  const ids = new Set<string>();
  if (!Array.isArray(raw)) return map;
  for (const part of raw) {
    if (
      !record(part) || !label(part.partId) || !label(part.questionNumber) || !label(part.parentId) ||
      !label(part.topic) || typeof part.marks !== 'number' || ids.has(label(part.partId)) ||
      map.has(label(part.questionNumber))
    ) {
      map.clear();
      break;
    }
    ids.add(label(part.partId));
    map.set(label(part.questionNumber), {
      partId: label(part.partId),
      parentId: label(part.parentId),
      topic: label(part.topic),
      marks: part.marks,
    });
  }
  return map;
}

export function examEvidence(
  exam: ExamItem,
  questions: ExamQuestionRow[],
  answers: Map<string, ExamAnswerRow>,
  frozen: FrozenSubmission | undefined,
  curriculum: Curriculum,
  profile: TopicProfile | undefined,
  canonical: (topic: string, subject: string) => string,
) {
  const eligible = eligibleStatsQuestions(questions, exam.totalMarks, frozen);
  if (!eligible) return null;
  const planned = plannedParts(frozen?.exams?.parts);
  const scope = topicScope(exam.id, exam.profileId ?? null, { ...curriculum, ...frozen?.exams }, profile);
  if (!scope.scopeLabel) scope.scopeLabel = exam.title;
  const markedSum = eligible.reduce((total, q) => total + (answers.get(q.id)?.score ?? 0), 0);
  // Legacy submissions sometimes omitted blank rows. Only reconstruct a zero
  // when the recorded marks already account for the grade. Null is unmarked.
  const blanksKnown = Math.abs(markedSum - exam.earnedMarks) < 1e-8;
  return eligible.flatMap((q) => {
    if (!Number.isFinite(q.marks) || q.marks <= 0) return [];
    const answer = answers.get(q.id);
    const part = planned.get(q.question_number);
    const bound = part?.marks === q.marks && part.parentId === String(q.root_question_number) ? part : undefined;
    const tag = q.topic_tag?.trim() || '';
    const topic = bound?.topic || (profile?.topics?.includes(tag) ? tag : canonical(tag, exam.subject));
    const score = answer
      ? (answer.exam_id === exam.id && validStatsMark(answer.score, q.marks) ? answer.score : null)
      : blanksKnown
      ? 0
      : null;
    const row: StatsTopicAnswer = {
      source: 'exam',
      subject: exam.subject,
      profileId: exam.profileId ?? null,
      ...scope,
      partId: bound?.partId,
      parentId: exam.id,
      questionId: q.id,
      date: exam.dateTaken,
      topic,
      marks: q.marks,
      score,
    };
    return [{ row, questionNumber: q.question_number }];
  });
}
