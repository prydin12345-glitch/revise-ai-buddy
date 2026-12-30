import { useCallback, useRef, type PointerEvent } from 'react';
import { swallowNextClick } from './use-row-pull';

interface Slot { x: number; y: number; w: number; h: number }
interface Flight { slots: Slot[]; copies: HTMLElement[]; box: HTMLElement; zoom: number; top: number; arrange(to: number, own: boolean): void; end(): void }

const SETTLE = 230;

/**
 * While subjects are being moved, a copy of every tile floats above the card so they can cross rows freely.
 * The real tiles only change place once, when the subject is let go.
 */
function takeOff(root: HTMLElement, at: number): Flight {
  const box = document.createElement('div');
  box.className = 'sh-fly';
  box.setAttribute('aria-hidden', 'true');
  root.append(box);
  const tiles = [...root.querySelectorAll<HTMLElement>('[data-sort-tile]')];
  const origin = box.getBoundingClientRect(), zoom = origin.width / box.offsetWidth || 1;
  const slots = tiles.map(tile => {
    const place = tile.getBoundingClientRect();
    return { x: (place.left - origin.left) / zoom, y: (place.top - origin.top) / zoom, w: place.width / zoom, h: place.height / zoom };
  });
  const put = (element: HTMLElement, { x, y, w, h }: Slot) => {
    element.style.width = `${w}px`; element.style.height = `${h}px`; element.style.transform = 'none'; element.style.translate = `${x}px ${y}px`;
  };
  const gap = document.createElement('i');
  put(gap, slots[at]);
  box.append(gap);
  const copies = tiles.map((tile, index) => {
    const copy = tile.cloneNode(true) as HTMLElement;
    copy.removeAttribute('aria-label'); copy.removeAttribute('data-sort-tile'); copy.tabIndex = -1;
    put(copy, slots[index]);
    box.append(copy);
    return copy;
  });
  tiles.forEach(tile => { tile.style.visibility = 'hidden'; });
  return {
    slots, copies, box, zoom, top: origin.top,
    arrange(to, own) {
      const order = copies.map((_, index) => index).filter(index => index !== at);
      order.splice(to, 0, at);
      order.forEach((index, place) => {
        const number = copies[index].querySelector('[data-place]');
        if (number) number.textContent = String(place + 1);
        if (index !== at || own) put(copies[index], slots[place]);
      });
      put(gap, slots[to]);
    },
    end() { tiles.forEach(tile => { tile.style.visibility = ''; }); box.remove(); },
  };
}

/** `onMove(from, to)` runs once, after the subject has settled into its new place. */
export function useTileDrag(onMove: (from: number, to: number) => void) {
  const flying = useRef(false);
  const settle = useCallback((flight: Flight, from: number, to: number) => {
    flight.arrange(to, true);
    window.setTimeout(() => {
      if (to !== from) onMove(from, to);
      window.setTimeout(() => { flight.end(); flying.current = false; }, 50);
    }, SETTLE);
  }, [onMove]);

  /** For taps and the keyboard: the same movement without dragging. */
  const slide = useCallback((root: HTMLElement | null, from: number, to: number) => {
    if (!root || flying.current) return;
    flying.current = true;
    const flight = takeOff(root, from);
    void flight.box.offsetWidth;
    flight.copies[from].classList.add('is-up');
    settle(flight, from, to);
  }, [settle]);

  const lift = useCallback((event: PointerEvent<HTMLElement>, from: number, onLift: () => void) => {
    if (flying.current || event.button) return;
    const root = event.currentTarget.closest<HTMLElement>('.student-home');
    if (!root) return;
    const { clientX: startX, clientY: startY, pointerId } = event;
    let flight: Flight | null = null, to = from, x = startX, y = startY;
    const draw = () => {
      if (!flight) return;
      const { slots, copies, zoom, box, top } = flight;
      const left = slots[from].x + (x - startX) / zoom, down = slots[from].y + (y - startY + top - box.getBoundingClientRect().top) / zoom;
      copies[from].style.translate = `${left}px ${down}px`;
      let best = to, nearestSlot = Infinity;
      slots.forEach((slot, index) => {
        // A little reluctance stops tiles flickering when the subject is between two places.
        const away = Math.hypot(slot.x - left, slot.y - down) - (index === to ? 10 : 0);
        if (away < nearestSlot) { nearestSlot = away; best = index; }
      });
      if (best !== to) { to = best; flight.arrange(to, false); }
    };
    const move = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      x = next.clientX; y = next.clientY;
      if (!flight) {
        if (Math.hypot(x - startX, y - startY) < 6) return;
        flying.current = true;
        flight = takeOff(root, from);
        flight.copies[from].classList.add('is-up', 'is-held');
        onLift();
      }
      next.preventDefault();
      draw();
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('scroll', draw, true);
      if (!flight) return;
      swallowNextClick();
      flight.copies[from].classList.remove('is-held');
      void flight.box.offsetWidth;
      settle(flight, from, drop ? to : from);
    };
    const release = (next: globalThis.PointerEvent) => { if (next.pointerId === pointerId) finish(true); };
    const cancel = () => finish(false);
    const escape = (next: KeyboardEvent) => { if (next.key === 'Escape' && flight) { next.stopPropagation(); finish(false); } };
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('scroll', draw, true);
  }, [settle]);

  return { lift, slide };
}
