export interface MathsIntegrityRow {
  question_number?: string | number | null;
  root_question_number?: string | number | null;
  parent_question_number?: string | number | null;
  question_text?: unknown;
  question_latex?: unknown;
  context?: unknown;
  task?: unknown;
  correct_answer?: unknown;
  worked_solution?: unknown;
}

export interface MathsContentIssue {
  questionNumber: string;
  code: 'incorrect_vector_distance' | 'incorrect_log_transform';
  detail: string;
}

type Polynomial = [constant: number, linear: number, quadratic: number];
const scalar = (value: number): Polynomial => [value, 0, 0];
const add = (a: Polynomial, b: Polynomial, sign = 1): Polynomial =>
  [a[0] + sign * b[0], a[1] + sign * b[1], a[2] + sign * b[2]];
const scale = (a: Polynomial, factor: number): Polynomial => [a[0] * factor, a[1] * factor, a[2] * factor];
const equal = (a: Polynomial, b: Polynomial) => a.every((n, i) => Math.abs(n - b[i]) <= 1e-8 * Math.max(1, Math.abs(n), Math.abs(b[i])));
const square = ([a, b]: Polynomial): Polynomial => [a * a, 2 * a * b, b * b];

const rawText = (value: unknown): string => typeof value === 'string' ? value.slice(0, 12000) : '';

function mathText(text: string): string {
  return text
    .replace(/\\begin\{([pbvBV]?matrix|array)\}(?:\{[clr]+\})?([^]*?)\\end\{\1\}/g,
      (_match, _environment, entries: string) => `(${entries.replace(/\\\\|&/g, ',')})`)
    .replace(/[−–—]/g, '-')
    .replace(/²/g, '^2')
    .normalize('NFKC')
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\(?:mathbf|mathrm|mathit|boldsymbol|text|vec|overrightarrow|operatorname)\{([^{}]+)\}/g, '$1')
    .replace(/\\(?:mathbf|mathrm|mathit|boldsymbol|vec)\s+([A-Za-z])\b/g, '$1')
    .replace(/_\{([A-Za-z0-9]+)\}/g, '_$1')
    .replace(/\\(?:cdot|times)\b|[×·]/g, '*')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\(?:ln|exp|sqrt)\b/g, match => match.slice(1))
    .replace(/\\log\s*_\s*(?:\{e\}|e\b)/g, 'ln ')
    .replace(/\\frac\{([+-]?\d+(?:\.\d+)?)\}\{([+-]?\d+(?:\.\d+)?)\}/g, '($1/$2)')
    .replace(/\\\(|\\\[|\$\$?/g, ' ')
    .replace(/\\\)|\\\]/g, ' ');
}

/** Parse only arithmetic polynomials in one variable. No code, symbolic
 * assumptions or unsupported functions enter the numerical comparison. */
function polynomial(expression: string, variable: string): Polynomial | null {
  const source = expression.trim().replace(/\{/g, '(').replace(/\}/g, ')');
  if (!source || source.length > 180) return null;
  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[A-Za-z]+|[+*/^()-]|\S/g) ?? [];
  if (tokens.length > 65) return null;
  let i = 0;
  const take = (token: string) => {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  };
  const takeSign = () => {
    if (take('-')) return -1;
    take('+');
    return 1;
  };
  const termStarts = (token?: string) => token !== undefined &&
    (token === variable || token === '(' || token === 'ln' || /^(?:\d|\.\d)/.test(token));
  const multiply = (a: Polynomial, b: Polynomial): Polynomial | null => {
    const tooHigh = a[2] !== 0 && (b[1] !== 0 || b[2] !== 0) || b[2] !== 0 && a[1] !== 0;
    return tooHigh ? null : [a[0] * b[0], a[0] * b[1] + a[1] * b[0], a[0] * b[2] + a[1] * b[1] + a[2] * b[0]];
  };
  function atom(): Polynomial | null {
    if (take('(')) {
      const enclosed = sum();
      return take(')') ? enclosed : null;
    }
    if (take(variable)) return [0, 1, 0];
    if (take('ln')) {
      const arg = atom();
      return arg && arg[0] > 0 && arg[1] === 0 && arg[2] === 0 ? scalar(Math.log(arg[0])) : null;
    }
    const token = tokens[i];
    if (!token || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) return null;
    i++;
    return scalar(Number(token));
  }
  function factor(): Polynomial | null {
    const sign = takeSign();
    const value = atom();
    if (!value) return null;
    if (!take('^')) return scale(value, sign);
    const bracket = take('(');
    if (!take('2') || (bracket && !take(')'))) return null;
    const squared = multiply(value, value);
    return squared && scale(squared, sign);
  }
  function product(): Polynomial | null {
    let result = factor();
    while (result) {
      const divided = take('/');
      if (!divided && !take('*') && !termStarts(tokens[i])) break;
      const other = factor();
      if (!other) return null;
      if (divided) {
        if (!other[0] || other[1] || other[2]) return null;
        result = scale(result, 1 / other[0]);
      } else result = multiply(result, other);
    }
    return result;
  }
  function sum(): Polynomial | null {
    let result = product();
    while (result && (tokens[i] === '+' || tokens[i] === '-')) {
      const sign = takeSign();
      const next = product();
      result = next && add(result, next, sign);
    }
    return result;
  }
  const result = sum();
  return result && i === tokens.length && result.every(value => Number.isFinite(value) && Math.abs(value) <= 1e15) ? result : null;
}

function rowText(row: MathsIntegrityRow): string[] {
  return [...new Set([row.question_text, row.question_latex, row.context, row.task].map(rawText).filter(Boolean))].map(mathText);
}

const withoutProse = (text: string) => text.trim()
  .split(/(?:[;?!]|\.(?!\d)|\s+(?:where|when|for|with|and|hence|metres?|seconds?|minutes?|units?)\b)/i, 1)[0].trim();

interface ExponentialModel { response: string; variable: string; result: Polynomial }
const numeric = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;

function exponentialModels(text: string): ExponentialModel[] {
  const model = new RegExp(String.raw`\b([A-Za-z])(?:\([A-Za-z]\))?\s*=\s*(${numeric})\s*\*?\s*(?:e\s*\^\s*(?:\{([^{}\n]+)\}|\(([^()\n]+)\)|([+-]?${numeric}\s*\*?\s*[A-Za-z]\b))|exp\s*\(([^()\n]+)\))(?![ \t]*[+\-*/^])`, 'g');
  return [...text.matchAll(model)].flatMap(([, response, prefactor, braced, parenthesised, bare, explicitExp]) => {
    const exponent = braced ?? parenthesised ?? bare ?? explicitExp;
    const variables = [...new Set(exponent.match(/[A-Za-z]/g) ?? [])];
    if (variables.length !== 1 || Number(prefactor) <= 0) return [];
    const [variable] = variables;
    const power = polynomial(exponent, variable);
    return power && power[1] && !power[2]
      ? [{ response, variable, result: [Math.log(Number(prefactor)) + power[0], power[1], 0] }]
      : [];
  });
}

function inconsistentLog(text: string, models: ExponentialModel[]): boolean {
  const claims = /\bln\s*(?:\(\s*([A-Za-z])\s*\)|([A-Za-z])\b)\s*=\s*([^\n=]{1,200})/g;
  return [...text.matchAll(claims)].some(match => {
    const [, wrapped, direct, rhs] = match;
    const introducer = text.slice(Math.max(0, match.index - 100), match.index).split(/[\n.!?;]/).at(-1) ?? '';
    if (/\b(?:claims?|suggests?|whether|incorrect(?:ly)?|wrong(?:ly)?)\b/i.test(introducer)) return false;
    const candidates = models.filter(model => model.response === (wrapped ?? direct));
    if (!candidates.length || !candidates.every(model => model.variable === candidates[0].variable && equal(model.result, candidates[0].result))) return false;
    const model = candidates[0];
    const shown = polynomial(withoutProse(rhs), model.variable);
    return !!shown && !equal(shown, model.result);
  });
}

type Vector = Polynomial[];
const name = String.raw`[A-Za-z][A-Za-z0-9_]{0,10}`;
// Tuple atoms may have simple parenthesised arithmetic inside each component.
const coordinate = String.raw`(?:[^,()[\];=\n]|\([^()\n,=]+\)){1,65}`;
const tuple = String.raw`[(\[]\s*${coordinate},\s*${coordinate}(?:,\s*${coordinate})?\s*[)\]]`;
const basisTerm = String.raw`(?:\([^()=,\n]{1,60}\)|[+-]?\s*${numeric})?\s*[ijk]\b`;
const basis = String.raw`${basisTerm}(?:\s*[+-]\s*${basisTerm}){1,2}`;
const vectorAtom = String.raw`(?:${tuple}|\(${basis}\)|${basis})`;

function vector(expression: string, variable: string): Vector | null {
  if (expression.includes(',')) {
    const components = expression.trim().slice(1, -1).split(',').map(coordinate => polynomial(coordinate, variable));
    return components.length >= 2 && components.every(component => component && !component[2]) ? components as Vector : null;
  }
  const components = new Map<string, Polynomial>();
  const pattern = new RegExp(String.raw`(?:^|\s*)([+-])?\s*(\([^()]+\)|${numeric})?\s*([ijk])\b`, 'g');
  for (const [, sign, coefficient, axis] of expression.trim().replace(/^\((.*)\)$/, '$1').matchAll(pattern)) {
    const value = polynomial(coefficient ?? '1', variable);
    if (!value || value[2] || components.has(axis)) return null;
    components.set(axis, scale(value, sign === '-' ? -1 : 1));
  }
  return components.size >= 2 ? (components.has('k') ? ['i', 'j', 'k'] : ['i', 'j']).map(axis => components.get(axis) ?? scalar(0)) : null;
}

function positionVectors(text: string, variable: string): Array<{ label: string; components: Vector }> {
  const pattern = new RegExp(String.raw`\b(${name})(?:\(\s*${variable}\s*\))?\s*=\s*(${vectorAtom})(?:\s*([+-])\s*${variable}\s*\*?\s*(${vectorAtom}))?(?![ \t]*[+\-*/^])`, 'g');
  return [...text.matchAll(pattern)].flatMap(([, label, base, sign, velocity]) => {
    const start = vector(base, variable);
    if (!start) return [];
    if (!velocity) return [{ label, components: start }];
    const rate = vector(velocity, variable);
    if (!rate || rate.length !== start.length || rate.some(component => component[1] !== 0)) return [];
    return [{ label, components: start.map((component, index) => add(component, [0, rate[index][0], 0], sign === '-' ? -1 : 1)) }];
  });
}

const squaredDistanceClaim = /\b(?:(?:distance|separation)\s+squared|(?:squared|square of the)\s+(?:distance|separation))\b[^.?!;=\n]{0,100}?\s+(?:is(?: given by)?|equals)\s*([^\n=]{1,200})/gi;
const squaredEquation = /\b[A-Za-z][A-Za-z0-9_]{0,10}\s*\^\s*(?:\{2\}|2)\s*=\s*([^\n=]{1,200})/gi;
const rootDistanceClaim = /(?:\b(?:distance|separation)\b[^.?!;=\n]{0,100}?\s+(?:is(?: given by)?|equals)|\b[A-Za-z][A-Za-z0-9_]{0,10}\s*=)\s*sqrt\s*(?:\{([^{}\n]+)\}|\(([^()\n]+)\))/gi;

function mismatchedDistance(task: string, context: string[]): { variable: string; expected: Polynomial } | null {
  const commands = [...task.matchAll(/\b(?:show|prove|verify)\s+that\b([^\n]{1,700})/gi)]
    .flatMap(([, command]) => /\b(?:distance|separation)\b/i.test(command) ? [command] : []);
  const claims = commands.flatMap(command => [
    ...[...command.matchAll(squaredDistanceClaim), ...command.matchAll(squaredEquation)].map(([, rhs]) => withoutProse(rhs)),
    ...[...command.matchAll(rootDistanceClaim)].map(([, braced, parens]) => braced ?? parens),
  ]);
  for (const rhs of claims) {
    const variables = [...new Set(rhs.match(/[A-Za-z]/g) ?? [])];
    if (variables.length !== 1) continue;
    const [variable] = variables;
    const shown = polynomial(rhs, variable);
    if (!shown) continue;
    const positions = context.filter(text => /\bpositions?\b/i.test(text))
      .flatMap(text => positionVectors(text, variable));
    const byLabel = new Map(positions.map(position => [position.label, position.components]));
    if (byLabel.size !== 2 || positions.some(({label, components}) =>
      components.length !== byLabel.get(label)!.length || components.some((coordinate, i) => !equal(coordinate, byLabel.get(label)![i])))) continue;
    const [a, b] = [...byLabel.values()];
    if (a.length !== b.length || ![...a, ...b].some(coordinate => coordinate[1] !== 0)) continue;
    const expected = a.reduce((sum, coordinate, index) => add(sum, square(add(coordinate, b[index], -1))), scalar(0));
    if (!equal(shown, expected)) return { variable, expected };
  }
  return null;
}

const questionNumber = (row: MathsIntegrityRow, i: number) => String(row.question_number ?? i + 1);
const groupOf = (row: MathsIntegrityRow, i: number) => String(row.root_question_number ?? row.parent_question_number ??
  questionNumber(row, i).match(/^(?:Q(?:uestion)?\s*)?(\d+)/i)?.[1] ?? questionNumber(row, i));

/** Checks contradictions in explicit models. Unsupported expressions yield no
 * conclusion. No generated answer participates in deriving the expected result. */
export function validateMathsContentIntegrity(rows: MathsIntegrityRow[]): MathsContentIssue[] {
  const groups = new Map<string, string[]>();
  rows.forEach((row, i) => {
    const group = groupOf(row, i);
    groups.set(group, [...(groups.get(group) ?? []), ...rowText(row)]);
  });
  return rows.flatMap((row, index) => {
    const question = questionNumber(row, index);
    const stem = rowText(row).join('\n');
    const group = [...new Set(groups.get(groupOf(row, index)) ?? [])];
    const models = group.flatMap(exponentialModels);
    const working = mathText([rawText(row.correct_answer), rawText(row.worked_solution)].join('\n'));
    const issues: MathsContentIssue[] = [];
    if (models.length && (inconsistentLog(stem, models) || inconsistentLog(working, models)))
      issues.push({ questionNumber: question, code: 'incorrect_log_transform',
        detail: 'The stated natural-log equation does not follow from the exponential model. The intercept is the natural logarithm of the prefactor plus any constant in the exponent, and the slope is the coefficient of the independent variable in the exponent.' });
    const result = mismatchedDistance(stem, group);
    if (result) {
      const [constant, linear, quadratic] = result.expected;
      issues.push({ questionNumber: question, code: 'incorrect_vector_distance',
        detail: `The stated distance does not follow from the position vectors. The squared separation has coefficients ${quadratic} for ${result.variable}², ${linear} for ${result.variable}, and ${constant} for the constant term.` });
    }
    return issues;
  });
}
