'use client';
import { useActionState, useId, useState } from 'react';
import { Button, ModalDialog } from '@elzero/ui';
import type { Locale } from '../../preferences';
import { PlayIcon } from '../../roadmap/roadmap-icons';
import { momentText, placementText, type StartState } from './placement-copy';
import { settle } from './settle-action';

/** The start outcome line, the content of the form's live region. */
export function StartOutcome({
  locale,
  state,
  timeZone,
}: {
  locale: Locale;
  state: StartState;
  timeZone: string | null;
}) {
  if (state.status !== 'error') return null;
  const t = placementText[locale].startOutcomes;
  const { error, retryEligibleAt } = state;
  if (error === 'cooldown' || error === 'locked') {
    if (retryEligibleAt === null) return <>{t.notYet}</>;
    const line = t[error];
    return (
      <>
        {line.before}
        <bdi>{momentText(locale, retryEligibleAt, timeZone)}</bdi>
        {line.after}
      </>
    );
  }
  return <>{t[error]}</>;
}

/** The bound server action: the route's stage key is already applied. */
export type StartAction = (
  previous: StartState,
  form: FormData,
) => Promise<StartState>;

type FormState = { result: StartState; round: number };

// "Start the test" (#83b). Starting is a write, so it waits for the learner's
// yes in a confirm dialog. A start that works replaces this form with the test
// (placement-test.tsx); an error closes the dialog (focus goes back to the
// start button) and shows its line under the button.
export function StartForm({
  locale,
  start,
  timeZone,
}: {
  locale: Locale;
  start: StartAction;
  timeZone: string | null;
}) {
  const t = placementText[locale].start;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (previous: FormState, form: FormData): Promise<FormState> => {
      // Until the questions of an attempt were given, a repeated start
      // resumes it, so a retry after a throw never opens a second one.
      const call = start(previous.result, form);
      let result: StartState;
      try {
        result = await call;
      } catch {
        // Next's redirect goes on up; any other throw becomes an outcome.
        result = await settle(call, {
          status: 'error',
          error: 'unavailable',
          retryEligibleAt: null,
        });
      }
      setOpen(false);
      return { result, round: previous.round + 1 };
    },
    { result: { status: 'idle' }, round: 0 },
  );
  const failed = state.result.status === 'error';
  return (
    <div className="placement-start">
      <Button
        className="placement-start-button"
        onClick={() => setOpen(true)}
        aria-describedby={failed ? `${id}-status` : undefined}
      >
        <PlayIcon />
        {t.open}
      </Button>
      <p
        className={
          failed ? 'placement-outcome placement-error' : 'placement-outcome'
        }
        id={`${id}-status`}
        role="status"
        aria-live="polite"
      >
        <StartOutcome
          locale={locale}
          state={state.result}
          timeZone={timeZone}
        />
      </p>
      <ModalDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t.dialogTitle}
        closeLabel={t.close}
        className="placement-modal"
        describedBy={`${id}-resume ${id}-pending`}
      >
        <p id={`${id}-resume`}>{t.resume}</p>
        <p id={`${id}-pending`}>{t.pending}</p>
        <form
          action={formAction}
          className="placement-dialog-actions"
          onSubmit={(event) => {
            // One request at a time. The button stays focusable while
            // pending (aria-disabled, not disabled), so focus is never lost.
            if (pending) event.preventDefault();
          }}
        >
          <Button
            type="submit"
            data-autofocus
            aria-disabled={pending || undefined}
            aria-busy={pending || undefined}
          >
            {t.confirm}
          </Button>
          <Button variant="text" onClick={() => setOpen(false)}>
            {t.cancel}
          </Button>
        </form>
      </ModalDialog>
    </div>
  );
}
