import type { MathfieldElement } from 'mathlive';

export type Key = [label: string, insert: string, face?: string];
const chars = (s: string): Key[] => Array.from(s, (c) => [c, c]);
const commands = (s: string): Key[] => s.split(' ').map((c) => [c, '\\' + c]);
const functions = (s: string): Key[] => s.split(' ').map((c) => [c, '\\' + c + '\\left(#?\\right)']);
const letters = 'abcdefghijklmnopqrstuvwxyz';
export const alphabet = (upper: boolean) => chars(upper ? letters.toUpperCase() : letters);

const postfix = new Set(['^{#?}', '^{2}', '_{#?}', '^{\\circ}', '!', '^{\\prime}', '\\%']);
export const layout: Record<string, Key[]> = {
  Basic: [
    ['Fraction', '\\frac{#?}{#?}'],
    ['Power', '^{#?}'],
    ['Square', '^{2}'],
    ['Square root', '\\sqrt{#?}'],
    ['Indexed root', '\\sqrt[#?]{#?}'],
    ['Subscript', '_{#?}'],
    ...chars('789'),
    ['Divide', '\\div'],
    ['Brackets', '\\left(#?\\right)'],
    ['Pi', '\\pi'],
    ...chars('456'),
    ['Multiply', '\\times'],
    ...chars('xy'),
    ...chars('123'),
    ['Minus', '-'],
    ['Standard form', '#?\\times 10^{#?}'],
    ['Plus or minus', '\\pm'],
    ...chars('0.='),
    ['Plus', '+'],
    ['Less or equal', '\\leq'],
    ['Greater or equal', '\\geq'],
  ],
  Functions: [
    ...functions('sin cos tan sec csc cot'),
    ['cosec', '\\operatorname{cosec}\\left(#?\\right)'],
    ...functions('arcsin arccos arctan ln log'),
    ['Log with base', '\\log_{#?}\\left(#?\\right)'],
    ['Exponential', 'e^{#?}'],
    ['Modulus', '\\left|#?\\right|'],
    ['Degrees', '^{\\circ}'],
    ['Factorial', '!'],
    ['Binomial', '\\binom{#?}{#?}'],
    ['Overline', '\\overline{#?}'],
    ['Cube root', '\\sqrt[3]{#?}'],
    ['Recurring decimal', '\\dot{#?}'],
    ...functions('sinh cosh tanh'),
  ],
  Letters: alphabet(false),
  Calculus: [
    ['Definite integral', '\\int_{#?}^{#?}#?\\,\\mathrm{d}#?'],
    ['Integral', '\\int #?\\,\\mathrm{d}#?'],
    ['Derivative', '\\frac{\\mathrm{d}#?}{\\mathrm{d}#?}'],
    ['Partial derivative', '\\frac{\\partial #?}{\\partial #?}'],
    ['Sum', '\\sum_{#?}^{#?}#?'],
    ['Limit', '\\lim_{#?\\to #?}#?'],
    ['Product', '\\prod_{#?}^{#?}#?'],
    ['Infinity', '\\infty'],
    ['Prime', '^{\\prime}'],
    ['Tends to', '\\to'],
    ['Differential', '\\mathrm{d}'],
    ['Partial', '\\partial'],
  ],
  Vectors: [
    ['Vector', '\\vec{#?}'],
    ['Arrow', '\\overrightarrow{#?}'],
    ['Column vector', '\\begin{pmatrix}#?\\\\#?\\end{pmatrix}'],
    ['Matrix', '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}'],
    ['Bracket matrix', '\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}'],
    ['Dot product', '\\cdot'],
    ['Unit vector', '\\hat{#?}'],
    ['Cross product', '\\times'],
    ['Add row', ':addRowAfter', '+ row'],
    ['Add column', ':addColumnAfter', '+ col'],
    ['Remove row', ':removeRow', '− row'],
    ['Remove column', ':removeColumn', '− col'],
  ],
  Symbols: [
    ...chars('<>'),
    ...commands(
      'ne approx equiv propto in notin subset subseteq supset supseteq cup cap emptyset forall exists therefore Rightarrow iff perp parallel angle triangle sim ldots',
    ),
    ['Set', '\\left\\{#?\\right\\}'],
    ['Square brackets', '\\left[#?\\right]'],
    ...chars(',:;'),
    ['Percent', '\\%'],
    ['Given', '\\mid'],
    ...commands('land lor neg mapsto'),
    ...['N', 'Z', 'Q', 'R', 'C'].map((c): Key => ['Number set ' + c, '\\mathbb{' + c + '}']),
  ],
  Greek: [
    ...commands('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi'),
    ['omicron', '\\mathrm{o}'],
    ...commands('pi rho sigma tau upsilon phi chi psi omega varepsilon varphi vartheta varsigma'),
    ...commands('Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'),
    ...Array.from('ABEZHIKMNOPTX').map((c, i): Key => [
      'Capital ' + 'alpha beta epsilon zeta eta iota kappa mu nu omicron rho tau chi'.split(' ')[i],
      '\\mathrm{' + c + '}',
    ]),
  ],
};

export function keyFace(value: string) {
  return (postfix.has(value) ? '#?' + value : value).replace(/#\?/g, '\\square ');
}

export function insertion(value: string, selected: string, left: string) {
  const placeholder = /^\\placeholder(?:\[[^\]]*\])?\{[^{}]*\}$/;
  const hasSelection = selected && !placeholder.test(selected);
  if (postfix.has(value)) {
    if (hasSelection) return (/^[a-zA-Z0-9]$/.test(selected) ? '#0' : '\\left(#0\\right)') + value;
    const operator = /^(?:[+\-*/=<>(,:;]|\\(?:times|div|cdot|pm|leq?|geq?|ne|to|approx))$/;
    return !left || selected || placeholder.test(left) || operator.test(left) ? '#?' + value : value;
  }
  if (hasSelection && value.includes('#?')) {
    if (value.startsWith('\\sqrt[') || value.startsWith('\\log_')) return value.replace(/#\?(?!.*#\?)/, '#0');
    return value.replace('#?', '#0');
  }
  return value;
}

// MathLive offsets are post-order. The first shallower atom is the enclosing
// structure. Only direct matrix cells may change the row or column count.
export function insideMatrix(field: MathfieldElement) {
  if (!/\\begin\{[pbvBV]?matrix\}/.test(field.value)) return false;
  const depth = field.getElementInfo(field.position)?.depth ?? 0;
  if (!depth) return false;
  for (let i = field.position + 1; i <= field.lastOffset; i++) {
    const info = field.getElementInfo(i);
    if (info && (info.depth ?? 0) < depth) return /^\\begin\{[pbvBV]?matrix\}/.test(info.latex ?? '');
  }
  return false;
}

export function pressKey(field: MathfieldElement, value: string) {
  field.focus();
  if (value.startsWith(':') && value.length > 1) {
    if (/^:(add|remove)/.test(value) && !insideMatrix(field)) return;
    // MathLive normally tabs to a different control after the last slot.
    // Explicit dock navigation stays local. Physical Tab still works normally.
    const stay = (event: Event) => event.preventDefault();
    field.addEventListener('move-out', stay);
    try {
      field.executeCommand(value.slice(1) as Parameters<typeof field.executeCommand>[0] & string);
    } finally {
      field.removeEventListener('move-out', stay);
    }
    return;
  }
  const selected = field.selectionIsCollapsed ? '' : field.getValue(field.selection, 'latex');
  const left = field.getElementInfo(field.position)?.latex?.trim() ?? '';
  field.insert(insertion(value, selected, left), { format: 'latex', selectionMode: 'placeholder' });
}
