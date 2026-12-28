import {
  equationIsIncomplete,
  mathHasContent,
  readRuns,
} from '../../../supabase/functions/_shared/math-response';

import { insertion, layout } from './mathKeys';

// Fixed symbols in an untouched key template aren't student working. Keep
// these in the local editor until a slot is filled, including after Undo.
function canonicalTemplate(latex: string) {
  return latex.replace(/\s/g, '').replace(/\\placeholder\{\}/g, '#?')
    .replace(/\^\{2\}/g, '^2').replace('\\mathrm{cosec}', 'cosec');
}

const scaffolds = new Set(
  Object.values(layout).flat()
    .map(([, value]) => insertion(value, '', ''))
    .filter((value) => value.includes('#?'))
    .map(canonicalTemplate),
);

export function emptyTemplate(latex: string) {
  return latex.includes('\\placeholder') &&
    (scaffolds.has(canonicalTemplate(latex)) || !mathHasContent(latex));
}

export function unfinished(latex: string) {
  return !!latex.trim() && !emptyTemplate(latex) && (equationIsIncomplete(latex) ||
    /(?:^|[{=+\-])\s*[\^_]|\\(?:times|cdot|div|leq?|geq?|pm|neq?|approx|to)\s*$/.test(latex));
}

export function incompleteAnswer(...values: (string | undefined)[]) {
  return values.some((value) =>
    value && readRuns(value).some((r) => r.kind === 'math' && unfinished(r.value))
  );
}
