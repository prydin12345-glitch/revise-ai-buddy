import { readRuns } from './math-response.ts';

// Legacy graph interpretation has no equation discriminator. Only opt in for
// explicit expression prompts; leave description, choice and numeric inputs alone.
export function asksForGraphExpression(prompt: string) {
  return /(?:^|\b(?:write(?: down)?|give|state|find|determine|enter)\s+(?:(?:an?|the|its)\s+)?)(?:equation|expression|inequality|formula|set notation)\b|\bin set notation\b/i
    .test(prompt?.trim() ?? '');
}

// Translate presentation syntax only. Keep grouping, operators and letter case
// intact; a graph expression must match the key or an explicit alternative.
function notation(text: string) {
  return readRuns(text).map((run) => run.value).join('').trim()
    .replace(/\\(?:left|right)(?=[()[\]\\])/g, '')
    .replace(/\\([{}])/g, '$1')
    .replace(/\\geq?\b|≥/g, '>=').replace(/\\leq?\b|≤/g, '<=')
    .replace(/−/g, '-')
    .replace(/([_^])\{([a-zA-Z0-9])\}/g, '$1$2')
    .replace(
      /(^|[=+(,<>-])\s*\\[dt]?frac\s*(?:\{(\d+)\}|(\d))\s*(?:\{(\d+)\}|(\d))(?=\s*(?:$|[=+),<>-]))/g,
      '$1$2$3/$4$5',
    )
    .replace(/\s+/g, ' ').replace(/ ?([+\-=<>(),]) ?/g, '$1');
}

export function richGraphMatch(entry: unknown, accepted: unknown[]): boolean | undefined {
  if (typeof entry !== 'string' || !readRuns(entry).some((run) => run.kind === 'math')) return undefined;
  const answer = notation(entry);
  return !!answer && accepted.some((value) => value != null && notation(String(value)) === answer);
}
