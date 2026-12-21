// Is the API reachable (#179)? Pure helpers for the dashboard page and its
// waking panel, ready for other pages later. Nothing here reads the network,
// the environment or the clock: the caller passes `now` in, so every
// transition can be tested as a table.

type Result = { readonly ok: boolean; readonly error?: string };

/** Every read failed as unreachable (a timeout, a network error or a 503). */
export function allUnavailable(results: readonly Result[]): boolean {
  return (
    results.length > 0 &&
    results.every((result) => !result.ok && result.error === 'unavailable')
  );
}

/** Some read failed for a reason other than a missing sign-in. */
export function someFailed(results: readonly Result[]): boolean {
  return results.some(
    (result) => !result.ok && result.error !== 'unauthenticated',
  );
}

/** How long the waking panel keeps probing before it gives up. */
export const wakeBudgetMs = 90_000;
/** Page refreshes after an "up" answer before the panel gives up. */
export const maxWakeRefreshes = 3;

/** The wait before probe number `attempt` (the first, 0, goes at once). */
export function nextWakeDelay(attempt: number): number {
  if (attempt <= 0) return 0;
  if (attempt === 1) return 2000;
  if (attempt === 2) return 3000;
  return 5000;
}

export type WakePhase = 'checking' | 'waiting' | 'refreshing' | 'gaveUp';
export type WakeState = {
  phase: WakePhase;
  /** Probes answered "down", plus refreshes that left the page waking. */
  attempt: number;
  /** Page refreshes asked for after an "up" answer. */
  refreshes: number;
  startedAt: number;
};
export type WakeEvent =
  | { type: 'result'; result: 'up' | 'notConfigured' }
  | { type: 'result'; result: 'down'; now: number }
  | { type: 'tick' }
  | { type: 'refreshDone'; now: number }
  | { type: 'retry'; now: number };

export function wakeInit(now: number): WakeState {
  return { phase: 'checking', attempt: 0, refreshes: 0, startedAt: now };
}

/** Would waiting for probe `attempt` end past the budget? */
const overBudget = (state: WakeState, attempt: number, now: number) =>
  now - state.startedAt + nextWakeDelay(attempt) > wakeBudgetMs;

export function wakeReducer(state: WakeState, event: WakeEvent): WakeState {
  switch (event.type) {
    case 'result': {
      if (event.result === 'down') {
        const attempt = state.attempt + 1;
        return {
          ...state,
          attempt,
          phase: overBudget(state, attempt, event.now) ? 'gaveUp' : 'waiting',
        };
      }
      if (event.result === 'up' && state.refreshes < maxWakeRefreshes)
        return {
          ...state,
          phase: 'refreshing',
          refreshes: state.refreshes + 1,
        };
      // Not configured, or refreshed often enough without the page loading.
      return { ...state, phase: 'gaveUp' };
    }
    case 'tick':
      return state.phase === 'waiting'
        ? { ...state, phase: 'checking' }
        : state;
    case 'refreshDone': {
      // The refresh finished and the page is still waking.
      if (state.phase !== 'refreshing') return state;
      const attempt = state.attempt + 1;
      return overBudget(state, attempt, event.now)
        ? { ...state, phase: 'gaveUp' }
        : { ...state, phase: 'waiting', attempt };
    }
    case 'retry':
      if (state.phase === 'gaveUp') return wakeInit(event.now);
      return state.phase === 'waiting'
        ? { ...state, phase: 'checking' }
        : state;
    default:
      return state;
  }
}
