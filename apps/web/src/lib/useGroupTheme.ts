import { useEffect } from 'react';
import type { GroupTheme } from '@shuffletally/shared';

/** Paint the page in a group's colours while one of its pages is open; restore on leave. */
export function useGroupTheme(theme: Partial<GroupTheme> | null | undefined) {
  const table = theme?.tableColor;
  const accent = theme?.accent;
  useEffect(() => {
    const root = document.documentElement;
    if (table && table !== 'felt') root.dataset.table = table;
    else delete root.dataset.table;
    if (accent && accent !== 'gold') root.dataset.accent = accent;
    else delete root.dataset.accent;
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute(
      'content',
      getComputedStyle(root).getPropertyValue('--bg').trim() || '#0e2a20',
    );
    return () => {
      delete root.dataset.table;
      delete root.dataset.accent;
    };
  }, [table, accent]);
}
