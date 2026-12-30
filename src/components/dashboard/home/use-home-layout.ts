import { useEffect, useState } from 'react';

/** Phones and upright iPads share the curved panel. Laptops and sideways iPads share the wide page. */
const STACKED = '(max-width: 1000px), (max-width: 1100px) and (orientation: portrait)';
const SMALL = '(max-width: 560px)';

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

export function useHomeLayout() {
  const stacked = useMedia(STACKED), small = useMedia(SMALL);
  return { stacked, small, perRow: stacked && small ? 3 : 5 };
}
