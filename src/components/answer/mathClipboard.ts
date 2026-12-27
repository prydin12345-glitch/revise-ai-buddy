/** Only extract data. No pasted nodes, styles, links or event attributes enter the UI. */
import { safeEquation } from '../../../supabase/functions/_shared/math-response';
const greek = [
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'zeta',
  'eta',
  'theta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'o',
  'pi',
  'rho',
  'varsigma',
  'sigma',
  'tau',
  'upsilon',
  'phi',
  'chi',
  'psi',
  'omega',
];
const symbols: Record<string, string> = {
  '−': '-',
  '×': '\\times ',
  '÷': '\\div ',
  '·': '\\cdot ',
  '≤': '\\leq ',
  '≥': '\\geq ',
  '≠': '\\ne ',
  '±': '\\pm ',
  '∞': '\\infty ',
  '→': '\\to ',
  '½': '\\frac{1}{2}',
  '¼': '\\frac{1}{4}',
  '¾': '\\frac{3}{4}',
};
function unicode(s: string) {
  return s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/gu, (t) => '^{' + t.normalize('NFKC') + '}')
    .replace(/[₀-₉₊₋]+/gu, (t) => '_{' + t.normalize('NFKC') + '}')
    .replace(
      /√(\d+(?:\.\d+)?|[a-zA-Zα-ω](?!\w)|\([^()]+\))/g,
      (_m, t: string) => '\\sqrt{' + (t.startsWith('(') ? t.slice(1, -1) : t) + '}',
    )
    .replace(/[α-ω]/gu, (t) => t === 'ο' ? 'ο' : '\\' + greek[t.charCodeAt(0) - 945] + ' ')
    .replace(/[−×÷·≤≥≠±∞→½¼¾]/gu, (t) => symbols[t]);
}
function checked(raw: string) {
  if (raw.length > 12000) return null;
  const s = raw.trim().replace(/^\$\$?([\s\S]*?)\$\$?$|^\\\(([\s\S]*?)\\\)$|^\\\[([\s\S]*?)\\\]$/, '$1$2$3');
  if (!s || s.length > 12000 || !safeEquation(s)) return null;
  let level = 0;
  for (const char of s) {
    if (char === '{' && ++level > 48) return null;
    if (char === '}' && --level < 0) return null;
  }
  return level === 0 ? s : null;
}

/** Bounded Presentation MathML subset. Decline the whole expression if any
 * node is unsupported. Never flatten a fraction or silently discard a limit. */
function fromNode(e: Element, depth = 0): string {
  if (depth > 40) throw Error('Too deep');
  const name = e.localName.toLowerCase();
  if (['mn', 'mi', 'mo'].includes(name)) {
    const t = e.textContent?.trim() ?? '';
    if (e.children.length || !/^[\p{L}\p{N}.\-−+()=×÷·≤≥<>≠±∞→∫∑,|]+$/u.test(t)) {
      throw Error('Unsupported token');
    }
    return unicode(t).replace(/∫/g, '\\int ').replace(/∑/g, '\\sum ');
  }
  if (name === 'semantics' && e.firstElementChild) return fromNode(e.firstElementChild, depth + 1);
  const children = Array.from(e.children, (child) => fromNode(child, depth + 1));
  const [a, b, c] = children.map((s) => '{' + s + '}');
  if (['math', 'mrow', 'mstyle', 'mtd'].includes(name)) return children.join('');
  if (name === 'msqrt' && a) return '\\sqrt{' + children.join('') + '}';
  if (children.length === 2) {
    if (name === 'mfrac') return '\\frac' + a + b;
    if (name === 'mroot') return '\\sqrt[' + children[1] + ']' + a;
    if (name === 'msup') return a + '^' + b;
    if (name === 'msub') return a + '_' + b;
  }
  if (children.length === 3 && ['msubsup', 'munderover'].includes(name)) return a + '_' + b + '^' + c;
  if (name === 'mtr') return children.join('&');
  if (name === 'mtable') return '\\begin{matrix}' + children.join('\\\\') + '\\end{matrix}';
  throw Error('Unsupported MathML');
}
function rich(raw: string, html: boolean) {
  if (!raw || raw.length > 50000 || /<!ENTITY|<!DOCTYPE\s+math/i.test(raw)) return null;
  // Template contents stay in an inert document, including images and scripts.
  const template = document.createElement('template');
  if (html) template.innerHTML = raw;
  const root = html ? template.content : new DOMParser().parseFromString(raw, 'application/xml');
  if (root.querySelector('parsererror') || root.querySelectorAll('math').length > 1) return null;
  if (html) {
    // Never collapse a paragraph with surrounding prose into a single formula.
    const rest = root.cloneNode(true) as DocumentFragment;
    rest.querySelectorAll('math,[data-latex],.katex,.MathJax,script,style').forEach((n) => n.remove());
    if (rest.textContent?.trim() || root.querySelectorAll('[data-latex]').length > 1) return null;
  }
  const annotation = root.querySelector(
    'annotation[encoding="application/x-tex"],annotation[encoding="application/x-latex"]',
  );
  const latex = annotation?.textContent || root.querySelector('[data-latex]')?.getAttribute('data-latex');
  if (latex) return checked(latex);
  const math = root.querySelector('math');
  if (!math) return null;
  try {
    return checked(fromNode(math));
  } catch {
    return null;
  }
}
export function clipboardEquation(data: Pick<DataTransfer, 'getData'>) {
  const plain = data.getData('text/plain').trim();
  const latex = data.getData('application/x-latex') || data.getData('text/latex') ||
    data.getData('application/x-tex');
  if (latex) return checked(latex);
  if (plain.length > 12000) return null;
  for (const type of ['application/mathml+xml', 'text/mathml', 'text/html']) {
    const result = rich(data.getData(type), type === 'text/html');
    if (result) return result;
  }
  if (/^<math[\s>]/i.test(plain)) return rich(plain, false);
  if (
    /^\$[^$]+\$$|^\$\$[^$]+\$\$$|^\\[[(][\s\S]*\\[\])]$/.test(plain) ||
    (/\\(?:frac|dfrac|sqrt|begin|int|sum|lim|sin|cos|pi|theta|vec|log|left|alpha)(?![A-Za-z])/.test(plain) &&
      !/^[A-Za-z]{2,} /.test(plain))
  ) {
    return checked(plain);
  }
  if (/[⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉√α-ω≤≥≠×÷½¼¾]|[\^_]\{/.test(plain) && !/[a-z]{2,}|[\\<>&]/i.test(plain)) {
    const value = unicode(plain);
    if (!value.includes('√')) return checked(value);
  }
  return null;
}
