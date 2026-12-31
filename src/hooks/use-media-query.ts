import { useCallback, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string) {
  const subscribe = useCallback((update: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
