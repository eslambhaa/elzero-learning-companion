'use client';
import { useEffect, useId, useReducer, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  nextWakeDelay,
  wakeDeadlineMs,
  wakeInit,
  wakeLoadFailed,
  wakeReducer,
  wakeRetryChoice,
  wakeSignedOutReload,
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
// line changes only when the panel gives up, so it is announced once (twice
// at most, when a refresh still running at the deadline finishes later).
// Signed out (the session ended while it waited), it reloads the page once
// per round so the page's own signed-out view takes over; a late answer from
// an ended round reloads nothing.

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
  // The refresh already asked for (its count; 0 for none), whether its
  // transition has started, and the round it belongs to while it runs.
  const refreshAsked = useRef(0);
  const refreshStarted = useRef(false);
  const refreshRound = useRef<number | null>(null);
  // Action calls not settled yet, whatever their round. Next sends server
  // actions one at a time, so a new call waits behind these.
  const unsettled = useRef(0);
  // The round that already reloaded the page for a signed-out answer.
  const signedOutReload = useRef<number | null>(null);
  // The state as last rendered, for an answer that settles later.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // One probe in flight at most per round; an answer that comes after
  // unmount, or for a round that already ended, is dropped. A failed call
  // (the browser is offline) counts as "down". Signed out, the page reloads
  // once, only for the round still checking; any other signed-out answer
  // counts as "down", which the reducer drops when its round has ended.
  useEffect(() => {
    if (phase !== 'checking' || probing.current === startedAt) return;
    const round = startedAt;
    probing.current = round;
    unsettled.current += 1;
    wakeApiAction()
      .catch(() => 'down' as const)
      .then((answer) => {
        unsettled.current -= 1;
        if (probing.current === round) probing.current = null;
        if (!mounted.current) return;
        let result = answer;
        if (result === 'signedOut') {
          if (
            wakeSignedOutReload(latest.current, round, signedOutReload.current)
          ) {
            signedOutReload.current = round;
            window.location.reload();
            return;
          }
          result = 'down';
        }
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
    refreshRound.current = startedAt;
    startTransition(() => router.refresh());
  }, [phase, refreshes, router, startedAt]);
  // The refresh's end is recorded in any phase, so a refresh that finishes
  // after the deadline still counts before "couldn't load" shows.
  useEffect(() => {
    const round = refreshRound.current;
    if (round === null) return;
    if (refreshPending) refreshStarted.current = true;
    else if (refreshStarted.current && mounted.current) {
      refreshStarted.current = false;
      refreshRound.current = null;
      dispatch({ type: 'refreshDone', now: Date.now(), round });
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
                // Given up with a call still unsettled, a new action would
                // queue behind it and send nothing: reload the page instead.
                const callUnsettled =
                  unsettled.current > 0 || refreshRound.current !== null;
                const choice = wakeRetryChoice(state, callUnsettled);
                if (choice === 'reload') window.location.reload();
                else if (choice === 'retry')
                  dispatch({ type: 'retry', now: Date.now() });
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
