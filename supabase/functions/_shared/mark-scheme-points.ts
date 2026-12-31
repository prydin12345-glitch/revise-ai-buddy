/** Splits a mark scheme into its points, but only when every mark is accounted for. Otherwise it is shown as written. */
export interface MarkPoint {
  text: string;
  worth: number;
  /** Null when only the question's total was saved, so nobody knows which points earned it. */ earned:
    | number
    | null;
}
type Allocated = { text: string; worth: number };

const cents = (value: number) => Math.round(value * 100);
const total = (points: { worth: number }[]) => points.reduce((sum, point) => sum + cents(point.worth), 0);
const tidy = (text: string) => text.trim().replace(/^[•\-–*;,.\s]+/, '').replace(/^\d{1,2}[.)]\s+/, '').trim();
/** Never cut a formula in half. */
const whole = (text: string) =>
  (text.match(/\\\(/g) ?? []).length === (text.match(/\\\)/g) ?? []).length &&
  (text.match(/\\\[/g) ?? []).length === (text.match(/\\\]/g) ?? []).length &&
  (text.match(/\$/g) ?? []).length % 2 === 0;

/** "Water enters by osmosis (1). The cell becomes turgid (1)." */
function bracketed(scheme: string): Allocated[] {
  const points: Allocated[] = [], mark = /\s[([](\d{1,2}(?:\.\d{1,2})?)(?:\s*marks?)?[)\]](?=[\s.;,]|$)/gi;
  let from = 0;
  for (let match = mark.exec(scheme); match; match = mark.exec(scheme)) {
    points.push({ text: tidy(scheme.slice(from, match.index)), worth: Number(match[1]) });
    from = match.index + match[0].length;
  }
  return tidy(scheme.slice(from)) ? [] : points;
}

/** "M1: 34 ÷ 40 × 100", or "85% [A1]", one on each line. The code stays: it says what kind of mark it is. */
function coded(scheme: string): Allocated[] {
  const lines = scheme.split(/\r?\n/).map(tidy).filter(Boolean);
  const points = lines.map((line) => {
    const code = /^[([]?[A-Z]([1-9])[)\]]?\s*[:\-–]\s*\S/.exec(line) ??
      /\S\s+[([][A-Z]([1-9])[)\]]\.?$/.exec(line);
    return code && { text: line, worth: Number(code[1]) };
  });
  return points.every(Boolean) ? points as Allocated[] : [];
}

export function splitMarkScheme(scheme: string | null | undefined, marks: number): Allocated[] | null {
  const text = scheme?.replace(/^\s*mark(?:ing)? scheme\s*:?\s*/i, '').trim();
  if (!text || !(marks > 0) || /^[[{]/.test(text)) return null;
  for (const points of [bracketed(text), coded(text)]) {
    if (
      points.length && total(points) === cents(marks) &&
      points.every((point) => point.worth > 0 && point.text && whole(point.text))
    ) return points;
  }
  // A one-mark answer is its own point.
  return marks === 1 && !/\n/.test(text) && text.length <= 160 && whole(text) &&
      !/[([]\d+(?:\s*marks?)?[)\]]\s*\.?$/.test(text)
    ? [{ text, worth: 1 }]
    : null;
}

/** Marks saved for each point. Used only if they agree with the released score. */
export function savedPoints(saved: unknown, marks: number, score: number | null | undefined): MarkPoint[] | null {
  if (!Array.isArray(saved) || !saved.length || typeof score !== 'number') return null;
  const exact = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && cents(n) / 100 === n;
  if (
    !exact(marks) || !exact(score) ||
    !saved.every((p) => typeof p?.text === 'string' && exact(p.worth) && exact(p.earned))
  ) return null;
  const points = saved.map(({ text, worth, earned }) => ({ text: text.trim(), worth, earned }));
  const sound = points.every(({ text, worth, earned }) => text && worth > 0 && earned >= 0 && earned <= worth);
  return sound && total(points) === cents(marks) &&
      points.reduce((sum, point) => sum + cents(point.earned), 0) === cents(score)
    ? points
    : null;
}

export function markPoints(
  scheme: string | null | undefined,
  marks: number,
  score: number | null | undefined,
  saved?: unknown,
): MarkPoint[] | null {
  const known = savedPoints(saved, marks, score);
  if (known) return known;
  const points = splitMarkScheme(scheme, marks);
  if (!points) return null;
  // Full marks and no marks leave no doubt about any point. Anything between does, unless there is only one.
  return points.map((point) => ({
    ...point,
    earned: typeof score !== 'number'
      ? null
      : score >= marks
      ? point.worth
      : score === 0
      ? 0
      : points.length === 1
      ? score
      : null,
  }));
}

/** The model supplies only awards. The saved scheme owns the text, order and limits. */
export function awardedPoints(
  scheme: string | null,
  marks: number,
  score: number,
  awards: unknown,
  increment: number,
) {
  const points = splitMarkScheme(scheme, marks);
  if (!points) return null;
  if (score === marks || score === 0 || points.length === 1) {
    return savedPoints(points.map((p) => ({ ...p, earned: score === marks ? p.worth : score })), marks, score);
  }
  if (
    !Array.isArray(awards) || awards.length !== points.length ||
    !awards.every((n) => typeof n === 'number' && cents(n) % cents(increment) === 0)
  ) return null;
  return savedPoints(points.map((p, i) => ({ ...p, earned: awards[i] })), marks, score);
}
