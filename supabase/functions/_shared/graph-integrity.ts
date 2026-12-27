import { chartAxisLabels, conflictingAxisLabels } from './chart-axis-labels.ts';
import {
  type Curve,
  curve,
  equations,
  extent,
  graphText,
  observations,
  onCurve,
  ordinate,
  plotFunction,
  type Series,
  turningPoints,
} from './graph-curve.ts';
import { proseOnly } from './programming-content.ts';

type Range = [number, number];
const outside = (x: number, [a, b]: Range) => x < a - 1e-8 || x > b + 1e-8;
const subtract = (a: Curve, b: Curve) => a.map((x, i) => x - b[i]) as Curve;
const same = (a: Curve, b: Curve) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);

// Multiplying either equation by a nonzero constant leaves the crossings unchanged.
function sameEquation(a: Curve, b: Curve) {
  const index = b.findIndex((n) => n !== 0);
  if (index < 0 || !a[index]) return false;
  const scale = a[index] / b[index];
  return same(a, b.map((n) => n * scale) as Curve);
}

function roots(fn: Curve): number[] {
  const [c, b, a, d] = fn;
  if (d) {
    // Between consecutive stationary points a cubic is monotonic. Bracket
    // each root within the Cauchy bound, including any repeated root.
    const edge = 1 + Math.max(Math.abs(c), Math.abs(b), Math.abs(a)) / Math.abs(d);
    if (!Number.isFinite(edge) || edge > 1e9) return [];
    const cuts = [-edge, ...turningPoints(fn), edge].sort((a, b) => a - b);
    const found = cuts.filter((x) => Math.abs(ordinate(fn, x)) < 1e-9);
    for (let i = 1; i < cuts.length; i++) {
      let left = cuts[i - 1], right = cuts[i];
      const sign = ordinate(fn, left);
      if (sign * ordinate(fn, right) >= 0) continue;
      for (let k = 0; k < 64; k++) {
        const mid = (left + right) / 2;
        if (sign * ordinate(fn, mid) > 0) left = mid;
        else right = mid;
      }
      found.push((left + right) / 2);
    }
    return found;
  }
  if (!a) return b ? [-c / b] : [];
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return [];
  if (!discriminant) return [-b / (2 * a)];
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(discriminant)) / 2;
  return [q / a, c / q].sort((x, y) => x - y);
}

// A direction to draw *on* a supplied chart is different from a request
// to construct a fresh graph, or a task using an interactive plotting tool.
function needsOverlay(text: string) {
  const clauses = text.split(/[!;?]|\.(?!\d)/);
  return clauses.some((part) =>
    !/\b(?:your own|your copy|on paper|without drawing|do not (?:draw|plot)|sans tracer|sin trazar|draw(?:ing)? (?:a |any |your )?(?:conclusions?|inferences?)|drawing on (?:the|this) (?:chart|graph))\b/i
      .test(part) && (
        /\b(?:draw(?:ing)?|plot(?:ting)?|sketch(?:ing)?|mark(?:ing)?|add(?:ing)?|label|annotate)\b.{0,100}?\b(?:on(?:to)?|to) (?:the|this|that) (?:same |given |provided )?(?:set of )?(?:graph|curve|chart|axes|grid)\b/i
          .test(part) ||
        /\bon (?:the|this) (?:same |given |provided )?(?:set of )?(?:graph|chart|curve|axes|grid)\b.{0,42}?\b(?:draw|plot|sketch|mark|add|label|annotate)\b/i
          .test(part) ||
        /\b(?:draw(?:ing)?|plot(?:ting)?|add(?:ing)?)\s+(?:a |the )?(?:tangent (?:at|to)|line of best fit)\b/i.test(
          part,
        ) ||
        /\b(?:tracer?|placer?|dessiner?|traza[r]?|marca[r]?|dibuja[r]?).{0,75}?(?:sur (?:le|la|ce|cette) (?:graphique|courbe|repère)|(?:sobre|en) (?:la|el) gr[aá]fic[ao])/i
          .test(part)
      )
  );
}

function domains(text: string) {
  const normal = text.replace(
    /(?:\bx\s*(?:∈|in)|\b(?:interval|domain))\s*([\[(])\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*([\])])/gi,
    (_, left, lo, hi, right) => [lo, left === '[' ? '≤' : '<', 'x', right === ']' ? '≤' : '<', hi].join(' '),
  );
  const bounds = /(-?\d+(?:\.\d+)?)\s*([≤<])\s*x\s*([≤<])\s*(-?\d+(?:\.\d+)?)/g;
  const scopes = [...normal.matchAll(bounds)].map((match) => {
    const lo = Number(match[1]), hi = Number(match[4]);
    const before = normal.slice(0, match.index);
    const task = /\b(?:solutions?|solve|roots?|intersections?|intercepts?|résoudre|resolver)\b/i.test(before) ||
      !/\b(?:plot(?:ted)?|shown?|displayed|drawn|graphs?|curves?|graphique|courbe|gr[aá]fic[ao])\b/i.test(before);
    return {
      lo,
      hi,
      task,
      within: (x: number) => (match[2] === '<' ? lo < x : lo <= x) && (match[3] === '<' ? x < hi : x <= hi),
    };
  });
  const plot = scopes.find((s) => !s.task);
  const task = scopes.find((s) => s.task) ??
    (/\b(?:within|in|for) the (?:given|shown|plotted) (?:domain|interval|range)\b/i.test(text) ? plot : undefined);
  return { plot, task };
}

function targetEquation(text: string) {
  // Read both complete sides. Never mistake the displayed y = f(x) for
  // the equation pupils are asked to solve or truncate an unknown term.
  for (const candidate of text.split(/[;:!?\n]|[,.](?!\d)/).reverse()) {
    const match =
      /(?:^|\b(?:of|equation|solve|solutions? (?:to|of)|de|équation|ecuación|résoudre|resolver|graphiquement|gráficamente|graphically))\s*([\dx ()^+*/.\-]{1,160})\s*=\s*([\dx ()^+*/.\-]{1,160})(?=$|\s+(?:using|by|for|to|within|on|in|where|pour|sur|en|para)\b)/i
        .exec(candidate);
    if (!match) continue;
    const left = curve(match[1]), right = curve(match[2]);
    if (
      left && right && (left[1] !== right[1] || left[2] !== right[2] || left[3] !== right[3]) &&
      // "at x = 3" or "x = 3" can be a supplied abscissa.
      !(match[1].trim() === 'x' && !right.slice(1).some(Boolean))
    ) return subtract(left, right);
  }
}

function unitIssues(text: string, chart: unknown) {
  const issues: string[] = [];
  const { xLabel, yLabel } = chartAxisLabels(chart);
  if (conflictingAxisLabels(chart)) issues.push('The graph has conflicting labels for the same axis.');
  if (xLabel === 'y' || yLabel === 'x') issues.push('Check the swapped x and y axis labels.');
  // Compare explicitly stated units for the same quantity. Do not guess
  // units from the course or assume the requested answer uses display units.
  const unit = (s: string) =>
    graphText(s).trim()
      .replace(/\b(?:sec(?:onds?)?)\b/i, 's').replace(/\bminutes?\b/i, 'min').replace(/\bhours?\b/i, 'h')
      .replace(/\bmet(?:res?|ers?)\b/i, 'm').replace(/\s+|\^/g, '');
  for (const label of [xLabel, yLabel]) {
    const parts = /^([\p{L} ]{1,40}?)\s*(?:\(|\/|\[)\s*([^()\[\]]{1,16})[)\]]?$/u.exec(label ?? '');
    if (!parts) continue;
    for (const clause of text.split(/[.!?\n]/)) {
      if (!/\b(?:plots?|plotted|graph|axis|axes|gr[aá]fic[ao]|graphique|courbe)\b/i.test(clause)) continue;
      const stated = new RegExp('\\b' + parts[1].trim() + '\\s*[(\\[]([^()\\[\\]]{1,16})[)\\]]', 'i').exec(clause);
      if (stated && unit(stated[1]) !== unit(parts[2])) {
        issues.push(
          'The graph units for ' + parts[1] + ' differ from the task. Check axis labels and values together.',
        );
      }
    }
  }
  return issues;
}

// Inspect only a complete list of numerical x answers. Do not interpret
// intermediate working, accepted ranges or a particular approximation
// convention as a set of mandatory exact solutions.
function wrongReadings(raw: unknown, required: number[], width: number) {
  if (
    typeof raw !== 'string' || !required.length ||
    /±|\\pm\b|\b(?:accept|tolerance|between|range|allow|alternative|ecf|accuracy)\b/i.test(raw)
  ) return false;
  const headline = graphText(proseOnly(raw).split('\n', 1)[0]).trim().replace(/\.$/, '');
  if (!/^x\s*(?:[=≈]|\\approx)\s*/i.test(headline)) return false;
  const parts = headline.split(/\s*(?:[,;]|\b(?:and|or|et|ou|y|o)\b)\s*/i);
  if (parts.length !== required.length) return false;
  const readings = parts.map((p) => p.replace(/^x\s*(?:[=≈]|\\approx)\s*/i, ''));
  if (!readings.every((p) => /^-?\d+(?:\.\d+)?$/.test(p))) return false;
  const sorted = [...required].sort((a, b) => a - b);
  return readings.sort((a, b) => Number(a) - Number(b)).some((p, i) => {
    // Abstain on deviations smaller than a minor graph division or the
    // precision of the supplied approximate numeral.
    const step = 10 ** -(p.split('.')[1]?.length ?? 0);
    return Math.abs(Number(p) - sorted[i]) > Math.max(width / 30, step) + 1e-8;
  });
}

/** Inspect static charts after structural validation, before repair or publication. */
export function graphIntegrityIssues(
  raw: string,
  chart: any,
  options: { interactive?: boolean; scheme?: unknown } = {},
): string[] {
  if (!chart || typeof chart !== 'object') return [];
  const text = graphText(proseOnly(raw || '')).replace(/\s+/g, ' ').trim();
  const issues: string[] = [];
  if (!options.interactive && needsOverlay(text)) {
    issues.push(
      'This chart has no drawing controls. Supply the required plots and ask for a reading, or use a supported plotting task.',
    );
  }
  if (chart.type !== 'line_chart' || !Array.isArray(chart.datasets) || !chart.datasets.length) return issues;
  const series: Series[] = chart.datasets;
  if (
    series.some((s) =>
      typeof s?.label !== 'string' || !Array.isArray(s.data) || !s.data.length ||
      s.data.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    )
  ) return issues;
  issues.push(...unitIssues(text, chart));
  const axes: { x?: Range; y?: Range } = {};
  for (const axis of ['x', 'y'] as const) {
    const bounds = chart['domain' + axis.toUpperCase()];
    if (bounds === undefined) continue;
    if (!Array.isArray(bounds) || bounds.length !== 2 || !bounds.every(Number.isFinite) || bounds[0] >= bounds[1]) {
      issues.push('Use two increasing finite bounds for the ' + axis + '-axis.');
    } else {
      axes[axis] = [bounds[0], bounds[1]];
      if (series.some((s) => s.data.some((p) => outside(p[axis], axes[axis]!)))) {
        issues.push('The ' + axis + '-axis clips plotted data. Align the range and supplied points.');
      }
    }
  }

  const stated = equations(text);
  const declared =
    /\b(?:graph|curve|courbe|gr[aá]fic[ao]|graphique)\s+(?:(?:of|de|shows|represents|represents the function|représente)\s+)?(?:y|[fgh]\(x\))\s*=|\b(?:y|[fgh]\(x\))\s*=[-+.\d()x ^*]{1,160}\s+is (?:plotted|shown|drawn)/i
      .test(text);
  const plots = series.map((s) => {
    const named = plotFunction(chart, s);
    const fn = named ??
      (!observations(chart, s) && series.length === 1 && declared && stated.length === 1 ? stated[0] : null);
    const range = extent(s.data.map((p) => p.x));
    if (fn && !s.data.every((p) => onCurve(fn, p))) {
      issues.push(
        'Plotted coordinates disagree with the stated function. Recalculate every point from the same equation.',
      );
    }
    if (!named && fn && (fn[2] || fn[3])) {
      const xs = s.data.map((p) => p.x).sort((a, b) => a - b);
      if (xs.some((x, i) => i > 0 && x - xs[i - 1] > (range[1] - range[0]) / 64)) {
        issues.push('Label the series with its full function equation for accurate sampling between points.');
      }
    }
    if (fn && axes.y && turningPoints(fn).some((x) => !outside(x, range) && outside(ordinate(fn, x), axes.y!))) {
      issues.push('The y-axis clips a turning point between the sampled coordinates.');
    }
    return { fn, range };
  });
  const single = plots.length === 1 ? plots[0] : undefined;
  const challenge = /\b(?:whether|if|correct|claim|determine which|which of|vrai|faux|verdadero|falso)\b/i.test(text);
  if (declared && !challenge && stated.length === 1 && plots.every((p) => p.fn && !same(p.fn, stated[0]))) {
    issues.push('The graph function in the question differs from the plotted series labels.');
  }
  if (single?.fn && !challenge) {
    const point =
      /\b(?:passes through|contains the point|goes through)\s*(?:[A-Z]\s*)?\(\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*\)/i
        .exec(text);
    if (point && !onCurve(single.fn, { x: Number(point[1]), y: Number(point[2]) })) {
      issues.push('The given point does not lie on the stated graph.');
    }
  }

  const { plot, task } = domains(text);
  if (
    plot && declared && single &&
    (plot.lo >= plot.hi || outside(plot.lo, single.range) || outside(plot.hi, single.range))
  ) {
    issues.push('The series does not cover its stated plotting domain.');
  }

  if (
    challenge ||
    !/\b(?:graphs?|graphically|graphique(?:ment)?|courbe|gr[aá]fic[ao](?:mente)?|intersections?|intercepts?|curves?)\b/i
      .test(text) ||
    /\b(?:extrapolat\w*|extrapol\w*|outside the|algebraic\w*|whether|if possible|no (?:real )?solutions?)\b/i.test(text)
  ) return issues;
  if (single && /\b(?:read|estimate|from|using|use|lire|estimar)\b/i.test(text)) {
    const at = /\b(?:when|at|for|pour|para)\s+x\s*=\s*(-?\d+(?:\.\d+)?)(?![\d*/^])/i.exec(text);
    if (at && outside(Number(at[1]), single.range)) issues.push('The graph stops before the requested x-coordinate.');
  }
  const known = plots.flatMap((p) => p.fn ? [{ ...p, fn: p.fn }] : []);
  if (!known.length || known.length !== plots.length || known.length > 2) return issues;
  let [primary, other] = known;
  const target = targetEquation(text);
  const crossings = /\b(?:intersections?|intersect|cross(?:es)?|meet|se coupent|cortan)\b/i.test(text);
  const intercepts = /\b(?:roots?|zeros?|x[- ]intercepts?|x[- ]axis|racines?|raíces)\b/i.test(text);
  const graphical = /\b(?:estimat\w*|graphically|using|from|use|by drawing|graphiquement|gráficamente)\b/i.test(text);
  let required: number[] = [];
  let both = false;
  if (target && graphical) {
    required = roots(target);
    if (other && sameEquation(other.fn, target) && !sameEquation(primary.fn, target)) {
      [primary, other] = [other, primary];
    }
    both = !sameEquation(primary.fn, target);
    if (both && !options.interactive && (!other || !sameEquation(subtract(primary.fn, other.fn), target))) {
      issues.push(
        'Supply the matching comparison line or curve so the requested equation can be solved graphically without drawing on a static image.',
      );
    }
  } else if (crossings && other && !intercepts) {
    required = roots(subtract(primary.fn, other.fn));
    both = true;
  } else if (single && intercepts) required = roots(primary.fn);
  else if (single && /\by[- ](?:axis|intercept)\b/i.test(text)) required = [0];
  else if (single && /\b(?:turning point|vertex|minimum point|maximum point)\b/i.test(text)) {
    required = turningPoints(primary.fn);
  }

  if (task) required = required.filter(task.within);
  if (/\bpositive (?:root|solution|value of x)/i.test(text)) required = required.filter((x) => x > 0);
  if (/\bnegative (?:root|solution|value of x)/i.test(text)) required = required.filter((x) => x < 0);
  if (required.length > 1 && /\b(?:larger|greater|largest|greatest) (?:root|solution|value of x)/i.test(text)) {
    required = [Math.max(...required)];
  }
  if (required.length > 1 && /\b(?:smaller|smallest) (?:root|solution|value of x)/i.test(text)) {
    required = [Math.min(...required)];
  }
  if (
    required.length > 1 && /\b(?:one|a|an|smaller|larger|first|second) (?:root|solution|intersection)\b/i.test(text)
  ) return issues;
  const [left, right] = axes.x ?? extent(plots.flatMap((p) => p.range));
  if (
    (target || intercepts || crossings) && !/±|\\pm\b|\b(?:tolerance|within)\b/i.test(text) &&
    wrongReadings(options.scheme, required, right - left)
  ) {
    issues.push(
      'The private x-values disagree with the displayed graph. Recalculate the readings and state the permitted tolerance.',
    );
  }
  const readings = [...required].sort((a, b) => a - b);
  // Distinct readings closer than one pixel even on a 1000 px chart
  // cannot be resolved on the player or print view.
  if (readings.some((x, i) => i && x - readings[i - 1] > 1e-8 && x - readings[i - 1] < (right - left) / 1000)) {
    issues.push('The requested readings are too close for this scale. Choose a narrower graph range.');
  }
  for (const x of required) {
    if (
      ![primary, ...(both && other ? [other] : [])].every((p) => !outside(x, p.range)) || axes.x && outside(x, axes.x)
    ) {
      issues.push(
        'A required graphical reading at x ≈ ' + Number(x.toPrecision(5)) +
          ' lies outside the plotted domain. Extend the relevant series and axes.',
      );
    } else if (axes.y && outside(ordinate(primary.fn, x), axes.y)) {
      issues.push('A required graphical reading lies outside the y-axis range.');
    }
  }
  return [...new Set(issues)];
}
