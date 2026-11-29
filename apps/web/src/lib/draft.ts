/**
 * Drops recorded while a round is still being played (kept on this phone until the round is saved).
 * Keyed by game and round number, so a draft never leaks into the next round.
 */
export type DropKind = 'drop' | 'middleDrop';
export type Draft = Record<string, DropKind>;

const key = (gameId: string, round: number) => `st.draft.${gameId}.${round}`;

export function loadDraft(gameId: string, round: number): Draft {
  try {
    return JSON.parse(localStorage.getItem(key(gameId, round)) ?? '{}') as Draft;
  } catch {
    return {};
  }
}

export function saveDraft(gameId: string, round: number, draft: Draft) {
  try {
    if (Object.keys(draft).length) localStorage.setItem(key(gameId, round), JSON.stringify(draft));
    else localStorage.removeItem(key(gameId, round));
  } catch {
    /* ignore */
  }
}
