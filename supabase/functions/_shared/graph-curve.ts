import { evaluate, type GraphPoint } from './math-engine.ts';
import { mathText, polynomial } from './maths-polynomial.ts';
import { chartAxisLabels } from './chart-axis-labels.ts';

export interface Series {
  label: string;
  data: GraphPoint[];
}
export interface LinePlot {
  datasets: Series[];
  caption?: string;
  xLabel?: string;
  yLabel?: string;
}
export type Curve = [number, number, number, number]; // coefficients in ascending powers

export function graphText(raw: string) {
  if (typeof raw !== 'string') return '';
  return mathText(raw.replace(/³/g, '^3').replace(/\\(?:leq?|geq?)\b/g, (op) => op.startsWith('\\l') ? '≤' : '≥'))
    .replace(/\^\{([23])\}/g, '^$1').replace(/<=/g, '≤').replace(/>=/g, '≥');
}

// Reject unrecognised terms. The broader sketch parser permits illustrative
// defaults, which must never enter the drawing of a supplied function.
export function curve(raw: string): Curve | null {
  const expression = raw.trim();
  if (!expression || expression.length > 160 || /[^x\d.\s+*/^()-]|\d\s+\d|x\s*\d/.test(expression)) return null;
  const cubic = expression.match(/^([+-]?)\s*(?:(\d+(?:\.\d+)?)\s*\*?\s*)?x\s*\^3(?=\s*[+-]|$)/);
  const a = cubic ? Number(cubic[1] + (cubic[2] ?? 1)) : 0;
  const rest = polynomial(expression.slice(cubic?.[0].length ?? 0).trim() || '0', 'x');
  return rest && Math.abs(a) <= 1e8 ? [...rest, a] : null;
}

export function equations(text: string): Curve[] {
  const found: Curve[] = [];
  for (const match of text.matchAll(/\b(?:y|[fgh]\(x\))\s*=\s*/g)) {
    const rhs = text.slice(match.index! + match[0].length, match.index! + match[0].length + 162)
      .split(
        /[,\.](?!\d)|[;:!?\n]|\s+(?:for|with|on|where|is|are|and|over|from|to|pour|sur|et|para|en|desde|est|se|passes|contains|goes)\b/i,
        1,
      )[0];
    const fn = curve(rhs);
    if (fn) found.push(fn);
  }
  return found;
}

export function observations(chart: LinePlot, series: Series) {
  const { xLabel, yLabel } = chartAxisLabels(chart);
  // Never interpolate between observations or distance–time waypoints.
  return /\b(?:measured|observed|experimental|measurements|piecewise|discrete|time|temps|tiempo|distance|distancia|données|mesures|datos|mediciones)\b/i
    .test([chart.caption, series.label, xLabel, yLabel].join(' '));
}

export function plotFunction(chart: LinePlot, series: Series) {
  if (observations(chart, series)) return null;
  const label = equations(graphText(series.label));
  const candidates = label.length || chart.datasets.length !== 1 ? label : equations(graphText(chart.caption ?? ''));
  return candidates.length === 1 ? candidates[0] : null;
}

export const ordinate = (coefficients: Curve, x: number) => evaluate({ type: 'polynomial', coefficients }, x)!;

export function onCurve(fn: Curve, { x, y }: GraphPoint) {
  const expected = ordinate(fn, x);
  // Coordinate samples routinely arrive rounded to two decimal places.
  return Number.isFinite(expected) && Math.abs(expected - y) <= 0.005 + 1e-10 * Math.abs(expected);
}

export function turningPoints([, b, a, c]: Curve) {
  if (!c) return a ? [-b / (2 * a)] : [];
  const d = a * a - 3 * b * c;
  return d > 0 ? [(-a - Math.sqrt(d)) / (3 * c), (-a + Math.sqrt(d)) / (3 * c)] : [];
}

// Evaluate the actual equation, never a smoothing spline. This is a display
// projection only, so saved measurements, point indices and domains survive.
export function displaySeries(chart: LinePlot, series: Series) {
  const fn = plotFunction(chart, series);
  if (!fn || !(fn[2] || fn[3]) || series.data.length < 2 || !series.data.every((p) => onCurve(fn, p))) {
    return series.data;
  }
  const xs = new Set(series.data.map((p) => p.x));
  const [lo, hi] = extent([...xs]);
  if (!(hi > lo) || !Number.isFinite(hi - lo)) return series.data;
  for (let i = 1; i < 256; i++) xs.add(lo + (hi - lo) * i / 256);
  for (const x of turningPoints(fn)) if (x > lo && x < hi) xs.add(x);
  const result = [...xs].sort((a, b) => a - b).map((x) => ({ x, y: ordinate(fn, x) }));
  return result.every(({ y }) => Number.isFinite(y)) ? result : series.data;
}

export function extent(values: number[]): [number, number] {
  return values.reduce<[number, number]>(([min, max], v) => [Math.min(min, v), Math.max(max, v)], [
    Infinity,
    -Infinity,
  ]);
}
