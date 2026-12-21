'use client';
import { useEffect, useId, useReducer, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  nextWakeDelay,
  wakeInit,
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
// gives up and offers a retry. Nothing here moves focus or animates, and the
// status line changes only when the panel gives up, so it is announced once.

const startState = (): WakeState => wakeInit(Date.now());

export function DashboardWaking({ locale }: { locale: Locale }) {
  const t = dashboardText[locale];
  const router = useRouter();
  const titleId = useId();
  const [state, dispatch] = useReducer(wakeReducer, undefined, startState);
  const [refreshPending, startTransition] = useTransition();
  const { phase, attempt, refreshes } = state;
  const mounted = useRef(false);
  const probing = useRef(false);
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

  // One probe in flight at most; an answer that comes after unmount is
  // dropped. A failed call (the browser is offline) counts as "down".
  useEffect(() => {
    if (phase !== 'checking' || probing.current) return;
    probing.current = true;
    wakeApiAction()
      .catch(() => 'down' as const)
      .then((result) => {
        probing.current = false;
        if (!mounted.current) return;
        if (result === 'down')
          dispatch({ type: 'result', result, now: Date.now() });
        else dispatch({ type: 'result', result });
      });
  }, [phase, attempt]);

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

  const gaveUp = phase === 'gaveUp';
  // A probe or a refresh is under way: "Try now" would do nothing yet.
  const busy = phase === 'checking' || phase === 'refreshing';
  return (
    <section className="page-content dashboard-page">
      <DashboardHeader locale={locale} />
      <div className="dashboard-grid" aria-busy={gaveUp ? undefined : 'true'}>
        <section
          className="dashboard-hero is-muted dashboard-waking"
          aria-labelledby={titleId}
        >
          <h2 id={titleId}>{gaveUp ? t.gaveUpTitle : t.wakingTitle}</h2>
          <p role="status" aria-live="polite">
            {gaveUp ? t.gaveUpBody : t.wakingBody}
          </p>
          <div className="dashboard-hero-actions">
            <button
              type="button"
              className="dashboard-pill dashboard-pill-primary"
              aria-disabled={busy ? 'true' : undefined}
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
