import { Children, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { glideTo, nearest, pullRow, restingPlaces } from './use-row-pull';

/** One card at a time. The cards beside it show a faded edge, so it is clear there is more to swipe to. */
export function SwipeRow({ label, align, start = 0, children }: { label: string; align: 'centre' | 'start'; start?: number; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const touched = useRef(false);

  const fade = useCallback(() => {
    const element = row.current;
    if (!element?.children.length) return;
    const places = restingPlaces(element), current = nearest(places, element.scrollLeft);
    const width = (element.children[0] as HTMLElement).offsetWidth || 1;
    ([...element.children] as HTMLElement[]).forEach((card, index) => {
      card.style.opacity = String(1 - 0.5 * Math.min(1, Math.abs(places[index] - element.scrollLeft) / (width * 0.8)));
      card.toggleAttribute('data-current', index === current);
    });
  }, []);

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    // Stay on the starting card while fonts and widths settle, until the student moves the row.
    const settle = () => {
      if (!touched.current && start) element.scrollLeft = restingPlaces(element)[start] ?? 0;
      fade();
    };
    settle();
    if (typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(settle);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [fade, start]);

  const own = () => { touched.current = true; };
  return (
    <div ref={row} className="sh-swipe" data-align={align} role="group" aria-label={`${label}, swipe for more`} tabIndex={0}
      onScroll={fade} onTouchStart={own} onWheel={own} onKeyDown={own} onPointerDown={event => { own(); pullRow(event, true); }}>
      {Children.toArray(children).map((card, index) => (
        <div key={index} className="sh-slide" onFocus={event => { if (!event.currentTarget.hasAttribute('data-current')) { own(); glideTo(row.current!, restingPlaces(row.current!)[index]); } }}
          onClick={event => { if (!event.currentTarget.hasAttribute('data-current')) glideTo(row.current!, restingPlaces(row.current!)[index]); }}>{card}</div>
      ))}
    </div>
  );
}
