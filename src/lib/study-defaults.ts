import { countryId, countryOptions, curriculumId, curriculumOptions, normaliseLanguageTag } from './curriculum-options';
import { EXAM_BOARD_OPTIONS } from './board-scrubber';
import { getRegionBoards, getLevelsForBoard } from './board-level-mapping';
import { ALL_LEVELS } from './educational-levels';
import type { UserPreferences } from '@/hooks/useUserPreferences';

export const CUSTOM = '__custom__';
export const NO_AUTHORITY = '__none__';

export interface StudyDefaults {
  residence: string;
  region: string;
  board: string;
  level: string;
  language: string;
  customResidence: string;
  customRegion: string;
  customBoard: string;
  customLevel: string;
}

interface Option { id: string; label: string }
const boardOption = (board: { id: string; name: string }) => ({ id: board.id, label: board.name });
const allBoards = EXAM_BOARD_OPTIONS.filter(board => board.id !== 'other').map(boardOption);
const generalLevels = ALL_LEVELS.filter(option => option.id !== 'other');
const allLevels = [...getLevelsForBoard(null), ...generalLevels];

function identify(options: Option[], value?: string | null) {
  const text = value?.trim();
  if (!text) return '';
  return options.find(option => option.id === text || option.label === text)?.id ?? CUSTOM;
}

export function studyDefaults(prefs?: Partial<UserPreferences> | null, country?: string | null): StudyDefaults {
  const residence = identify(countryOptions, countryId(country) ?? country);
  const region = identify(curriculumOptions, curriculumId(prefs?.curriculum_region) ?? prefs?.curriculum_region);
  const board = identify(allBoards, prefs?.preferred_exam_board);
  const level = identify(allLevels, prefs?.preferred_educational_level);
  return {
    residence, region, board: board || (prefs?.preferred_exam_board === null ? NO_AUTHORITY : ''), level,
    language: prefs?.language ?? '',
    customResidence: residence === CUSTOM ? country! : '',
    customRegion: region === CUSTOM ? prefs!.curriculum_region! : '',
    customBoard: board === CUSTOM ? prefs!.preferred_exam_board! : '',
    customLevel: level === CUSTOM ? prefs!.preferred_educational_level! : '',
  };
}

export function authorityOptions(draft: StudyDefaults) {
  const region = draft.region === CUSTOM ? draft.customRegion || CUSTOM : draft.region;
  const options = getRegionBoards(region).filter(board => board.id !== 'other').map(boardOption);
  // A legacy default remains visible until the user deliberately changes their curriculum.
  const current = allBoards.find(board => board.id === draft.board);
  if (current && !options.some(o => o.id === current.id)) options.push(current);
  return options;
}

export function qualificationOptions(draft: StudyDefaults) {
  const boards = draft.board && draft.board !== NO_AUTHORITY && draft.board !== CUSTOM
    ? [draft.board] : authorityOptions(draft).map(b => b.id);
  const levels = boards.flatMap(getLevelsForBoard);
  const options = Array.from(new Map([...levels, ...generalLevels].map(l => [l.id, l])).values());
  const current = allLevels.find(level => level.id === draft.level);
  if (current && !options.some(o => o.id === current.id)) options.push(current);
  return options;
}

export function changeStudyDefaults(draft: StudyDefaults, patch: Partial<StudyDefaults>): StudyDefaults {
  const next = { ...draft, ...patch };
  const changedCurriculum = next.region !== draft.region ||
    (next.region === CUSTOM && next.customRegion !== draft.customRegion);
  if (changedCurriculum) {
    // Clear the two dependent fields together. A custom label has no reliable
    // compatibility information, so ask the student to choose again.
    if (!authorityOptions({ ...next, board: '' }).some(b => b.id === next.board)) {
      next.board = draft.board === NO_AUTHORITY ? NO_AUTHORITY : '';
      next.customBoard = '';
    }
  }
  if (changedCurriculum || next.board !== draft.board || next.customBoard !== draft.customBoard) {
    const compatible = qualificationOptions({ ...next, level: '' }).some(l => l.id === next.level);
    if (!compatible || (changedCurriculum && ['level1', 'level2', 'level3'].includes(next.level))) {
      next.level = '';
      next.customLevel = '';
    }
  }
  return next;
}

const valueOf = (id: string, custom: string) => id === CUSTOM ? custom.trim() : id;
export const residenceValue = (draft: StudyDefaults) => {
  const value = valueOf(draft.residence, draft.customResidence);
  return countryId(value) ?? (value || null);
};

export function studyPreferenceValues(draft: StudyDefaults) {
  const region = valueOf(draft.region, draft.customRegion);
  return {
    curriculum_region: curriculumId(region) ?? (region || null),
    preferred_exam_board: draft.board === NO_AUTHORITY ? null : valueOf(draft.board, draft.customBoard) || null,
    preferred_educational_level: valueOf(draft.level, draft.customLevel) || null,
    language: normaliseLanguageTag(draft.language) || null,
  };
}

export function validStudyDefaults(draft: StudyDefaults, requireStudy: boolean) {
  const values = studyPreferenceValues(draft);
  if (draft.language && !values.language) return false;
  if (draft.residence === CUSTOM && !residenceValue(draft)) return false;
  if ((requireStudy || draft.region === CUSTOM) && !values.curriculum_region) return false;
  if ((requireStudy || draft.board === CUSTOM) && !values.preferred_exam_board && draft.board !== NO_AUTHORITY) return false;
  if ((requireStudy || draft.level === CUSTOM) && !values.preferred_educational_level) return false;
  return true;
}
