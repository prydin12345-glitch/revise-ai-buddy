import { useState } from 'react';
import type { MathfieldElement } from 'mathlive';
import { ArrowLeft, ArrowRight, CornerRightUp, Delete, Redo2, Undo2, X } from 'lucide-react';

type Key = [string, string, string?];
const symbols = (chars: string): Key[] => Array.from(chars, (s) => [s, s]);
const layout: Record<string, Key[]> = {
  Basic: [
    ['Fraction', '\\frac{#?}{#?}', 'a⁄b'],
    ['Power', '^{#?}', 'xⁿ'],
    ['Square', '^{2}', 'x²'],
    ['Square root', '\\sqrt{#?}', '√▢'],
    ['Indexed root', '\\sqrt[#?]{#?}', 'ⁿ√▢'],
    ['Subscript', '_{#?}', 'xₙ'],
    ...symbols('789'),
    ['Divide', '\\div', '÷'],
    ['Brackets', '\\left(#?\\right)', '( )'],
    ['Pi', '\\pi', 'π'],
    ...symbols('456'),
    ['Multiply', '\\times', '×'],
    ...symbols('xy'),
    ...symbols('123'),
    ['Minus', '-', '−'],
    ['Standard form', '#?\\times 10^{#?}', '×10ⁿ'],
    ['Plus or minus', '\\pm', '±'],
    ...symbols('0.='),
    ['Plus', '+', '+'],
    ['Less or equal', '\\leq', '≤'],
    ['Greater or equal', '\\geq', '≥'],
  ],
  Functions: [
    ...['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'ln', 'log'].map((
      s,
    ): Key => [s, '\\' + s + '\\left(#?\\right)']),
    ['Log with base', '\\log_{#?}\\left(#?\\right)', 'logₐ'],
    ['Exponential', 'e^{#?}', 'eˣ'],
    ['Modulus', '\\left|#?\\right|', '|x|'],
    ['Degrees', '^{\\circ}', '°'],
    ['Factorial', '!', '!'],
    ['Binomial', '\\binom{#?}{#?}', 'ⁿCᵣ'],
    ['Overline', '\\overline{#?}', 'x̅'],
    ...symbols('abcdefgijklmnpqrstuvwxyz'),
  ],
  Calculus: [
    ['Definite integral', '\\int_{#?}^{#?}#?\\,\\mathrm{d}#?', '∫ₐᵇ'],
    ['Integral', '\\int #?\\,\\mathrm{d}#?', '∫'],
    ['Derivative', '\\frac{\\mathrm{d}#?}{\\mathrm{d}#?}', 'dy/dx'],
    ['Partial derivative', '\\frac{\\partial #?}{\\partial #?}', '∂y/∂x'],
    ['Sum', '\\sum_{#?}^{#?}#?', 'Σ'],
    ['Limit', '\\lim_{#?\\to #?}#?', 'lim'],
    ['Product', '\\prod_{#?}^{#?}#?', '∏'],
    ['Infinity', '\\infty', '∞'],
    ['Prime', '\\prime', '′'],
    ['Tends to', '\\to', '→'],
    ['Differential', '\\mathrm{d}', 'd'],
    ['Partial', '\\partial', '∂'],
  ],
  Vectors: [
    ['Vector', '\\vec{#?}', 'v⃗'],
    ['Arrow', '\\overrightarrow{#?}', 'AB⃗'],
    ['Column vector', '\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', '2×1'],
    ['Matrix', '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', '2×2'],
    ['Bracket matrix', '\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}', '[ ]'],
    ['Dot product', '\\cdot', '·'],
    ['Add row', ':addRowAfter', '+ row'],
    ['Add column', ':addColumnAfter', '+ col'],
    ['Remove row', ':removeRow', '− row'],
    ['Remove column', ':removeColumn', '− col'],
  ],
  Symbols: [
    ...symbols('<>'),
    ...Object.entries({
      ne: '≠',
      approx: '≈',
      equiv: '≡',
      propto: '∝',
      in: '∈',
      notin: '∉',
      subset: '⊂',
      subseteq: '⊆',
      cup: '∪',
      cap: '∩',
      emptyset: '∅',
      forall: '∀',
      exists: '∃',
      therefore: '∴',
      Rightarrow: '⇒',
      iff: '⇔',
      perp: '⊥',
      parallel: '∥',
      angle: '∠',
      triangle: '△',
      sim: '∼',
      ldots: '…',
    }).map(([s, g]): Key => [s, '\\' + s, g]),
    ['Set', '\\left\\{#?\\right\\}', '{ }'],
    ...symbols(',:;!'),
    ['Percent', '\\%', '%'],
  ],
  Greek:
    'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'
      .split(' ').map((s, i) => [s, '\\' + s, 'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΥΦΨΩ'[i]]),
};
const tools = [
  ['Undo', 'undo', Undo2],
  ['Redo', 'redo', Redo2],
  ['Left', 'moveToPreviousChar', ArrowLeft],
  ['Right', 'moveToNextChar', ArrowRight],
  ['Exit structure', 'moveAfterParent', CornerRightUp],
  ['Delete', 'deleteBackward', Delete],
] as const;

export function MathPad({ field, close }: { field: () => MathfieldElement | undefined; close: () => void }) {
  const [tab, setTab] = useState('Basic');
  const press = (value: string) => {
    const mf = field();
    if (!mf) return;
    mf.focus();
    if (value.startsWith(':') && value.length>1) {
      mf.executeCommand(value.slice(1) as Parameters<typeof mf.executeCommand>[0] & string);
    } else mf.insert(value, { format: 'latex', selectionMode: 'placeholder' });
  };
  return (
    <div
      className='answer-pad'
      role='group'
      aria-label='Equation keyboard'
      onPointerDown={(e) => e.preventDefault()}
    >
      <div className='flex items-center gap-1'>
        <div className='flex min-w-0 flex-1 items-center gap-1 overflow-x-auto'>
          {Object.keys(layout).map((t) => (
            <button
              type='button'
              key={t}
              aria-pressed={tab === t}
              onClick={(event) => {
                setTab(t);
                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          type='button'
          aria-label='Hide keyboard'
          className='shrink-0 min-w-9'
          onClick={(event) => {
            // The containing equation reopens the pad on clicks inside the field.
            event.stopPropagation();
            close();
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div className='grid grid-cols-6 gap-1 my-1.5'>
        {layout[tab].map(([name, value, glyph]) => (
          <button
            key={name}
            type='button'
            title={name}
            aria-label={name}
            onClick={() => press(value)}
          >
            {glyph ?? name}
          </button>
        ))}
      </div>
      <div className='flex flex-wrap items-center gap-1'>
        {tools.map(([name, action, Icon]) => (
          <button
            key={name}
            type='button'
            title={name}
            aria-label={name}
            onClick={() => press(':' + action)}
          >
            <Icon size={16} />
          </button>
        ))}
        <button type='button' onClick={() => press(':moveToPreviousPlaceholder')}>Prev slot</button>
        <button type='button' onClick={() => press(':moveToNextPlaceholder')}>Next slot</button>
      </div>
    </div>
  );
}
