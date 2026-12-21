'use client';
import { useEffect, useId, useReducer, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  nextWakeDelay,
  wakeDeadlineMs,
  wakeInit,
  wakeLoadFailed,
  wakeReducer,
  type WakeState,
} from '../api-reachability';
import type { Locale } from '../preferences';
import { wakeApiAction } from './actions';
import { dashboardText } from './dashboard-copy';
import { DashboardHeader } from './dashboard-header';

// The dashboard while the API is unreachable (#179). Every read failed as
// unavailable, which on the free hosting plan usually means the server is
// starting, so one panel in the hero slot stands in for the per-card errors.
// The browser asks /health one probe at a time with short waits between
// them, and refreshes the page when the API answers. After about 90 s it
// gives up and offers a retry; a deadline of its own ends the round even if a
// call never settles. Nothing here moves focus or animates, and the status
// line changes only when the panel gives up, so it is announced once.

const startState = (): WakeState => wakeInit(Date.now());

export function DashboardWaking({ locale }: { locale: Locale }) {
  const t = dashboardText[locale];
  const router = useRouter();
  const titleId = useId();
  const [state, dispatch] = useReducer(wakeReducer, undefined, startState);
  const [refreshPending, startTransition] = useTransition();
  const { phase, attempt, refreshes, startedAt } = state;
  const gaveUp = phase === 'gaveUp';
  const mounted = useRef(false);
  // The round (its startedAt) whose probe is in flight, or null. A probe left
  // behind by an expired round no longer holds the slot.
  const probing = useRef<number | null>(null);
  // The refresh already asked for (its count; 0 for none), and whether its
  // transition has started.
  const refreshAsked = useRef(0);
  const refreshStarted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // One probe in flight at most per round; an answer that comes after
  // unmount, or for a round that already ended, is dropped. A failed call
  // (the browser is offline) counts as "down".
  useEffect(() => {
    if (phase !== 'checking' || probing.current === startedAt) return;
    const round = startedAt;
    probing.current = round;
    wakeApiAction()
      .catch(() => 'down' as const)
      .then((result) => {
        if (probing.current === round) probing.current = null;
        if (!mounted.current) return;
        if (result === 'down')
          dispatch({ type: 'result', result, now: Date.now(), round });
        else dispatch({ type: 'result', result, round });
      });
  }, [phase, attempt, startedAt]);

  // The round's own deadline, whatever the probe or the refresh is doing. A
  // new round (Try again) or unmounting clears it.
  useEffect(() => {
    if (gaveUp) return;
    const timer = setTimeout(
      () => dispatch({ type: 'expire', round: startedAt }),
      Math.max(0, startedAt + wakeDeadlineMs - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [gaveUp, startedAt]);

  // The wait before the next probe. Leaving "waiting" (or unmounting) clears
  // it.
  useEffect(() => {
    if (phase !== 'waiting') return;
    const timer = setTimeout(
      () => dispatch({ type: 'tick' }),
      nextWakeDelay(attempt),
    );
    return () => clearTimeout(timer);
  }, [phase, attempt]);

  // The API answered: load the page's data again, once per "up". If it loads,
  // the dashboard replaces this panel. If the page is still here when the
  // refresh ends (the reads failed again), the panel goes on waiting.
  useEffect(() => {
    if (phase !== 'refreshing') {
      refreshAsked.current = 0;
      return;
    }
    if (refreshAsked.current === refreshes) return;
    refreshAsked.current = refreshes;
    refreshStarted.current = false;
    startTransition(() => router.refresh());
  }, [phase, refreshes, router]);
  useEffect(() => {
    if (phase !== 'refreshing') return;
    if (refreshPending) refreshStarted.current = true;
    else if (refreshStarted.current && mounted.current) {
      refreshStarted.current = false;
      dispatch({ type: 'refreshDone', now: Date.now() });
    }
  }, [phase, refreshPending]);

  // The API answered, but no refresh loaded the page: say so, not "can't
  // reach".
  const loadFailed = wakeLoadFailed(state);
  // A probe or a refresh is under way: "Try now" would do nothing yet.
  const busy = phase === 'checking' || phase === 'refreshing';
  return (
    <section className="page-content dashboard-page">
      <DashboardHeader locale={locale} />
      {/* Given up, the panel stands alone across the page, so the grid's
          columns and rows give way to a plain block (same element, so the
          status line is updated, not replaced). */}
      <div
        className={gaveUp ? 'dashboard-waking-alone' : 'dashboard-grid'}
        aria-busy={gaveUp ? undefined : 'true'}
      >
        <section
          className="dashboard-hero is-muted dashboard-waking"
          aria-labelledby={titleId}
        >
          <h2 id={titleId}>
            {loadFailed
              ? t.loadFailedTitle
              : gaveUp
                ? t.gaveUpTitle
                : t.wakingTitle}
          </h2>
          <p role="status" aria-live="polite">
            {loadFailed
              ? t.loadFailedBody
              : gaveUp
                ? t.gaveUpBody
                : t.wakingBody}
          </p>
          <div className="dashboard-hero-actions">
            <button
              type="button"
              className="dashboard-pill dashboard-pill-primary"
              aria-disabled={busy ? 'true' : undefined}
              aria-busy={busy ? 'true' : undefined}
              onClick={() => {
                if (!busy) dispatch({ type: 'retry', now: Date.now() });
              }}
            >
              {gaveUp ? t.gaveUpAction : t.wakingAction}
            </button>
          </div>
        </section>
        {gaveUp
          ? null
          : [1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="dashboard-placeholder"
                aria-hidden="true"
              />
            ))}
      </div>
    </section>
  );
}
