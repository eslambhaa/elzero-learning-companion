'use client';

import {
  PLACEMENT_REVIEW_FEEDBACK_MAX_LENGTH,
  type PlacementReviewDetail,
  type PlacementReviewFinalize,
} from '@elzero/shared';
import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import type { ReviewError } from '../../../../api-client';
import { PromptText } from '../../../../_placement-practical/practical-blocks';
import { inLanguage } from '../../../../_placement-practical/practical-copy';
import { ProjectBrief } from '../../../../_placement-project/project-brief';
import { projectText } from '../../../../_placement-project/project-copy';
import { projectFiles } from '../../../../_placement-project/project-files';
import {
  ProjectReview,
  type ProjectOutcomes,
} from '../../../../_placement-project/project-review';
import type { Locale } from '../../../../preferences';
import { adminPlacementReviewsCopy } from '../../../placement-reviews-copy';
import { AnswerText, hiddenCount } from '../answer-text';
import type { PlacementReviewActionResult } from '../../placement-actions';

export type PlacementReviewActions = {
  release: (
    attemptId: string,
  ) => Promise<
    PlacementReviewActionResult<{ state: 'review_needed' | 'claimed' }>
  >;
  finalize: (
    attemptId: string,
    body: PlacementReviewFinalize,
  ) => Promise<PlacementReviewActionResult<{ verdict: 'pass' | 'fail' }>>;
};

type Ticks = Record<string, Record<string, boolean>>;
type Message =
  | { tone: 'status'; text: string }
  | { tone: 'error'; text: string; error: ReviewError }
  | null;

const feedbackMax = PLACEMENT_REVIEW_FEEDBACK_MAX_LENGTH;

/** The score the server will compute: round(100 × met / total, 2). */
export function previewScore(review: PlacementReviewDetail, ticks: Ticks) {
  let met = 0;
  let total = 0;
  for (const question of review.questions)
    for (const criterion of question.rubric) {
      total += 1;
      if (ticks[question.questionKey]?.[criterion.key]) met += 1;
    }
  return total === 0 ? 0 : Math.round((10000 * met) / total) / 100;
}

// /admin/reviews/placement/[attemptId] (issue 117, part 117b): the reviewer who holds
// a placement practical reads each task, the learner's answer as plain
// text (bidi controls and invisible characters marked) and ticks each
// criterion met. A project also shows as a page in a closed frame, and its
// checks tick what they found: a suggestion the reviewer can change. The score shown is a preview: the server
// recomputes it on Finalize, which asks first because it can't be changed.
// The learner is never named; the reviewer is never shown to the learner.
export function PlacementReviewView({
  locale,
  review,
  error,
  actions,
}: {
  locale: Locale;
  review: PlacementReviewDetail | null;
  error?: ReviewError;
  actions: PlacementReviewActions;
}) {
  const t = adminPlacementReviewsCopy[locale];
  const r = t.review;
  const id = useId();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [ticks, setTicks] = useState<Ticks>(() =>
    Object.fromEntries(
      (review?.questions ?? []).map((q) => [
        q.questionKey,
        Object.fromEntries(q.rubric.map((c) => [c.key, false])),
      ]),
    ),
  );
  // What the site found in a project, per question and criterion.
  const [found, setFound] = useState<Record<string, ProjectOutcomes>>({});
  // A tick somebody set by hand stays when the checks end after it.
  const touched = useRef(new Set<string>());
  const [feedback, setFeedback] = useState('');
  const [message, setMessage] = useState<Message>(
    error ? { tone: 'error', text: t.errors[error], error } : null,
  );
  const [confirming, setConfirming] = useState(false);
  const [dialogError, setDialogError] = useState<ReviewError | null>(null);
  const [verdict, setVerdict] = useState<'pass' | 'fail' | null>(null);
  // Bumped on every outcome; focus follows once the dialog has closed.
  const [outcomes, setOutcomes] = useState(0);
  const [dialogErrors, setDialogErrors] = useState(0);
  const focusResult = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const dialogErrorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (confirming || !focusResult.current) return;
    focusResult.current = false;
    (alertRef.current ?? statusRef.current)?.focus();
  }, [outcomes, confirming]);
  useEffect(() => {
    if (dialogErrors > 0) dialogErrorRef.current?.focus();
  }, [dialogErrors]);

  const numbers = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    maximumFractionDigits: 2,
  });
  const times = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  });

  const back = (
    <p>
      <Link className="admin-back" href="/admin/reviews">
        {r.back}
      </Link>
    </p>
  );
  const signIn = (key: ReviewError | null | undefined, path: string) =>
    key === 'unauthenticated' && (
      <>
        {' '}
        <Link href={`/login?next=${encodeURIComponent(path)}`}>{t.signIn}</Link>
      </>
    );

  if (!review)
    return (
      <>
        <p className="alert" role="alert">
          {t.errors[error ?? 'unavailable']}{' '}
          {error === 'unavailable' || !error ? <a href="">{t.reload}</a> : null}
          {signIn(error, '/admin/reviews')}
        </p>
        {back}
      </>
    );

  const attemptId = review.attemptId;
  const path = `/admin/reviews/placement/${attemptId}`;
  const score = previewScore(review, ticks);
  const tooLong = feedback.length > feedbackMax;
  const n = review.questions.length;

  function settle() {
    focusResult.current = true;
    setOutcomes((k) => k + 1);
  }
  function fail(result: { ok: false; error: ReviewError }) {
    // Every tick and the feedback are kept.
    settle();
    setMessage({
      tone: 'error',
      text: t.errors[result.error],
      error: result.error,
    });
    if (result.error === 'review_conflict') router.refresh();
  }

  function release() {
    if (busy) return;
    setMessage(null);
    startTransition(async () => {
      const result = await actions.release(attemptId);
      if (!result.ok) return fail(result);
      router.push('/admin/reviews');
    });
  }

  function finalize() {
    if (busy || tooLong) return;
    setDialogError(null);
    const body: PlacementReviewFinalize = {
      criteria: ticks,
      feedback: feedback.trim() === '' ? null : feedback,
    };
    startTransition(async () => {
      const result = await actions.finalize(attemptId, body);
      if (!result.ok && result.error !== 'review_conflict') {
        // Keep the dialog; the error is read and focused inside it.
        setDialogError(result.error);
        setDialogErrors((k) => k + 1);
        return;
      }
      setConfirming(false);
      if (!result.ok) return fail(result);
      settle();
      setVerdict(result.data.verdict);
      setMessage({ tone: 'status', text: r.finalized });
    });
  }

  // A criterion that needs a person's judgment is never ticked for them.
  function suggest(
    question: PlacementReviewDetail['questions'][number],
    outcomes: ProjectOutcomes,
  ) {
    setFound((all) => ({ ...all, [question.questionKey]: outcomes }));
    setTicks((current) => ({
      ...current,
      [question.questionKey]: Object.fromEntries(
        question.rubric.map(({ key, person }) => [
          key,
          touched.current.has(`${question.questionKey}.${key}`)
            ? current[question.questionKey]?.[key] === true
            : outcomes[key] === 'met' && !person,
        ]),
      ),
    }));
  }

  const closeDialog = () => {
    if (busy) return;
    setConfirming(false);
    setDialogError(null);
  };

  const facts = (
    <Card
      className="admin-card admin-review-card"
      aria-labelledby={`${id}-facts`}
    >
      <div className="admin-card-head">
        <AppIcon name="info" />
        <h2 id={`${id}-facts`}>{r.factsTitle}</h2>
      </div>
      <dl className="admin-facts admin-review-facts">
        <div>
          <dt>{r.attemptLabel}</dt>
          <dd>
            <bdi dir="ltr" className="mono" title={attemptId}>
              {`${attemptId.slice(0, 8)}…`}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{r.stageLabel}</dt>
          <dd>
            <bdi dir="ltr" className="mono">
              {review.stageKey}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{r.statusLabel}</dt>
          <dd>{verdict ? r.finalized : r.claimed}</dd>
        </div>
        <div>
          <dt>{r.dueLabel}</dt>
          <dd>
            <time dateTime={review.dueAt}>
              {times.format(new Date(review.dueAt))} <bdi>{r.utc}</bdi>
            </time>
          </dd>
        </div>
      </dl>
    </Card>
  );

  // The status line keeps one role, so each new text is announced; an
  // error is its own alert.
  const status = (
    <>
      <p
        ref={statusRef}
        tabIndex={-1}
        className="admin-result"
        role="status"
        aria-live="polite"
      >
        {message?.tone === 'status'
          ? message.text
          : busy && !confirming
            ? r.working
            : ''}
      </p>
      {message?.tone === 'error' && (
        <p
          ref={alertRef}
          tabIndex={-1}
          className="admin-result alert"
          role="alert"
        >
          {message.text}
          {signIn(message.error, path)}
        </p>
      )}
    </>
  );

  if (verdict)
    return (
      <>
        {facts}
        {status}
        <Card
          className="admin-card admin-final-card"
          aria-labelledby={`${id}-final`}
        >
          <div className="admin-card-head">
            <AppIcon name="check" />
            <h2 id={`${id}-final`}>{r.finalized}</h2>
          </div>
          <dl className="admin-facts">
            <div>
              <dt>{r.verdict}</dt>
              <dd>
                <strong>{r.verdicts[verdict]}</strong>
              </dd>
            </div>
          </dl>
          {back}
        </Card>
      </>
    );

  const feedbackHintId = `${id}-feedback-hint`;
  const feedbackCountId = `${id}-feedback-count`;
  const feedbackErrorId = `${id}-feedback-error`;
  const scoreHintId = `${id}-score-hint`;
  return (
    <>
      {facts}
      {status}
      <form
        className="admin-form placement-review-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !tooLong) setConfirming(true);
        }}
      >
        {review.questions.map((question, i) => {
          const headingId = `${id}-q${i}`;
          const answerLabelId = `${id}-answer-label-${i}`;
          const hidden = hiddenCount(question.answer);
          const shown = inLanguage(locale, question.prompt, question.promptEn);
          const names = projectFiles(question.prompt);
          const outcomes = found[question.questionKey];
          const checks = projectText[locale].checks;
          return (
            <Card
              key={question.questionKey}
              className="admin-card placement-review-task"
              aria-labelledby={headingId}
            >
              <div className="admin-card-head">
                <AppIcon name="tune" />
                <h2 id={headingId}>
                  {r.taskOf[0]}
                  <bdi>{numbers.format(i + 1)}</bdi>
                  {r.taskOf[1]}
                  <bdi>{numbers.format(n)}</bdi>
                </h2>
              </div>
              <h3>{r.promptLabel}</h3>
              {names ? (
                <details>
                  <summary>{r.projectText}</summary>
                  <ProjectBrief
                    text={shown.text}
                    lang={shown.lang}
                    dir={shown.dir}
                  />
                </details>
              ) : (
                <p
                  className="placement-review-prompt"
                  lang={shown.lang}
                  dir={shown.dir}
                >
                  <PromptText text={shown.text} />
                </p>
              )}
              <h3 id={answerLabelId}>{r.answerLabel}</h3>
              <p className="hint">{names ? r.projectHint : r.answerHint}</p>
              {hidden > 0 && (
                <p className="admin-note placement-review-hidden-note">
                  {r.hidden(numbers.format(hidden))}
                </p>
              )}
              {names ? (
                <ProjectReview
                  locale={locale}
                  names={names}
                  answer={question.answer}
                  rubric={question.rubric}
                  onChecked={(outcome) => suggest(question, outcome)}
                />
              ) : (
                <AnswerText
                  answer={question.answer}
                  labelledBy={answerLabelId}
                />
              )}
              <fieldset className="placement-review-criteria">
                <legend>{r.criteriaLegend}</legend>
                {question.rubric.length === 0 ? (
                  <p className="hint">{r.noCriteria}</p>
                ) : (
                  question.rubric.map((criterion) => {
                    const fieldId = `${id}-c-${i}-${criterion.key}`;
                    const line = inLanguage(
                      locale,
                      criterion.observation,
                      criterion.observationEn,
                    );
                    return (
                      <div
                        className="placement-review-criterion"
                        key={criterion.key}
                      >
                        <input
                          id={fieldId}
                          type="checkbox"
                          name={`${question.questionKey}.${criterion.key}`}
                          checked={
                            ticks[question.questionKey]?.[criterion.key] ===
                            true
                          }
                          disabled={busy}
                          onChange={(event) => {
                            const met = event.target.checked;
                            touched.current.add(
                              `${question.questionKey}.${criterion.key}`,
                            );
                            setTicks((current) => ({
                              ...current,
                              [question.questionKey]: {
                                ...current[question.questionKey],
                                [criterion.key]: met,
                              },
                            }));
                          }}
                        />
                        <label
                          htmlFor={fieldId}
                          lang={line.lang}
                          dir={line.dir}
                        >
                          <PromptText text={line.text} />
                        </label>
                        {outcomes && (
                          <span
                            className="project-outcome"
                            data-outcome={outcomes[criterion.key]}
                          >
                            {checks[outcomes[criterion.key] ?? 'unknown']}
                            {criterion.person ? `. ${checks.person}` : ''}
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </fieldset>
            </Card>
          );
        })}
        <Card
          className="admin-card admin-score-card"
          aria-labelledby={`${id}-score`}
        >
          <div className="admin-card-head">
            <AppIcon name="check" />
            <h2 id={`${id}-score`}>{r.score}</h2>
          </div>
          <p
            className="admin-total"
            aria-live="polite"
            aria-describedby={scoreHintId}
          >
            {r.score}: <bdi>{numbers.format(score)}</bdi> /{' '}
            <bdi>{numbers.format(100)}</bdi>
          </p>
          <p className="hint" id={scoreHintId}>
            {r.scoreHint}
          </p>
          <div className="field">
            <label htmlFor={`${id}-feedback`}>{r.feedbackLabel}</label>
            <textarea
              id={`${id}-feedback`}
              name="feedback"
              dir="auto"
              rows={6}
              maxLength={feedbackMax}
              value={feedback}
              disabled={busy}
              onChange={(event) => setFeedback(event.target.value)}
              aria-invalid={tooLong || undefined}
              aria-describedby={[
                feedbackHintId,
                feedbackCountId,
                tooLong ? feedbackErrorId : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
            <p className="hint" id={feedbackHintId}>
              {r.feedbackHint}
            </p>
            <p className="hint" id={feedbackCountId}>
              {r.charactersLeft}{' '}
              <bdi>
                {numbers.format(Math.max(0, feedbackMax - feedback.length))}
              </bdi>
            </p>
            {tooLong && (
              <p className="admin-field-error" id={feedbackErrorId}>
                {r.feedbackTooLong}
              </p>
            )}
          </div>
          <div className="admin-dialog-actions admin-score-actions">
            <Button type="submit" disabled={busy || tooLong}>
              {r.finalize}
            </Button>
            <Button
              variant="outlined"
              disabled={busy}
              aria-describedby={`${id}-release-hint`}
              onClick={release}
            >
              {r.release}
            </Button>
          </div>
          <p className="hint" id={`${id}-release-hint`}>
            {r.releaseHint}
          </p>
          {back}
        </Card>
      </form>

      <ModalDialog
        open={confirming}
        onClose={closeDialog}
        title={r.confirmTitle}
        closeLabel={r.cancel}
        describedBy={`${id}-final-warning`}
        className="admin-modal"
      >
        <dl className="admin-facts">
          <div>
            <dt>{r.score}</dt>
            <dd>
              <bdi>{numbers.format(score)}</bdi> /{' '}
              <bdi>{numbers.format(100)}</bdi>
            </dd>
          </div>
        </dl>
        <p id={`${id}-final-warning`}>
          <strong>{r.final}</strong> {r.finalDetail}
        </p>
        {dialogError && (
          <p
            ref={dialogErrorRef}
            className="alert admin-dialog-error"
            role="alert"
            tabIndex={-1}
          >
            {t.errors[dialogError]}
            {signIn(dialogError, path)}
          </p>
        )}
        <div className="admin-dialog-actions">
          <Button
            variant="text"
            onClick={closeDialog}
            disabled={busy}
            data-autofocus
          >
            {r.cancel}
          </Button>
          <Button
            onClick={finalize}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? r.finalizing : r.confirm}
          </Button>
        </div>
      </ModalDialog>
    </>
  );
}
