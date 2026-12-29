/**
 * Display-only helpers for the exam page. Nothing here saves, submits or marks
 * an answer: these functions read what the page already holds and decide which
 * colour or label to show.
 */
import type { CSSProperties } from 'react';
import { fieldHasContent } from '../../supabase/functions/_shared/math-response';
import type { LegacyAnswerDraft } from '@/lib/legacy-response-state';
import { isDrawingAnswer } from '@/components/drawing/DrawDiagramQuestion';
import { isNuclearEquationQuestion } from '@/components/nuclear/nuclear-equation-detector';
import { isQuantitativeSubject } from '@/lib/subjectKind';

// ─── Subject colour ────────────────────────────────────────────────────────

const FALLBACK = '#3B82F6';
const WHITE: Rgb = [255, 255, 255];
const DARK_PAGE: Rgb = [15, 22, 35];
type Rgb = [number, number, number];

function readHex(colour: string | null | undefined): Rgb {
  const hex = (colour ?? '').trim().replace(/^#/, '');
  const full = /^[0-9a-f]{3}$/i.test(hex) ? hex.split('').map(c => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return readHex(FALLBACK);
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}
const css = (c: Rgb) => `rgb(${c.map(Math.round).join(' ')})`;
const mix = (a: Rgb, b: Rgb, share: number) => a.map((v, i) => v * share + b[i] * (1 - share)) as Rgb;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The student's own subject colour, moved towards `towards` only as far as it
 * takes to read clearly against `against`. */
function readable(colour: Rgb, against: Rgb, towards: Rgb, target = 5): Rgb {
  for (let share = 1; share > 0; share -= 0.01) {
    const next = mix(colour, towards, share);
    if (contrast(next, against) >= target) return next;
  }
  return towards;
}

export function examColours(subjectColour: string | null | undefined) {
  const base = readHex(subjectColour);
  const bar = readable(base, WHITE, [0, 0, 0]);
  return {
    bar,
    accentDark: readable(base, DARK_PAGE, WHITE),
    tile: mix(base, WHITE, 0.14),
    tileDark: mix(base, DARK_PAGE, 0.3),
  };
}

/** Custom properties used by src/styles/exam-paper.css. */
export function examColourStyle(subjectColour: string | null | undefined): CSSProperties {
  const c = examColours(subjectColour);
  return {
    '--exam-bar': css(c.bar),
    '--exam-accent-light': css(c.bar),
    '--exam-accent-dark': css(c.accentDark),
    '--exam-tile-light': css(c.tile),
    '--exam-tile-dark': css(c.tileDark),
  } as CSSProperties;
}

// ─── Progress ──────────────────────────────────────────────────────────────

/** done = blue, working = half filled, empty = grey. */
export type PartState = 'done' | 'working' | 'empty';

/** Economics papers currently show a "Final answer" box on essays as well as
 * calculations, so a finished essay would look unfinished. Remove this once the
 * box is limited to calculation questions. */
const skipsWorkingState = (subject: string | null | undefined) => /econom/i.test(subject ?? '');

/** Working is written, but the separate "Final answer" box is still empty. */
export function awaitsFinalAnswer(
  question: { marks: number; question_type: string; question_text?: string; response_definition?: unknown },
  subject: string | null | undefined,
  draft: LegacyAnswerDraft | undefined,
): boolean {
  if (!isQuantitativeSubject(subject) || skipsWorkingState(subject)) return false;
  if ((question.marks ?? 0) < 3 || question.question_type === 'mcq' || question.response_definition) return false;
  if (isNuclearEquationQuestion(question.question_text ?? '')) return false;
  if (!draft?.text || [draft.blanks, draft.table, draft.grid, draft.graph].some(x => x && Object.keys(x).length)) return false;
  const working = draft.text.workingOut;
  return fieldHasContent(working) && !isDrawingAnswer(working) && !fieldHasContent(draft.text.finalAnswer);
}

export function describeProgress(states: PartState[]): string {
  const count = (s: PartState) => states.filter(x => x === s).length;
  const working = count('working');
  if (states.length === 1) {
    return working ? 'working but no final answer' : count('done') ? 'answered' : 'not answered';
  }
  return `${count('done')} of ${states.length} parts answered`
    + (working ? `, ${working} with working but no final answer` : '');
}
