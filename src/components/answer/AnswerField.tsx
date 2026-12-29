import { type ClipboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MathfieldElement } from 'mathlive';
import { Keyboard } from 'lucide-react';
import { readRuns, type Run, writeRuns } from '../../../supabase/functions/_shared/math-response';
import { emptyTemplate, unfinished } from './expressionStatus';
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
  maths?: boolean;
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
  const host = useRef<HTMLSpanElement>(null);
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
      el.setAttribute('aria-keyshortcuts', 'Alt+ArrowDown');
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
  return <span className='math-inline' ref={host} />;
}

/** Keep focus and selection local to one exact question and role. Each equation
 * owns its own MathLive model (including undo stack). No global active textarea. */
export function AnswerField({ fieldId, ...props }: Props) {
  return <Editor key={fieldId} fieldId={fieldId} {...props} />;
}
let nextId = 0;
const segment = (kind: Run['kind'], value = '') => ({ kind, value, id: ++nextId });
type Segment = ReturnType<typeof segment>;
const parse = (text: string) => readRuns(text).map((r) => segment(r.kind, r.value));
const isText = (el?: Control): el is HTMLTextAreaElement => el instanceof HTMLTextAreaElement;

// MathLive can lose focus with no relatedTarget during a press. The dock
// lives in a portal, so use actual destinations in either DOM subtree.
// Only listen for the lifetime of this editor's dock.
function useDockBoundary(
  field: MathfieldElement | undefined,
  root: React.RefObject<HTMLDivElement>,
  dock: React.RefObject<HTMLDivElement>,
  dismiss: () => void,
) {
  const latest = useRef(dismiss);
  useLayoutEffect(() => { latest.current = dismiss; });
  useLayoutEffect(() => {
    if (!field) return;
    let dockPointer: number | null = null;
    let outsidePointer: number | null = null;
    let timer: number | undefined;
    const inside = (event: Event) => {
      const path = event.composedPath();
      return (root.current && path.includes(root.current)) || (dock.current && path.includes(dock.current));
    };
    // MathLive sets hasFocus() before it delivers native focus. An outside
    // press can land in that gap. Discard the queued focus before React sees
    // focusin, even if dismissal is still waiting for the click to finish.
    const discardFocus = (event: FocusEvent) => {
      const next = event.relatedTarget;
      field.blur();
      if (next instanceof HTMLElement && next.isConnected) next.focus({ preventScroll: true });
    };
    const guardPendingFocus = () => {
      if (field.isConnected && field.hasFocus() && document.activeElement !== field) {
        field.addEventListener('focus', discardFocus, { once: true });
      }
    };
    const start = (event: PointerEvent) => {
      window.clearTimeout(timer);
      dockPointer = dock.current && event.composedPath().includes(dock.current) ? event.pointerId : null;
      outsidePointer = inside(event) ? null : event.pointerId;
      if (outsidePointer !== null) guardPendingFocus();
      else field.removeEventListener('focus', discardFocus);
    };
    const finish = (event: PointerEvent) => {
      if (dockPointer === event.pointerId) dockPointer = null;
      if (outsidePointer !== event.pointerId) return;
      // Preserve scroll space through click. Removing it on pointerdown
      // can move Submit out from under the pointer.
      timer = window.setTimeout(() => {
        outsidePointer = null;
        latest.current();
      }, 0);
    };
    const cancel = () => {
      window.clearTimeout(timer);
      outsidePointer = dockPointer = null;
      field.removeEventListener('focus', discardFocus);
    };
    const entered = (event: FocusEvent) => {
      if (dockPointer !== null || inside(event)) return;
      if (outsidePointer === null || (event.target instanceof Element && event.target.closest('[data-field]'))) {
        latest.current();
      }
    };
    window.addEventListener('pointerdown', start, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('focusin', entered, true);
    return () => {
      cancel();
      // Escape, the close button and field switches can also leave a pending focus.
      guardPendingFocus();
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('focusin', entered, true);
    };
  }, [field, root, dock]);
}

function Editor(
  { fieldId, label, value, onChange, onBlur, placeholder, disabled, rows = 3, maxLength, maths = true }:
    Props,
) {
  const [runs, setRuns] = useState(() => parse(value));
  const current = useRef(runs);
  const sent = useRef(value);
  const controls = useRef(new Map<number, Control>());
  const pending = useRef<{ id: number; offset?: number } | null>(null);
  const active = useRef((runs.find((r) => r.kind === 'math') ?? runs[0]).id);
  const [pad, setPad] = useState<MathfieldElement>();
  const dock = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const math = () => {
    const el = controls.current.get(active.current);
    return !isText(el) ? el : undefined;
  };
  const update = (next: Segment[]) => {
    current.current = next;
    setRuns(next);
  };
  const commit = (next: Segment[]) => {
    // Empty insertion points are local UI. Never save a new equation on focus.
    const raw = writeRuns(
      next.filter((r) => r.value !== '' && !(r.kind === 'math' && emptyTemplate(r.value))),
    );
    if (maxLength && raw.length > maxLength) {
      setNotice('Answer length limit reached.');
      const old = current.current.find((r) => r.id === active.current);
      if (old) math()?.setValue(old.value, { silenceNotifications: true });
      pending.current = null;
      return;
    }
    update(next);
    setNotice('');
    if (raw !== sent.current) {
      sent.current = raw;
      onChange(raw);
    }
  };
  const change = (id: number, v: string) =>
    commit(current.current.map((r) => r.id === id ? { ...r, value: v } : r));

  const focusPending = () => {
    const target = pending.current;
    if (!target) return;
    const el = controls.current.get(target.id);
    if (!el) return;
    pending.current = null;
    // A slow MathLive import must not take focus back from a different answer.
    const focused = document.activeElement?.closest('[data-field]');
    if (focused && focused !== root.current && !isText(el)) return;
    active.current = target.id;
    el.focus({ preventScroll: true });
    if (isText(el)) {
      const offset = target.offset ?? el.value.length;
      el.setSelectionRange(offset, offset);
      setPad(undefined);
      requestAnimationFrame(() => el.scrollIntoView?.({ block: 'nearest' }));
    } else {
      if (target.offset !== undefined) el.position = target.offset;
      setPad(el);
    }
  };
  const register = (id: number, el: Control | null) => {
    if (!el) controls.current.delete(id);
    else {
      controls.current.set(id, el);
      if (!isText(el) && pending.current?.id === id) focusPending();
    }
  };
  const focus = (id: number, offset?: number) => {
    pending.current = { id, offset };
    focusPending();
  };
  useLayoutEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    const next = parse(value);
    pending.current = null;
    active.current = (next.find((r) => r.kind === 'math') ?? next[0]).id;
    setPad(undefined);
    update(next);
  }, [value]);
  useLayoutEffect(focusPending, [runs]);
  useLayoutEffect(() => {
    if (disabled) {
      setPad(undefined);
      pending.current = null;
    }
  }, [disabled]);

  const insertMath = (content = '') => {
    const list = [...current.current];
    const index = list.findIndex((r) => r.id === active.current);
    const run = list[index];
    if (!run || pending.current) return;
    if (run.kind === 'math') {
      focus(run.id);
      if (content) math()?.insert(content, { format: 'latex', selectionMode: 'after' });
      return;
    }
    const area = controls.current.get(run.id);
    const at = isText(area) ? area.selectionStart : run.value.length;
    const end = content && isText(area) ? area.selectionEnd : at;
    // Reuse an adjacent expression at a text boundary. A paste replacing
    // prose is an edit, while merely opening the keyboard never deletes text.
    const previous = list[index - 1], following = list[index + 1];
    if (!content && at === 0 && previous?.kind === 'math') return focus(previous.id, -1);
    if (!content && at === run.value.length && following?.kind === 'math') return focus(following.id, 0);
    const expr = segment('math', content);
    const before = run.value.slice(0, at);
    const after = run.value.slice(end);
    const parts = [segment('text', before), expr, segment('text', after)];
    list.splice(index, 1, ...parts);
    pending.current = { id: expr.id, offset: -1 };
    if (content) commit(list);
    else update(list);
  };

  const textAt = (side: 1 | -1, content = '', resume = true) => {
    const list = [...current.current];
    const index = list.findIndex((r) => r.id === active.current);
    if (index < 0) return;
    if (!list[index].value) {
      const before = list[index - 1]?.kind === 'text' ? list[index - 1].value : '';
      const after = list[index + 1]?.kind === 'text' ? list[index + 1].value : '';
      const target = segment('text', before + content + after);
      const from = list[index - 1]?.kind === 'text' ? index - 1 : index;
      list.splice(from, index - from + 1 + Number(list[index + 1]?.kind === 'text'), target);
      if (resume) pending.current = { id: target.id, offset: before.length + content.length };
      else {
        active.current = target.id;
        requestAnimationFrame(() => {
          const input = controls.current.get(target.id);
          if (isText(input) && document.activeElement !== input) {
            input.setSelectionRange(before.length, before.length);
          }
        });
      }
    } else {
      if (list[index + side]?.kind !== 'text') list.splice(index + Number(side === 1), 0, segment('text'));
      const target = list[index + side];
      const at = side === 1 ? 0 : target.value.length;
      list[index + side] = { ...target, value: target.value.slice(0, at) + content + target.value.slice(at) };
      pending.current = { id: target.id, offset: at + content.length };
    }
    if (content) commit(list);
    else update(list);
  };
  useDockBoundary(pad, root, dock, () => {
    setPad(undefined);
    if (math()?.value === '') textAt(1, '', false);
    onBlur?.();
  });
  const focusTab = () => {
    dock.current?.querySelector<HTMLButtonElement>('.pad-tabs [aria-pressed=true]')?.focus();
  };
  const close = () => {
    const el = math();
    setPad(undefined);
    // Focusing a blurred MathLive field here would asynchronously reopen it.
    if (!el?.value || !el.hasFocus()) {
      if (el && !el.value) textAt(1, '', false);
      root.current?.querySelector<HTMLButtonElement>('.math-toggle')?.focus({ preventScroll: true });
    }
  };
  const paste = (e: ClipboardEvent) => {
    const latex = clipboardEquation(e.clipboardData);
    const plain = e.clipboardData.getData('text/plain');
    if (!latex && plain && !math()) return;
    e.preventDefault();
    e.stopPropagation();
    if (latex) insertMath(latex);
    else if (!plain) setNotice('Paste text or a supported equation. Images cannot be converted.');
    else if (/^[\d.+\-=(), a-zA-Z]+$/.test(plain) && !/[a-z]{2,}/i.test(plain)) insertMath(plain);
    else {
      textAt(1, plain);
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
        {readRuns(value).some((r) => r.kind === 'math')
          ? <AnswerView value={value} />
          : <textarea aria-label={label} placeholder={placeholder} rows={rows} disabled value={value} />}
      </div>
    );
  }
  const hasMath = runs.some((r) => r.kind === 'math');
  const showToggle = maths || hasMath;
  return (
    <div
      ref={root}
      className='answer-editor'
      data-field={fieldId}
      role='group'
      aria-label={label + ' editor'}
      onPasteCapture={paste}
      onCopyCapture={copy}
      onBlur={(e) => {
        // An open dock owns its dismissal, including null-target blur.
        if (pad || pending.current || (e.relatedTarget instanceof Node && root.current?.contains(e.relatedTarget))) return;
        onBlur?.();
      }}
    >
      <div className='answer-surface' style={{ minHeight: 'max(48px, ' + (rows * 1.5 + 1.25) + 'rem)' }}>
        <div
          className='answer-flow'
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              const last = runs[runs.length - 1];
              focus(last.id);
              if (last.kind === 'math') textAt(1);
            }
          }}
        >
          {runs.map(({ kind, value: v, id }, i) =>
            kind === 'math'
              ? (
                <span
                  key={id}
                  className='math-host'
                  onFocus={() => {
                    active.current = id;
                    setPad(math());
                  }}
                  onClick={() => {
                    active.current = id;
                    setPad(math());
                  }}
                  onKeyDownCapture={(e) => {
                    const el = math();
                    if (!el) return;
                    if (pad && e.altKey && e.key === 'ArrowDown') {
                      e.preventDefault();
                      e.stopPropagation();
                      focusTab();
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      close();
                    }
                    if (e.shiftKey || !el.selectionIsCollapsed) return;
                    if (
                      (e.key === 'ArrowRight' && el.position === el.lastOffset) ||
                      (e.key === 'ArrowLeft' && el.position === 0)
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      textAt(e.key === 'ArrowLeft' ? -1 : 1);
                    }
                  }}
                >
                  <Equation
                    label={label + ' equation'}
                    register={(el) => register(id, el)}
                    value={v}
                    onChange={(s) => change(id, s)}
                  />
                </span>
              )
              : (
                <textarea
                  key={id}
                  ref={(el) => register(id, el)}
                  value={v}
                  rows={1}
                  className={i === runs.length - 1 ? 'answer-tail' : ''}
                  aria-label={i === 0 ? label : label + ' continued'}
                  maxLength={maxLength}
                  placeholder={!hasMath && !i ? placeholder : undefined}
                  onFocus={(e) => {
                    const empty = current.current.findIndex((r) => r.kind === 'math' && !r.value);
                    if (empty >= 0 && Math.abs(empty - i) === 1) {
                      const left = current.current[empty - 1];
                      const right = current.current[empty + 1];
                      const before = left?.kind === 'text' ? left.value : '';
                      const after = right?.kind === 'text' ? right.value : '';
                      const offset = (i > empty ? before.length : 0) + e.currentTarget.selectionStart;
                      const next = [...current.current];
                      next.splice(
                        empty - Number(left?.kind === 'text'),
                        1 + Number(left?.kind === 'text') + Number(right?.kind === 'text'),
                        { id, kind: 'text', value: before + after },
                      );
                      pending.current = { id, offset };
                      update(next);
                    }
                    active.current = id;
                    setPad(undefined);
                  }}
                  onKeyDown={(e) => {
                    const area = e.currentTarget;
                    if (e.shiftKey || area.selectionStart !== area.selectionEnd) return;
                    const left = area.selectionStart === 0 &&
                      (e.key === 'ArrowLeft' || e.key === 'Backspace');
                    const right = area.selectionEnd === v.length &&
                      (e.key === 'ArrowRight' || e.key === 'Delete');
                    const neighbour = left ? runs[i - 1] : right ? runs[i + 1] : null;
                    if (neighbour?.kind === 'math') {
                      e.preventDefault();
                      focus(neighbour.id, left ? -1 : 0);
                    }
                  }}
                  onChange={(e) => change(id, e.target.value)}
                />
              )
          )}
        </div>
        {showToggle && (
          <button
            type='button'
            aria-label='Maths keyboard'
            title='Maths keyboard'
            aria-expanded={!!pad}
            className='math-toggle'
            onPointerDown={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (pad && e.key === 'ArrowDown') {
                e.preventDefault();
                focusTab();
              }
            }}
            onClick={(event) => {
              if (pad) return close();
              event.currentTarget.focus({ preventScroll: true });
              insertMath();
            }}
          >
            <Keyboard size={21} aria-hidden />
          </button>
        )}
      </div>
      {pad && (
        <MathPad
          dock={dock}
          field={pad}
          fieldId={fieldId}
          label={label}
          close={close}
          typeText={() => textAt(1)}
        />
      )}
      <div role='status' className='answer-notice text-xs text-muted-foreground'>
        {notice || (!pad && runs.some((r) => r.kind === 'math' && unfinished(r.value))
          ? 'Incomplete expression. You can still submit partial working.'
          : '')}
      </div>
    </div>
  );
}
