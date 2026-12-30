import type { PointerEvent } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isCentred = (row: HTMLElement) => row.dataset.align === 'centre';

/** Where each card in a row comes to rest. */
export function restingPlaces(row: HTMLElement): number[] {
  const cards = [...row.children] as HTMLElement[];
  if (!cards.length) return [];
  const style = getComputedStyle(row), start = parseFloat(style.paddingLeft) || 0, edge = parseFloat(style.scrollPaddingLeft) || 0;
  const furthest = row.scrollWidth - row.clientWidth;
  return cards.map(card => {
    const from = start + card.offsetLeft - cards[0].offsetLeft;
    return Math.max(0, Math.min(furthest, isCentred(row) ? from + card.offsetWidth / 2 - row.clientWidth / 2 : from - edge));
  });
}
export const nearest = (places: number[], at: number) =>
  places.reduce((best, place, index) => Math.abs(place - at) < Math.abs(places[best] - at) ? index : best, 0);

export function glideTo(row: HTMLElement, left: number) {
  row.style.scrollSnapType = 'none';
  row.scrollTo({ left, behavior: calm() ? 'auto' : 'smooth' });
  window.setTimeout(() => { row.style.scrollSnapType = ''; }, 480);
}

/** Stops the click that follows a drag from pressing whatever is under the pointer. */
export function swallowNextClick() {
  const stop = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
  window.addEventListener('click', stop, true);
  window.setTimeout(() => window.removeEventListener('click', stop, true), 60);
}

/** Fingers swipe a row by themselves. This lets a mouse pull it along in the same way. */
export function pullRow(event: PointerEvent<HTMLElement>, stepped: boolean) {
  if (event.pointerType !== 'mouse' || event.button) return;
  const row = event.currentTarget, startX = event.clientX, startLeft = row.scrollLeft;
  let pulling = false, moved = 0;
  const move = (next: globalThis.PointerEvent) => {
    moved = next.clientX - startX;
    if (!pulling) {
      if (Math.abs(moved) < 6) return;
      pulling = true;
      row.style.scrollSnapType = 'none';
    }
    next.preventDefault();
    row.scrollLeft = startLeft - moved;
  };
  const release = () => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', release, true);
    window.removeEventListener('pointercancel', release, true);
    if (!pulling) return;
    swallowNextClick();
    const places = restingPlaces(row);
    let to = nearest(places, row.scrollLeft);
    if (stepped && to === nearest(places, startLeft) && Math.abs(moved) > 40) to = Math.max(0, Math.min(places.length - 1, to + (moved < 0 ? 1 : -1)));
    glideTo(row, places[to]);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}
