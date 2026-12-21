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
/**
 * The browser's own limit on a round: the budget plus the last probe's time
 * (the server waits 8 s for /health). A call that never settles still ends
 * the round here.
 */
export const wakeDeadlineMs = wakeBudgetMs + 10_000;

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
  /** Page refreshes asked for after an "up" answer (the limit counts these). */
  refreshes: number;
  /** Page refreshes that finished, even after the round gave up. */
  refreshed: number;
  startedAt: number;
};
// `round` is the startedAt of the round a probe or a deadline belongs to; an
// event from an earlier round changes nothing.
export type WakeEvent =
  | { type: 'result'; result: 'up' | 'notConfigured'; round?: number }
  | { type: 'result'; result: 'down'; now: number; round?: number }
  | { type: 'expire'; round: number }
  | { type: 'tick' }
  | { type: 'refreshDone'; now: number; round?: number }
  | { type: 'retry'; now: number };

export function wakeInit(now: number): WakeState {
  return {
    phase: 'checking',
    attempt: 0,
    refreshes: 0,
    refreshed: 0,
    startedAt: now,
  };
}

/** Would waiting for probe `attempt` end past the budget? */
const overBudget = (state: WakeState, attempt: number, now: number) =>
  now - state.startedAt + nextWakeDelay(attempt) > wakeBudgetMs;

export function wakeReducer(state: WakeState, event: WakeEvent): WakeState {
  switch (event.type) {
    case 'result': {
      // Only the probe the panel is waiting for counts.
      if (state.phase !== 'checking') return state;
      if (event.round !== undefined && event.round !== state.startedAt)
        return state;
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
    case 'expire':
      // The round's deadline passed with a probe or a refresh unfinished.
      return event.round === state.startedAt && state.phase !== 'gaveUp'
        ? { ...state, phase: 'gaveUp' }
        : state;
    case 'tick':
      return state.phase === 'waiting'
        ? { ...state, phase: 'checking' }
        : state;
    case 'refreshDone': {
      // A refresh of this round finished and the page is still waking. It
      // counts as finished even when the deadline already ended the round.
      if (event.round !== undefined && event.round !== state.startedAt)
        return state;
      if (state.refreshed >= state.refreshes) return state;
      const refreshed = state.refreshed + 1;
      if (state.phase === 'gaveUp') return { ...state, refreshed };
      if (state.phase !== 'refreshing') return state;
      const attempt = state.attempt + 1;
      return overBudget(state, attempt, event.now)
        ? { ...state, refreshed, phase: 'gaveUp' }
        : { ...state, refreshed, phase: 'waiting', attempt };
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

/**
 * The panel gave up although the API answered: every refresh it allowed
 * finished and left the page waking, so the reads, not the server, are
 * failing. A refresh still running is not a failure yet.
 */
export function wakeLoadFailed(state: WakeState): boolean {
  return state.phase === 'gaveUp' && state.refreshed >= maxWakeRefreshes;
}

/**
 * What the panel's button does. Busy: nothing yet. Given up while an earlier
 * call to the server is still unsettled: Next sends server actions one at a
 * time, so a new probe would only queue behind it; reload the page instead.
 * Otherwise a new probe (or a new round).
 */
export function wakeRetryChoice(
  state: WakeState,
  callUnsettled: boolean,
): 'none' | 'retry' | 'reload' {
  if (state.phase === 'checking' || state.phase === 'refreshing') return 'none';
  return state.phase === 'gaveUp' && callUnsettled ? 'reload' : 'retry';
}

/**
 * Whether a "signedOut" answer reloads the page: only the probe of the round
 * the panel is checking, and once per round. An answer from an expired or
 * earlier round, or one that settles outside "checking", reloads nothing.
 */
export function wakeSignedOutReload(
  state: WakeState,
  round: number,
  reloadedRound: number | null,
): boolean {
  return (
    state.phase === 'checking' &&
    round === state.startedAt &&
    reloadedRound !== round
  );
}
