import { type CSSProperties, memo, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MathfieldElement } from 'mathlive';
import katex from 'katex';
import {
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  CornerRightUp,
  Delete,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import { alphabet, keyFace, layout, pressKey } from './mathKeys';

// Keep the number keys together in the last four columns on wider screens.
const wideOrder = [
  'Fraction',
  'Power',
  'Square',
  'Square root',
  'Indexed root',
  'Subscript',
  '7',
  '8',
  '9',
  'Divide',
  'Brackets',
  'Pi',
  'x',
  'y',
  'Standard form',
  'Plus or minus',
  '4',
  '5',
  '6',
  'Multiply',
  'Less or equal',
  'Greater or equal',
  'Minus',
  'Plus',
  '=',
  '.',
  '1',
  '2',
  '3',
  '0',
];

const tools = [
  ['Undo', 'undo', Undo2],
  ['Redo', 'redo', Redo2],
  ['Left', 'moveToPreviousChar', ArrowLeft],
  ['Right', 'moveToNextChar', ArrowRight],
  ['Prev slot', 'moveToPreviousPlaceholder', ArrowLeftToLine],
  ['Next slot', 'moveToNextPlaceholder', ArrowRightToLine],
  ['Delete', 'deleteBackward', Delete],
] as const;

// Only static keyboard constants are typeset here. No student input.
const faces = new Map<string, string>();
const Face = memo(function Face({ value }: { value: string }) {
  let html = faces.get(value);
  if (!html) {
    html = katex.renderToString(keyFace(value), { trust: false, output: 'html', throwOnError: false });
    faces.set(value, html);
  }
  return <span aria-hidden className='pad-face' dangerouslySetInnerHTML={{ __html: html }} />;
});

type Props = {
  dock: React.RefObject<HTMLDivElement>;
  field: MathfieldElement;
  fieldId: string;
  label: string;
  close: () => void;
  typeText: () => void;
};

export function MathPad({ dock, field, fieldId, label, close, typeText }: Props) {
  const [tab, setTab] = useState('Basic');
  const [upper, setUpper] = useState(false);
  useLayoutEffect(() => {
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!dock.current || !field.isConnected) return;
        const max = dock.current.getBoundingClientRect().top - 12;
        const header = document.querySelector('.answer-page-header');
        const top = header && getComputedStyle(header).position !== 'relative'
          ? header.getBoundingClientRect().bottom
          : 0;
        const min = Math.min(top + 8, max - 50);
        const box = field.getBoundingClientRect();
        const active = box.height > max - min ? field.getElementInfo(field.position)?.bounds ?? box : box;
        if (active.top < min || active.bottom > max) {
          const offset = active.height > max - min
            ? active.top - min
            : (active.top + active.bottom - min - max) / 2;
          window.scrollBy({ top: offset, behavior: 'instant' });
        }
      });
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(field);
    observer.observe(dock.current!);
    field.addEventListener('selection-change', reveal);
    window.visualViewport?.addEventListener('resize', reveal);
    reveal();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      field.removeEventListener('selection-change', reveal);
      window.visualViewport?.removeEventListener('resize', reveal);
    };
  }, [field, dock]);

  const keys = tab === 'Letters' ? alphabet(upper) : layout[tab];
  return createPortal(
    <div
      ref={dock}
      className='answer-pad'
      data-pad-for={fieldId}
      role='group'
      aria-label='Maths keyboard'
      onPointerDownCapture={(e) => e.preventDefault()}
      onMouseDownCapture={(e) => e.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <div className='pad-inner'>
        <div className='pad-head'>
          <span className='pad-label'>{label}</span>
          <div className='pad-tabs'>
            {Object.keys(layout).map((t) => (
              <button
                type='button'
                key={t}
                aria-pressed={tab === t}
                onClick={(event) => {
                  if (event.detail && !field.hasFocus()) field.focus();
                  setTab(t);
                  event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <button type='button' aria-label='Continue in text' title='Continue in text' onClick={typeText}>
            ABC
          </button>
          <button
            type='button'
            aria-label='Exit structure'
            title='Exit structure'
            onClick={() => pressKey(field, ':moveAfterParent')}
          >
            <CornerRightUp size={18} />
          </button>
          <button type='button' aria-label='Hide keyboard' title='Hide keyboard' onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div key={tab} className='pad-keys' data-category={tab}>
          {tab === 'Letters' && (
            <button
              type='button'
              aria-pressed={upper}
              aria-label='Uppercase letters'
              onClick={() => setUpper(!upper)}
            >
              Aa
            </button>
          )}
          {keys.map(([name, value, text]) => (
            <button
              type='button'
              key={name}
              title={name}
              aria-label={name}
              style={tab === 'Basic'
                ? { '--wide-order': wideOrder.indexOf(name) } as CSSProperties
                : undefined}
              onClick={() => pressKey(field, value)}
            >
              {text ?? <Face value={value} />}
            </button>
          ))}
        </div>
        <div className='pad-tools'>
          {tools.map(([name, command, Icon]) => (
            <button
              type='button'
              key={name}
              aria-label={name}
              title={name}
              onClick={() => pressKey(field, ':' + command)}
            >
              <Icon size={19} aria-hidden />
              {name.includes('slot') && <span>{name}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
