/**
 * Common shape of every game engine. Engines are pure functions: state is always
 * recomputed from the append-only event list (see rummy.ts for the first one).
 * Amounts are integers in minor units of the game currency (PTS: 1 unit = 1 point).
 */
export interface AnyEvent {
  id: string;
  type: string;
  payload: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  createdAt?: string;
  userId?: string | null;
}

export interface BaseState {
  finished: boolean;
  winnerId: string | null;
  /** Net result per player; always sums to 0. */
  nets: Record<string, number>;
}

/** Events every game understands. Score events can be undone with 'void'. */
export const COMMON_EVENTS = ['void', 'end', 'pause', 'resume'] as const;

export interface Engine<R extends { game: string; variant: string }, S extends BaseState> {
  game: R['game'];
  variants: string[];
  players: { min: number; max: number };
  /** Event types this game adds to the common ones. */
  scoreEvents: string[];
  defaults(variant: string): R;
  sanitize(input: unknown, variant: string, playerIds: string[]): R | null;
  compute(rules: R, playerIds: string[], events: AnyEvent[]): S;
  /** Error code if this event can't be applied now, else null. */
  validate(
    rules: R,
    playerIds: string[],
    state: S,
    type: string,
    payload: Record<string, unknown>,
  ): string | null;
  /** Error code if the game can't be ended now (e.g. poker players not cashed out). */
  canEnd?(rules: R, playerIds: string[], state: S): string | null;
}

/** Drop voided events (and the void events themselves); stop at 'end'. */
export function activeEvents(events: AnyEvent[]): { list: AnyEvent[]; ended: boolean } {
  const voided = new Set(
    events.filter((e) => e.type === 'void').map((e) => String(e.payload.eventId)),
  );
  const list: AnyEvent[] = [];
  let ended = false;
  for (const e of events) {
    if (ended) break;
    if (e.type === 'end') {
      ended = true;
      break;
    }
    if (e.type === 'void' || e.type === 'pause' || e.type === 'resume' || voided.has(e.id))
      continue;
    list.push(e);
  }
  return { list, ended };
}

export const intIn = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
