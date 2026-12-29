import { describe, expect, it } from 'vitest';
import {
  accountDefaults, addSubject, boardChoices, boardName, chooseBoard, chooseRegion, editSubject, emptySetup, levelChoices, subjectRows,
} from '@/lib/account-setup';
import { curriculumOptions } from '@/lib/curriculum-options';
import { inkOn, nextWheelPoint, TOO_CLOSE, wheelDistance, wheelHex, wheelPointAt, wheelPosition } from '@/lib/setup-colours';
import { CUSTOM, NO_AUTHORITY, studyPreferenceValues, validStudyDefaults } from '@/lib/study-defaults';
import { subjectLetters } from '@/lib/subject-letters';

const ids = (region: string) => { const { local, worldwide } = boardChoices(region); return [...local, ...worldwide].map(board => board.id); };
const UK = ['aqa', 'edexcel', 'ocr', 'wjec'];
const setup = () => addSubject(addSubject({ ...emptySetup, region: 'GB' }, 'Biology', 'bio'), 'Plumbing');

describe('which exam boards are offered', () => {
  it('offers the UK boards only with the UK curriculum', () => {
    expect(ids('GB')).toEqual([...UK, 'ib', 'cie']);
    for (const { id } of curriculumOptions) if (id !== 'GB') expect(ids(id).filter(board => UK.includes(board)), id).toEqual([]);
    expect(ids('FR')).toEqual(['ib', 'cie']);
    expect(ids('')).toEqual(['ib', 'cie']);
    expect(ids('IB')).toEqual(['ib']);
  });

  it('clears a board the new curriculum does not use, and says which', () => {
    let draft = setup();
    draft = editSubject(draft, 'Biology', { board: 'aqa', level: 'level3_a_level' });
    draft = editSubject(draft, 'Plumbing', { board: NO_AUTHORITY, level: 'professional_cert' });
    const french = chooseRegion(draft, 'FR');
    expect(french.cleared).toEqual(['AQA']);
    expect(french.draft.subjects[0]).toMatchObject({ board: '', level: '' });
    expect(french.draft.subjects[1]).toMatchObject({ board: NO_AUTHORITY, level: 'professional_cert' });
    const kept = chooseRegion(editSubject(draft, 'Biology', { board: 'ib', level: 'level3_diploma' }), 'FR');
    expect(kept.cleared).toEqual([]);
    expect(kept.draft.subjects[0]).toMatchObject({ board: 'ib', level: 'level3_diploma' });
  });

  it('offers the levels of the chosen board and clears one that no longer fits', () => {
    expect(levelChoices('aqa').map(level => level.label)).toEqual(['GCSE', 'AS-Level', 'A-Level']);
    expect(levelChoices(NO_AUTHORITY).map(level => level.id)).not.toContain('level2_gcse');
    const subject = { ...setup().subjects[0], board: 'aqa', level: 'level3_a_level' };
    expect(chooseBoard(subject, 'ocr').level).toBe('level3_a_level');
    expect(chooseBoard(subject, 'ib').level).toBe('');
  });
});

describe('what set-up hands over', () => {
  it('gives saveUserSubjects valid rows with the chosen colours', () => {
    const rows = subjectRows(setup());
    expect(rows[0]).toMatchObject({ subject_id: 'bio', subject_name: 'Biology', is_custom: false });
    expect(rows[1]).toMatchObject({ subject_id: undefined, subject_name: 'Plumbing', custom_name: 'Plumbing', is_custom: true });
    expect(new Set(rows.map(row => row.subject_color)).size).toBe(2);
  });

  it('sets an account-wide board or level only when every subject shares it', () => {
    const one = editSubject(setup(), 'Biology', { board: 'aqa', level: 'level3_a_level' });
    expect(studyPreferenceValues(accountDefaults(one))).toMatchObject({ curriculum_region: 'GB', preferred_exam_board: null, preferred_educational_level: null });
    const both = editSubject(one, 'Plumbing', { board: 'aqa', level: 'level2_gcse' });
    expect(studyPreferenceValues(accountDefaults(both))).toMatchObject({ preferred_exam_board: 'aqa', preferred_educational_level: null });
  });

  it('never produces study defaults that cannot be saved', () => {
    const blank = editSubject(editSubject({ ...setup(), region: CUSTOM }, 'Biology', { board: CUSTOM, level: CUSTOM }), 'Plumbing', { board: CUSTOM, level: CUSTOM });
    expect(validStudyDefaults(accountDefaults(blank), false)).toBe(true);
    expect(boardName({ ...blank.subjects[0], customBoard: ' City Trades ' })).toBe('City Trades');
  });
});

describe('letters and colours', () => {
  it('gives every subject its own letters', () => {
    const letters = subjectLetters(['Mathematics', 'Music', 'Media Studies', 'Marine Science', 'Plumbing', 'Pottery', 'Plastering', '数学', '123']);
    expect(letters.get('Mathematics')).toBe('M');
    expect(letters.get('Music')).toBe('Mu');
    expect(new Set(letters.values()).size).toBe(letters.size);
  });

  it('starts subjects on colours that are easy to tell apart', () => {
    const points: ReturnType<typeof nextWheelPoint>[] = [];
    for (let i = 0; i < 8; i += 1) points.push(nextWheelPoint(points));
    points.forEach((a, i) => points.slice(i + 1).forEach(b => expect(wheelDistance(a, b)).toBeGreaterThan(TOO_CLOSE)));
  });

  it('turns any place on the wheel into a usable colour with readable letters', () => {
    const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    for (let hue = 0; hue < 360; hue += 5) for (const strength of [0, 0.5, 1]) {
      const hex = wheelHex({ hue, strength });
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      const [a, b] = [light(hex), light(inkOn(hex))].sort((x, y) => y - x);
      expect((a + 0.05) / (b + 0.05), `${hue} ${strength}`).toBeGreaterThan(4);
    }
    const { x, y } = wheelPosition({ hue: 200, strength: 0.5 });
    expect(wheelPointAt(x, y)).toMatchObject({ hue: 200 });
    expect(wheelPointAt(3, 0)).toEqual({ hue: 90, strength: 1 });
  });
});
