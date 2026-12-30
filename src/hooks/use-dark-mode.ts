import { useSyncExternalStore } from 'react';

const isDark = () => document.documentElement.classList.contains('dark');
function subscribe(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

/** Follows the page's theme. `useTheme` keeps its own copy, so it misses a switch made elsewhere, such as in the side menu. */
export const useDarkMode = () => useSyncExternalStore(subscribe, isDark, () => false);
