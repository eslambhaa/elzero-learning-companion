'use client';
import { useEffect, useState } from 'react';
import type { Locale } from '../../preferences';
import type { StartState } from './placement-copy';
import {
  PlacementView,
  type PlacementActions,
  type PlacementState,
} from './placement-view';

// A test that is open (#41): its questions live only in this component, never
// at an address, so leaving or reloading the page shows the conditions again
// and the next start draws new questions. Nothing is kept on the device. The
// result, after a submit, has its own address (?attempt=).
export function PlacementTest({
  locale,
  stageKey,
  stageTitle,
  timeZone,
  actions,
}: {
  locale: Locale;
  stageKey: string;
  stageTitle: string | null;
  timeZone: string | null;
  actions: PlacementActions;
}) {
  const [test, setTest] = useState<Extract<
    PlacementState,
    { kind: 'attempt' }
  > | null>(null);
  const open = test !== null;
  useEffect(() => {
    if (!open) return;
    // The start button is gone, so focus moves to the page's heading.
    document.getElementById('placement-heading')?.focus();
    // The browser's own "leave this page?" question.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    // A page the browser kept in memory and shows again after leaving.
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setTest(null);
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pageshow', back);
    };
  }, [open]);
  const start: PlacementActions['start'] = async (
    key,
    previous,
    form,
  ): Promise<StartState> => {
    const result = await actions.start(key, previous, form);
    if (result.status === 'started')
      setTest({
        kind: 'attempt',
        attemptId: result.attempt.id,
        attempt: { ok: true, data: result.attempt },
        questions: { ok: true, data: { questions: result.questions } },
        practical: result.practical,
      });
    return result;
  };
  return (
    <PlacementView
      locale={locale}
      stageKey={stageKey}
      stageTitle={stageTitle}
      timeZone={timeZone}
      state={test ?? { kind: 'intro' }}
      actions={{ ...actions, start }}
    />
  );
}
