import { type ClipboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MathfieldElement } from 'mathlive';
import { Sigma, Type } from 'lucide-react';
import {
  equationIsIncomplete,
  readRuns,
  type Run,
  writeRuns,
} from '../../../supabase/functions/_shared/math-response';
import { MathPad } from './MathPad';
import { AnswerView } from './SavedAnswer';
import { clipboardEquation } from './mathClipboard';
import 'mathlive/fonts.css';
import './answer.css';

type Control = MathfieldElement | HTMLTextAreaElement;
type Props = {
  fieldId: string;
  label: string;
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
  onBlur?: () => void;
  disabled?: boolean;
  rows?: number;
  maxLength?: number;
};

function Equation(
  { value, label, onChange, register }: {
    value: string;
    label: string;
    onChange: (v: string) => void;
    register: (el: Control | null) => void;
  },
) {
  const host = useRef<HTMLDivElement>(null);
  const mf = useRef<MathfieldElement>();
  const latest = useRef({ value, onChange, register });
  latest.current = { value, onChange, register };
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void import('mathlive').then(({ MathfieldElement }) => {
      if (cancelled || !host.current) return;
      MathfieldElement.fontsDirectory = null;
      MathfieldElement.soundsDirectory = null;
      MathfieldElement.computeEngine = null;
      const el = new MathfieldElement();
      el.mathVirtualKeyboardPolicy = 'manual';
      el.smartMode = false;
      el.popoverPolicy = 'off';
      el.setAttribute('aria-label', label);
      el.setAttribute('inputmode', 'none');
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || (e.altKey && e.shiftKey && e.code === 'Space')) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
      host.current.replaceChildren(el);
      el.menuItems = [];
      el.setValue(latest.current.value, { silenceNotifications: true });
      mf.current = el;
      el.addEventListener('input', () => latest.current.onChange(el.value));
      latest.current.register(el);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      latest.current.register(null);
      mf.current?.remove();
      mf.current = undefined;
    };
  }, [label]);
  useLayoutEffect(() => {
    if (mf.current && mf.current.value !== value) mf.current.setValue(value, { silenceNotifications: true });
  }, [value]);
  if (failed) {
    return (
      <label>
        Equation editor unavailable. Edit LaTeX
        <textarea
          aria-label={label}
          ref={register}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    );
  }
  return <div ref={host} />;
}

/** Keep focus and selection local to one exact question and role. Each equation
 * owns its own MathLive model (including undo stack). No global active textarea. */
export function AnswerField({ fieldId, ...props }: Props) {
  return <Editor key={fieldId} fieldId={fieldId} {...props} />;
}
function Editor(
  { fieldId, label, value, onChange, onBlur, placeholder, disabled, rows = 3, maxLength }: Props,
) {
  const [runs, setRuns] = useState(() => readRuns(value));
  const current = useRef(runs);
  const sent = useRef(value);
  const controls = useRef(new Map<number, Control>());
  const pending = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<MathfieldElement>();
  const [notice, setNotice] = useState('');
  const active = () => controls.current.get(index);
  const math = () => {
    const c = active();
    return c instanceof HTMLTextAreaElement ? undefined : c;
  };
  const focus = (i: number) => {
    const field = controls.current.get(i);
    if (field) {
      pending.current = null;
      field.focus({ preventScroll: true });
      requestAnimationFrame(() => field.scrollIntoView?.({ block: 'nearest' }));
    }
  };
  const register = (i: number, el: Control | null) => {
    if (!el) controls.current.delete(i);
    else {
      controls.current.set(i, el);
      if (!(el instanceof HTMLTextAreaElement)) setReady(el);
      if (pending.current === i) focus(i);
    }
  };
  useLayoutEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    current.current = readRuns(value);
    setRuns(current.current);
    setIndex(0);
    setOpen(false);
  }, [value]);
  useLayoutEffect(() => {
    if (pending.current !== null) focus(pending.current);
  }, [runs]);
  useEffect(() => {
    if (!open || !ready) return;
    // Keep the active expression and as much of its dock as fits in view.
    const block = ready.parentElement?.parentElement;
    if (block && block.offsetHeight < window.innerHeight - 150) block.scrollIntoView?.({ block: 'nearest' });
  }, [ready, open]);
  const commit = (next: Run[]) => {
    const raw = writeRuns(next);
    if (maxLength && raw.length > maxLength) {
      setNotice('Answer length limit reached.');
      const el = math();
      if (el) el.setValue(current.current[index].value, { silenceNotifications: true });
      return;
    }
    current.current = next;
    setRuns(next);
    sent.current = raw;
    setNotice('');
    onChange(raw);
  };
  const change = (i: number, v: string) =>
    commit(current.current.map((r, j) => i === j ? { ...r, value: v } : r));
  const add = (kind: Run['kind'], content = '') => {
    const next = [...current.current];
    const run = next[index];
    const field = active();
    let target = index;
    if (run.kind === kind) {
      focus(index);
      if (kind === 'math' && content) math()?.insert(content, { format: 'latex', selectionMode: 'after' });
    } else if (kind === 'math') {
      const text = field instanceof HTMLTextAreaElement ? field : null;
      const before = run.value.slice(0, text?.selectionStart ?? run.value.length);
      const after = run.value.slice(text?.selectionEnd ?? run.value.length);
      const parts: Run[] = [{ kind, value: content }];
      if (before) {
        parts.unshift({ kind: 'text', value: before });
        target++;
      }
      if (after) parts.push({ kind: 'text', value: after });
      next.splice(index, 1, ...parts);
    } else {
      if (run.value) target++;
      else next.splice(index, 1);
      if (next[target]?.kind !== 'text') next.splice(target, 0, { kind, value: content });
      else next[target] = { kind, value: content + next[target].value };
    }
    if (run.kind !== kind) {
      pending.current = target;
      setIndex(target);
      commit(next);
    }
    setOpen(kind === 'math');
  };
  const paste = (e: ClipboardEvent) => {
    const latex = clipboardEquation(e.clipboardData);
    const plain = e.clipboardData.getData('text/plain');
    if (!latex && plain && runs[index]?.kind === 'text') return;
    if (!runs[index]) return;
    e.preventDefault();
    e.stopPropagation();
    if (latex) add('math', latex);
    else if (!plain) setNotice('Paste text or a supported equation. Images cannot be converted.');
    else if (/^[\d.+\-=(), a-zA-Z]+$/.test(plain) && !/[a-z]{2,}/i.test(plain)) add('math', plain);
    else {
      add('text', plain);
      setNotice('Pasted as text. Check the notation before continuing.');
    }
  };
  const copy = (e: ClipboardEvent) => {
    const el = math();
    if (!el || el.selectionIsCollapsed) return;
    const latex = el.getValue(el.selection, 'latex');
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData('application/x-latex', latex);
    e.clipboardData.setData('text/plain', '\\(' + latex + '\\)');
  };
  if (disabled) {
    return (
      <div data-field={fieldId} className='answer-editor'>
        {readRuns(value).some((run) => run.kind === 'math')
          ? <AnswerView value={value} />
          : <textarea aria-label={label} placeholder={placeholder} rows={rows} disabled value={value} />}
      </div>
    );
  }
  return (
    <div
      className='answer-editor'
      data-field={fieldId}
      role='group'
      aria-label={label + ' editor'}
      onPasteCapture={paste}
      onCopyCapture={copy}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
          onBlur?.();
        }
      }}
    >
      <div className='mb-1 flex items-center justify-end gap-1'>
        <button type='button' onPointerDown={(e) => e.preventDefault()} onClick={() => add('text')}>
          <Type size={14} />Text
        </button>
        <button type='button' onPointerDown={(e) => e.preventDefault()} onClick={() => add('math')}>
          <Sigma size={15} />Equation
        </button>
      </div>
      {runs.map(({ kind, value: v }, i) => (
        <div
          key={kind + i}
          className='min-w-0 scroll-mt-24 scroll-mb-16'
          onFocus={() => {
            setIndex(i);
            if (kind === 'math') setReady(controls.current.get(i) as MathfieldElement);
            setOpen(kind === 'math');
          }}
          onClick={() => {
            if (kind === 'math') {
              setIndex(i);
              setOpen(true);
            }
          }}
        >
          {kind === 'math'
            ? (
              <Equation
                label={label + ' equation'}
                register={(el) => register(i, el)}
                value={v}
                onChange={(s) => change(i, s)}
              />
            )
            : (
              <textarea
                ref={(el) => register(i, el)}
                value={v}
                rows={runs.length === 1 ? rows : Math.max(1, Math.min(5, v.split('\n').length))}
                aria-label={label}
                maxLength={maxLength}
                placeholder={i === 0 ? placeholder : 'Continue in text or add units…'}
                onChange={(e) => change(i, e.target.value)}
              />
            )}
          {kind === 'math' && open && index === i && ready && controls.current.get(i) === ready && (
            <MathPad
              field={math}
              close={() => setOpen(false)}
            />
          )}
        </div>
      ))}
      <div role='status' className='text-xs text-muted-foreground'>
        {notice || (runs.some((r) => r.kind === 'math' && equationIsIncomplete(r.value))
          ? 'Unfinished equation. You can still submit partial working.'
          : '')}
      </div>
    </div>
  );
}
