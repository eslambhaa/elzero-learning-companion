'use client';
import { useActionState, useId, useRef, useState } from 'react';
import { Banner, Button, Card, ModalDialog } from '@elzero/ui';
import type { PlacementQuestionsResponse } from '@elzero/shared';
import type { Locale } from '../../preferences';
import {
  placementText,
  promptChoices,
  questionCount,
  type SubmitState,
} from './placement-copy';
import { PromptText } from '../../_placement-practical/practical-blocks';
import { inLanguage } from '../../_placement-practical/practical-copy';
import { settle } from './settle-action';

type Question = PlacementQuestionsResponse['questions'][number];

/** The submit outcome line, the content of the form's live region. */
export function SubmitOutcome({
  locale,
  state,
}: {
  locale: Locale;
  state: SubmitState;
}) {
  if (state.status !== 'error') return null;
  return <>{placementText[locale].submitOutcomes[state.error]}</>;
}

/** The bound server action: the route's stage key and attempt id are
 *  already applied. */
export type SubmitAction = (
  previous: SubmitState,
  form: FormData,
) => Promise<SubmitState>;

type FormState = { result: SubmitState; round: number };

/** The typed answers, kept when a request throws. */
function typedValues(form: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries())
    if (name.startsWith('answer.') && typeof value === 'string')
      values[name.slice(7)] = value;
  return values;
}

/** "3 questions" with the number isolated; Arabic "one" and "two" forms
 *  have no digit. */
function CountLine({ locale, n }: { locale: Locale; n: number }) {
  const label = questionCount(locale, n);
  const digits = String(n);
  if (!label.startsWith(digits)) return <>{label}</>;
  return (
    <>
      <bdi>{digits}</bdi>
      {label.slice(digits.length)}
    </>
  );
}

// The theory answers (#83b). Submitting freezes them, so it waits for the
// learner's yes in a confirm dialog that says how many are empty. Success
// redirects to the stored result; every error keeps the typed answers.
export function AnswersForm({
  locale,
  questions,
  submit,
}: {
  locale: Locale;
  questions: Question[];
  submit: SubmitAction;
}) {
  const t = placementText[locale].answers;
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [empty, setEmpty] = useState(0);
  const [state, formAction, pending] = useActionState(
    async (previous: FormState, form: FormData): Promise<FormState> => {
      const typed = typedValues(form);
      // A repeated submit of stored answers answers 409 and shows the
      // stored result, so a retry after a throw cannot save twice.
      const call = submit(previous.result, form);
      let result: SubmitState;
      try {
        result = await call;
      } catch {
        // Next's redirect is rethrown; any other throw keeps the answers.
        result = await settle(call, {
          status: 'error',
          error: 'unavailable',
          values: typed,
        });
      }
      return { result, round: previous.round + 1 };
    },
    { result: { status: 'idle' }, round: 0 },
  );
  const { result } = state;
  const n = questions.length;
  const titleId = `${id}-title`;
  const statusId = `${id}-status`;
  const openDialog = () => {
    if (pending) return;
    if (!formRef.current) return;
    // An unchosen radio group has no entry, so it counts as empty too.
    const typed = typedValues(new FormData(formRef.current));
    setEmpty(
      questions.filter(({ questionKey }) => !typed[questionKey]?.trim()).length,
    );
    setOpen(true);
  };
  const confirm = () => {
    if (pending) return;
    setOpen(false);
    formRef.current?.requestSubmit();
  };
  return (
    <Card className="habits-card placement-answers" aria-labelledby={titleId}>
      <h2 id={titleId}>{t.title}</h2>
      <p className="placement-muted">
        <CountLine locale={locale} n={n} />
      </p>
      {n === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <>
          <Banner tone="info">{t.notice}</Banner>
          <form
            id={`${id}-form`}
            ref={formRef}
            action={formAction}
            className="placement-form"
            noValidate
            onSubmit={(event) => {
              // One request at a time; the buttons stay focusable while
              // pending (aria-disabled, not disabled).
              if (pending) event.preventDefault();
            }}
          >
            <ol className="placement-questions" key={state.round}>
              {questions.map((question, i) => {
                const headingId = `${id}-q${i}`;
                const promptId = `${id}-p${i}`;
                const name = `answer.${question.questionKey}`;
                const saved =
                  result.status === 'error'
                    ? (result.values[question.questionKey] ?? '')
                    : '';
                const shown = inLanguage(
                  locale,
                  question.prompt,
                  question.promptEn,
                );
                const split = promptChoices(shown.text);
                return (
                  <li key={question.questionKey}>
                    <h3 id={headingId}>
                      {t.questionOf[0]}
                      <bdi>{i + 1}</bdi>
                      {t.questionOf[1]}
                      <bdi>{n}</bdi>
                    </h3>
                    <p
                      id={promptId}
                      className="placement-prompt"
                      lang={shown.lang}
                      dir={shown.dir}
                    >
                      <PromptText text={split ? split.question : shown.text} />
                    </p>
                    {split ? (
                      <div
                        className="placement-choices"
                        role="radiogroup"
                        aria-labelledby={`${headingId} ${promptId}`}
                        lang={shown.lang}
                      >
                        {split.choices.map(({ letter, text }) => (
                          <label key={letter} className="placement-choice">
                            <input
                              type="radio"
                              name={name}
                              value={letter}
                              defaultChecked={saved === letter}
                            />
                            <span dir={shown.dir}>
                              <PromptText text={text} />
                            </span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <textarea
                        name={name}
                        dir="auto"
                        rows={4}
                        maxLength={2000}
                        defaultValue={saved}
                        aria-labelledby={`${headingId} ${promptId}`}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </form>
          <p
            className={
              result.status === 'error'
                ? 'placement-outcome placement-error'
                : 'placement-outcome'
            }
            id={statusId}
            role="status"
            aria-live="polite"
          >
            <SubmitOutcome locale={locale} state={result} />
          </p>
          <Button
            className="placement-submit"
            onClick={openDialog}
            aria-disabled={pending || undefined}
            aria-busy={pending || undefined}
          >
            {t.submit}
          </Button>
          <ModalDialog
            open={open}
            onClose={() => setOpen(false)}
            title={t.dialogTitle}
            closeLabel={placementText[locale].start.close}
            className="placement-modal"
          >
            <p>{t.final}</p>
            {empty > 0 && (
              <p>
                <bdi>{empty}</bdi>
                {t.emptyOf}
                <bdi>{n}</bdi>
                {t.emptyTail}
              </p>
            )}
            <div className="placement-dialog-actions">
              <Button
                data-autofocus
                onClick={confirm}
                aria-disabled={pending || undefined}
                aria-busy={pending || undefined}
              >
                {t.confirm}
              </Button>
              <Button variant="text" onClick={() => setOpen(false)}>
                {t.keepEditing}
              </Button>
            </div>
          </ModalDialog>
        </>
      )}
    </Card>
  );
}
