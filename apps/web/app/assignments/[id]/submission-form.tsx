'use client';
import { useActionState, useEffect, useId, useRef } from 'react';
import { Banner, Button, Card } from '@elzero/ui';
import type { SubmissionError } from '../../api-client';
import type { Locale } from '../../preferences';
import {
  assignmentText,
  githubPrefix,
  keepSubmissionKey,
  type SubmitState,
} from './assignment-copy';

/** The bound server action: the route's assignment key is already applied. */
export type SubmitAction = (
  previous: SubmitState,
  form: FormData,
) => Promise<SubmitState>;

type FormState = { result: SubmitState; round: number };

// The GitHub-link form (#83a). The idempotency key is made on the first
// submit, never while rendering, so the server and client HTML match. It is
// kept only when the last try may have reached the API with the same link.
export function SubmissionForm({
  locale,
  submit,
  hasSubmission,
}: {
  locale: Locale;
  submit: SubmitAction;
  hasSubmission: boolean;
}) {
  const t = assignmentText[locale];
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const key = useRef<string | null>(null);
  const last = useRef<{ error: SubmissionError | null; value: string }>({
    error: null,
    value: '',
  });
  const [state, formAction, pending] = useActionState(
    async (previous: FormState, form: FormData): Promise<FormState> => {
      const value = String(form.get('githubUrl') ?? '');
      if (
        key.current === null ||
        !keepSubmissionKey(last.current.error, value === last.current.value)
      )
        key.current = crypto.randomUUID();
      form.set('key', key.current);
      const result = await submit(previous.result, form);
      last.current = {
        error: result.status === 'error' ? result.error : null,
        value,
      };
      return { result, round: previous.round + 1 };
    },
    { result: { status: 'idle' }, round: 0 },
  );
  const { result } = state;
  const error = result.status === 'error' ? result.error : null;
  // A new outcome remounts the field (to keep or clear the typed value),
  // which drops focus: put it back when the link needs fixing.
  useEffect(() => {
    if (error === 'invalid') field.current?.focus();
  }, [error, state.round]);
  const message =
    result.status === 'saved'
      ? t.outcomes.saved
      : error
        ? t.outcomes[error]
        : '';
  const hintId = `${id}-hint`;
  const statusId = `${id}-status`;
  return (
    <Card
      className="habits-card assignment-submit"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>{t.form.title}</h2>
      <Banner tone="info">{t.form.notice}</Banner>
      <form action={formAction} className="assignment-form" noValidate>
        <div className="field">
          <label htmlFor={`${id}-url`}>{t.form.label}</label>
          <input
            key={state.round}
            ref={field}
            defaultValue={result.status === 'error' ? result.value : ''}
            id={`${id}-url`}
            name="githubUrl"
            type="url"
            dir="ltr"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={500}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${statusId}` : hintId}
          />
          <p className="hint" id={hintId}>
            {t.form.hintStart}
            <bdi dir="ltr">{githubPrefix}</bdi>
            {t.form.hintEnd}
          </p>
        </div>
        <input type="hidden" name="key" />
        <p
          className={
            error ? 'assignment-outcome assignment-error' : 'assignment-outcome'
          }
          id={statusId}
          role="status"
          aria-live="polite"
        >
          {message}
        </p>
        <Button
          type="submit"
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {hasSubmission ? t.form.submitAgain : t.form.submit}
        </Button>
      </form>
    </Card>
  );
}
