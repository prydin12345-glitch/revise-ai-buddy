export type Polynomial = [constant: number, linear: number, quadratic: number];
export const scalar = (value: number): Polynomial => [value, 0, 0];
export const add = (a: Polynomial, b: Polynomial, sign = 1): Polynomial =>
  [a[0] + sign * b[0], a[1] + sign * b[1], a[2] + sign * b[2]];
export const scale = (a: Polynomial, factor: number): Polynomial => [a[0] * factor, a[1] * factor, a[2] * factor];

export function mathText(text: string): string {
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
export function polynomial(expression: string, variable: string): Polynomial | null {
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
