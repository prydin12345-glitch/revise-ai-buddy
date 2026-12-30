import { describe, expect, it } from 'vitest';
import { buildHomeSubjects, filterChoices, FROM_TEACHER, homeExam, moveSubject, NO_FILTERS, nextPaper, visibleSubjects } from '@/lib/student-home-model';
import { TOO_CLOSE, wheelDistance, wheelHex, wheelPointFor } from '@/lib/setup-colours';
import { matchedArtId, NO_ART, subjectArt } from '@/lib/subject-art';

const exam = (id: string, subject: string, submission?: object, extra: object = {}) =>
  ({ id, title: `Exam ${id}`, subject_id: subject, created_at: '2026-12-01T00:00:00Z', submission, ...extra }) as unknown as Parameters<typeof homeExam>[0];
const marked = { status: 'graded', total_score: 8, total_marks: 10, grades_released: true, released_at: '2026-12-02T00:00:00Z' };
const saved = [
  { id: 's1', subject_name: 'Biology', subject_color: '#2563EB', exam_board: null, educational_tier: null },
  { id: 's2', subject_name: 'Plumbing', subject_color: '#A855F7', exam_board: null, educational_tier: null },
];
const build = (exams: Parameters<typeof homeExam>[0][], classSubjects: string[] = [], profiles: { id: string; profile_name: string; subject_name: string }[] = []) =>
  buildHomeSubjects({ subjects: saved, profiles, exams, practiceSets: [], classSubjects });

describe('student dashboard model', () => {
  it('offers an unfinished exam before one that has not been started', () => {
    const [biology] = build([exam('new', 'Biology'), exam('open', 'biology', { status: 'in_progress' })]);
    expect(nextPaper(biology.papers)?.exam).toMatchObject({ id: 'open', state: 'progress', action: 'Carry on' });
  });

  it('never shows a mark that has not been released', () => {
    expect(homeExam(exam('a', 'Biology', { ...marked, status: 'submitted', grades_released: false, released_at: null }))).toMatchObject({ score: null, marks: null });
  });

  it('only shows how many questions are answered once the page is given the count', () => {
    const open = { status: 'in_progress' };
    expect(homeExam(exam('a', 'Biology', open, { total_questions_extracted: 12 })).answered).toBeNull();
    expect(homeExam(exam('a', 'Biology', open, { total_questions_extracted: 12, answered_count: 4 }))).toMatchObject({ answered: 4, questions: 12 });
  });

  it('gives set work in a subject the student has not added its own place and a free colour', () => {
    const all = build([exam('a', 'Nursing')]);
    const nursing = all.find(subject => subject.name === 'Nursing')!;
    expect(all).toHaveLength(3);
    for (const other of saved) expect(wheelDistance(wheelPointFor(nursing.colour), wheelPointFor(other.subject_color))).toBeGreaterThanOrEqual(TOO_CLOSE);
  });

  it('lists saved exam profiles and exams without one', () => {
    const [biology] = build([exam('a', 'Biology', undefined, { profile_id: 'p1' }), exam('b', 'Biology')], [], [{ id: 'p1', profile_name: 'Paper 1', subject_name: 'Biology' }, { id: 'p2', profile_name: 'Paper 2', subject_name: 'Biology' }]);
    expect(biology.papers.map(paper => [paper.name, paper.exam?.id])).toEqual([['Paper 1', 'a'], ['Paper 2', undefined], ['Exam b', 'b']]);
  });

  it('filters, searches and keeps the saved order', () => {
    const all = build([], ['plumbing']);
    const show = (values: object) => visibleSubjects(all, { order: ['s2', 's1'], sort: 'mine', filters: NO_FILTERS, search: '', ...values }).map(subject => subject.name);
    expect(show({})).toEqual(['Plumbing', 'Biology']);
    expect(show({ sort: 'az' })).toEqual(['Biology', 'Plumbing']);
    expect(show({ search: 'bio' })).toEqual(['Biology']);
    expect(show({ filters: { ...NO_FILTERS, from: [FROM_TEACHER] } })).toEqual(['Plumbing']);
    expect(filterChoices(all, NO_FILTERS)[0].options.map(option => option.count)).toEqual([1, 1]);
  });

  it('moves a subject into another place in either direction', () => {
    expect(moveSubject(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
    expect(moveSubject(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
  });
});

describe('subject pictures and colours', () => {
  it('picks a picture from the name, then uses the saved choice', () => {
    expect(matchedArtId('Plumbing')).not.toBe(matchedArtId('Biology'));
    expect(subjectArt('Something new', null)).not.toBeNull();
    expect(subjectArt('Biology', NO_ART)).toBeNull();
    expect(subjectArt('Biology', 'an-old-symbol')).toEqual(subjectArt('Biology', null));
  });

  it('finds a colour on the wheel again', () => {
    for (const hue of [0, 60, 148, 215, 300]) {
      const point = { hue, strength: 0.8 };
      expect(wheelDistance(wheelPointFor(wheelHex(point)), point)).toBeLessThan(0.1);
    }
  });
});
