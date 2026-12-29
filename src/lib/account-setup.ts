import { getBoardDisplayName } from './board-scrubber';
import { getLevelsForBoard, getRegionBoards } from './board-level-mapping';
import { curriculumOptions } from './curriculum-options';
import { ALL_LEVELS } from './educational-levels';
import { nextWheelPoint, wheelHex, type WheelPoint } from './setup-colours';
import { CUSTOM, NO_AUTHORITY, studyDefaults, type StudyDefaults } from './study-defaults';
import type { UserSubject } from '@/hooks/useSubjects';

/** Everything a student chooses while setting up. Nothing here talks to the server. */
export interface SetupSubject {
  /** The preset subject's id, or empty for one the student typed. */
  subjectId: string;
  name: string;
  colour: WheelPoint;
  /** A board id, NO_AUTHORITY, CUSTOM or empty when not chosen. */
  board: string;
  customBoard: string;
  /** A level id, CUSTOM or empty when not chosen. */
  level: string;
  customLevel: string;
  /** Names only. Each one is meant to become an exam profile. */
  exams: string[];
}
export interface SetupDraft {
  region: string;
  customRegion: string;
  language: string;
  subjects: SetupSubject[];
}

export const emptySetup: SetupDraft = { region: '', customRegion: '', language: '', subjects: [] };

export function addSubject(draft: SetupDraft, name: string, subjectId = ''): SetupDraft {
  const colour = nextWheelPoint(draft.subjects.map(subject => subject.colour));
  return { ...draft, subjects: [...draft.subjects, { subjectId, name, colour, board: '', customBoard: '', level: '', customLevel: '', exams: [] }] };
}
export const removeSubject = (draft: SetupDraft, name: string): SetupDraft =>
  ({ ...draft, subjects: draft.subjects.filter(subject => subject.name !== name) });
export const editSubject = (draft: SetupDraft, name: string, patch: Partial<SetupSubject>): SetupDraft =>
  ({ ...draft, subjects: draft.subjects.map(subject => subject.name === name ? { ...subject, ...patch } : subject) });

/** Boards for one curriculum. Those used in many countries are kept apart from the local ones. */
export function boardChoices(region: string) {
  const worldwide = region === 'IB' ? ['ib'] : ['ib', 'cie'];
  const local = region && region !== CUSTOM
    ? getRegionBoards(region).map(board => board.id).filter(id => id !== 'other' && !['ib', 'cie'].includes(id))
    : [];
  const named = (ids: string[]) => ids.map(id => ({ id, label: getBoardDisplayName(id) }));
  return { local: named(local), worldwide: named(worldwide) };
}

const generalLevels = ALL_LEVELS.filter(level => level.id !== 'other').map(({ id, label }) => ({ id, label }));
export const levelChoices = (board: string) =>
  board && board !== CUSTOM && board !== NO_AUTHORITY ? getLevelsForBoard(board) : generalLevels;

const fits = (options: { id: string }[], id: string) => !id || id === CUSTOM || options.some(option => option.id === id);

export function chooseBoard(subject: SetupSubject, board: string): SetupSubject {
  const level = fits(levelChoices(board), subject.level) ? subject.level : '';
  return { ...subject, board, customBoard: board === CUSTOM ? subject.customBoard : '', level };
}

/** Changing the curriculum clears boards it does not use, and reports which ones went. */
export function chooseRegion(draft: SetupDraft, region: string): { draft: SetupDraft; cleared: string[] } {
  const { local, worldwide } = boardChoices(region);
  const cleared = new Set<string>();
  const subjects = draft.subjects.map(subject => {
    if (subject.board === NO_AUTHORITY || fits([...local, ...worldwide], subject.board)) return subject;
    cleared.add(getBoardDisplayName(subject.board));
    return { ...subject, board: '', level: '', customLevel: '' };
  });
  return { draft: { ...draft, region, customRegion: region === CUSTOM ? draft.customRegion : '', subjects }, cleared: [...cleared] };
}

export const regionName = (draft: SetupDraft) => draft.region === CUSTOM
  ? draft.customRegion.trim() : curriculumOptions.find(option => option.id === draft.region)?.label ?? '';
export function boardName(subject: SetupSubject): string {
  if (subject.board === CUSTOM) return subject.customBoard.trim();
  return subject.board === NO_AUTHORITY ? 'No exam board' : getBoardDisplayName(subject.board);
}
export function levelName(subject: SetupSubject): string {
  if (subject.level === CUSTOM) return subject.customLevel.trim();
  return levelChoices(subject.board).find(level => level.id === subject.level)?.label ?? '';
}

/** The rows `saveUserSubjects` already accepts. */
export const subjectRows = (draft: SetupDraft): UserSubject[] => draft.subjects.map(subject => ({
  user_id: '', subject_name: subject.name, subject_color: wheelHex(subject.colour), is_custom: !subject.subjectId,
  subject_id: subject.subjectId || undefined, custom_name: subject.subjectId ? undefined : subject.name,
}));

/**
 * The account's study defaults. They hold one board and one level for the whole account, so either is
 * filled in only when every subject shares it.
 */
export function accountDefaults(draft: SetupDraft): StudyDefaults {
  const shared = <K extends 'board' | 'level'>(key: K, custom: 'customBoard' | 'customLevel') => {
    const [first, ...others] = draft.subjects;
    return first && others.every(subject => subject[key] === first[key] && subject[custom].trim() === first[custom].trim())
      ? { id: first[key], text: first[custom].trim() } : { id: '', text: '' };
  };
  const board = shared('board', 'customBoard'), level = shared('level', 'customLevel');
  const usable = (choice: { id: string; text: string }) => choice.id === CUSTOM && !choice.text ? '' : choice.id;
  return {
    ...studyDefaults(),
    region: draft.region === CUSTOM && !draft.customRegion.trim() ? '' : draft.region,
    customRegion: draft.customRegion, language: draft.language,
    board: usable(board), customBoard: board.text, level: usable(level), customLevel: level.text,
  };
}

/** Never persist form sentinels or trust a draft to supply an owner. */
export function setupRows(draft: SetupDraft) {
  return subjectRows(draft).map(({user_id, ...row}, index) => {
    const subject = draft.subjects[index];
    const value = (id: string, custom: string) =>
      (id === CUSTOM ? custom.trim() : id === NO_AUTHORITY ? '' : id) || null;
    return {
      ...row,
      exam_board: value(subject.board, subject.customBoard),
      educational_tier: value(subject.level, subject.customLevel),
      exams: subject.exams.map(name => name.trim()).filter(Boolean),
    };
  });
}
