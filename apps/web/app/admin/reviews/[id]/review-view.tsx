'use client';

import {
  manualReviewScoresBodySchema,
  type ManualReviewReviewerView,
  type ReviewRubricCriterion,
  type ReviewerWork,
} from '@elzero/shared';
import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from 'react';
import type { ReviewError } from '../../../api-client';
import type { Locale } from '../../../preferences';
import { adminReviewsCopy, type ReviewsCopy } from '../../reviews-copy';
import { AssignmentName, ShortId } from '../queue-view';

export type ReviewActionResult =
  | { ok: true; review: ManualReviewReviewerView }
  | { ok: false; error: ReviewError };
export type ReviewWorkActions = {
  saveScores: (
    reviewId: string,
    body: { scores: Record<string, number>; feedback: string },
  ) => Promise<ReviewActionResult>;
  finalize: (reviewId: string) => Promise<ReviewActionResult>;
};

const feedbackMax = 10000;
type Scores = Record<string, string>;
type FieldErrors = { scores: Record<string, boolean>; feedback: boolean };
type Message =
  | { tone: 'status'; text: string }
  | { tone: 'error'; text: string; error?: ReviewError }
  | null;

const scoreText = (review: ManualReviewReviewerView, key: string) => {
  const value = review.scores?.[key];
  return value === undefined ? '' : String(value);
};
const wholeIn = (value: string, max: number) =>
  /^\d{1,3}$/.test(value.trim()) && Number(value) <= max;

// The rubric criterion label, or the key itself for a criterion this copy
// does not know.
function CriterionName({
  t,
  rubricKey,
}: {
  t: ReviewsCopy;
  rubricKey: string;
}) {
  const label = (t.criteria as Record<string, string>)[rubricKey];
  return label ? (
    <>{label}</>
  ) : (
    <bdi dir="ltr" className="mono">
      {rubricKey}
    </bdi>
  );
}

// /admin/reviews/[id] (#37, 37b): the working view of a review the reviewer
// holds. Scores and feedback are saved with the unchanged 0017 routes;
// Finalize asks for confirmation in a modal dialog and uses the saved
// values only. The total and threshold shown here only help the reviewer:
// the server calculates the result. A finalized review is read-only. An
// appeal shows nothing of the original review (question 5).
export function ReviewWorkView({
  locale,
  work,
  actions,
  error,
  taskUrl = null,
}: {
  locale: Locale;
  work: ReviewerWork | null;
  actions: ReviewWorkActions;
  error?: ReviewError;
  /** The assignment's page on Elzero Web School, from the server catalog. */
  taskUrl?: string | null;
}) {
  const t = adminReviewsCopy[locale];
  const r = t.review;
  const id = useId();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [review, setReview] = useState(work?.review ?? null);
  const [scores, setScores] = useState<Scores>(() =>
    Object.fromEntries(
      (work?.rubric ?? []).map(
        (c) => [c.key, work ? scoreText(work.review, c.key) : ''] as const,
      ),
    ),
  );
  const [feedback, setFeedback] = useState(work?.review.feedback ?? '');
  const [errors, setErrors] = useState<FieldErrors>({
    scores: {},
    feedback: false,
  });
  const [message, setMessage] = useState<Message>(
    error ? { tone: 'error', text: t.errors[error], error } : null,
  );
  const [confirming, setConfirming] = useState(false);
  const [dialogError, setDialogError] = useState<ReviewError | null>(null);
  // Bumped on every outcome; focus follows once the dialog has closed.
  const [outcomes, setOutcomes] = useState(0);
  const [dialogErrors, setDialogErrors] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const dialogErrorRef = useRef<HTMLParagraphElement>(null);
  // Save and Finalize are disabled while they run, and after Finalize the
  // form is gone, so focus moves to the result (the error, or the status
  // line), which is then read. This runs after the dialog returned focus to
  // its opener; Back and Esc leave focus with the opener.
  const focusStatus = useRef(false);
  useEffect(() => {
    if (confirming || !focusStatus.current) return;
    focusStatus.current = false;
    (alertRef.current ?? statusRef.current)?.focus();
  }, [outcomes, confirming]);
  useEffect(() => {
    if (dialogErrors > 0) dialogErrorRef.current?.focus();
  }, [dialogErrors]);

  // A refresh after a conflict brings the stored review; the form keeps
  // what the reviewer typed.
  const stored = work?.review;
  useEffect(() => {
    if (stored) setReview(stored);
  }, [stored]);

  const numbers = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
  const times = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  const time = (value: string) => (
    <time dateTime={value}>
      {times.format(new Date(value))} <bdi>{t.utc}</bdi>
    </time>
  );

  if (!work || !review)
    return (
      <>
        <p className="alert" role="alert">
          {t.errors[error ?? 'unavailable']}{' '}
          {error === 'unavailable' || !error ? <a href="">{t.reload}</a> : null}
        </p>
        <p>
          <Link className="admin-back" href="/admin/reviews">
            {t.back}
          </Link>
        </p>
      </>
    );

  const rubric = [...work.rubric].sort((x, y) => x.position - y.position);
  const maxTotal = rubric.reduce((sum, c) => sum + c.maxPoints, 0);
  const total = rubric.reduce(
    (sum, c) =>
      sum +
      (wholeIn(scores[c.key] ?? '', c.maxPoints) ? Number(scores[c.key]) : 0),
    0,
  );
  const savedTotal = rubric.reduce(
    (sum, c) => sum + (review.scores?.[c.key] ?? 0),
    0,
  );
  const dirty =
    feedback !== (review.feedback ?? '') ||
    rubric.some((c) => (scores[c.key] ?? '') !== scoreText(review, c.key));
  const unsaved = review.state !== 'audit' || dirty;
  const canFinalize = !unsaved && !busy;
  const passLine =
    work.passThreshold === 70
      ? r.pass70
      : r.passAt(numbers.format(work.passThreshold));
  const finalized = review.state === 'finalized';
  const describedBy = (...ids: (string | false | undefined)[]) =>
    ids.filter(Boolean).join(' ') || undefined;
  const range = (c: ReviewRubricCriterion) =>
    `(${numbers.format(0)}–${numbers.format(c.maxPoints)})`;

  // Focus moves to the result once the dialog, if open, has closed.
  function settle() {
    focusStatus.current = true;
    setOutcomes((n) => n + 1);
  }

  function fail(result: { ok: false; error: ReviewError }) {
    // Every value the reviewer typed is kept.
    settle();
    if (result.error === 'review_conflict') {
      setMessage({ tone: 'error', text: r.changed });
      router.refresh();
      return;
    }
    setMessage({
      tone: 'error',
      text: t.errors[result.error],
      error: result.error,
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review) return;
    const scoreErrors = Object.fromEntries(
      rubric.map((c) => [c.key, !wholeIn(scores[c.key] ?? '', c.maxPoints)]),
    );
    const feedbackError =
      feedback.trim() === '' || feedback.length > feedbackMax;
    const body = manualReviewScoresBodySchema.safeParse({
      scores: Object.fromEntries(
        rubric.map((c) => [c.key, Number((scores[c.key] ?? '').trim())]),
      ),
      feedback,
    });
    if (
      !body.success ||
      feedbackError ||
      Object.values(scoreErrors).some(Boolean)
    ) {
      setErrors({ scores: scoreErrors, feedback: feedbackError });
      setMessage({ tone: 'error', text: r.formInvalid });
      // Focus the first field to fix; its error is read with it.
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    setErrors({ scores: {}, feedback: false });
    setMessage(null);
    const reviewId = review.id;
    startTransition(async () => {
      const result = await actions.saveScores(reviewId, body.data);
      if (!result.ok) return fail(result);
      settle();
      setReview(result.review);
      // The form shows the saved values as stored (05 is 5), so Finalize
      // is not held back by a spelling of the same number.
      const saved = result.review;
      setScores(
        Object.fromEntries(rubric.map((c) => [c.key, scoreText(saved, c.key)])),
      );
      setMessage({ tone: 'status', text: r.saved });
    });
  }

  function finalize() {
    if (!review || !canFinalize) return;
    const reviewId = review.id;
    setDialogError(null);
    startTransition(async () => {
      const result = await actions.finalize(reviewId);
      if (!result.ok && result.error !== 'review_conflict') {
        // Keep the dialog; the error is read and focused inside it.
        setDialogError(result.error);
        setDialogErrors((n) => n + 1);
        return;
      }
      setConfirming(false);
      if (!result.ok) return fail(result);
      settle();
      setReview(result.review);
      setMessage({ tone: 'status', text: r.finalized });
    });
  }

  const closeDialog = () => {
    if (busy) return;
    setConfirming(false);
    setDialogError(null);
  };

  // An ended session offers the way back to this review.
  const signIn = (key: ReviewError | null | undefined) =>
    key === 'unauthenticated' && (
      <>
        {' '}
        <Link
          href={`/login?next=${encodeURIComponent(`/admin/reviews/${review.id}`)}`}
        >
          {t.signIn}
        </Link>
      </>
    );

  const header = (
    <Card
      className="admin-card admin-review-card"
      aria-labelledby={`${id}-title`}
    >
      <div className="admin-card-head">
        <AppIcon name="info" />
        <h2 id={`${id}-title`}>
          <AssignmentName locale={locale} assignment={work.assignment} />
        </h2>
      </div>
      <dl className="admin-facts admin-review-facts">
        <div>
          <dt>{r.title}</dt>
          <dd>
            <ShortId id={review.id} />
          </dd>
        </div>
        <div>
          <dt>{r.keyLabel}</dt>
          <dd>
            <bdi dir="ltr" className="mono">
              {work.assignment.key}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{r.typeLabel}</dt>
          <dd>{t.types[review.reason]}</dd>
        </div>
        <div>
          <dt>{r.statusLabel}</dt>
          <dd>{r.states[review.state]}</dd>
        </div>
        <div>
          <dt>{r.dueLabel}</dt>
          <dd>{time(review.dueAt)}</dd>
        </div>
        <div>
          <dt>{r.submittedLabel}</dt>
          <dd>{time(work.assignment.submittedAt)}</dd>
        </div>
        {work.assignment.githubUrl !== null && (
          <div>
            <dt>{r.urlLabel}</dt>
            <dd>
              <bdi dir="ltr" className="mono">
                {work.assignment.githubUrl}
              </bdi>
            </dd>
          </div>
        )}
      </dl>
      {work.assignment.githubUrl !== null && (
        <p>
          <a
            href={work.assignment.githubUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            referrerPolicy="no-referrer"
          >
            {r.github} <span className="visually-hidden">{r.newTab}</span>
          </a>
        </p>
      )}
      {/* A code submission (0044): the code as plain text, never run. */}
      {work.assignment.code && (
        <div role="group" aria-labelledby="review-code-title">
          <h3 id="review-code-title">{r.codeTitle}</h3>
          <p className="hint">{r.codeNote}</p>
          {(['html', 'css', 'script'] as const)
            .filter((part) => work.assignment.code![part] !== '')
            .map((part) => (
              <div key={part}>
                <p id={`review-code-${part}`}>{r.codeParts[part]}</p>
                <div
                  className="code-draft-text"
                  role="region"
                  aria-labelledby={`review-code-${part}`}
                  tabIndex={0}
                  dir="ltr"
                >
                  <pre className="mono">{work.assignment.code![part]}</pre>
                </div>
              </div>
            ))}
        </div>
      )}
      {taskUrl && (
        <p>
          <a href={taskUrl} target="_blank" rel="noopener noreferrer">
            {r.task} <span className="visually-hidden">{r.newTab}</span>
          </a>
        </p>
      )}
      {review.reason === 'appeal' && (
        <div className="admin-note">
          <p>
            <strong>{r.appeal}</strong>
          </p>
          <p>{r.appealHint}</p>
        </div>
      )}
      {work.check && (
        <div className="admin-note">
          <p>
            {work.check.status === 'passed' || work.check.status === 'failed'
              ? r.checkBrowser(
                  work.check.status,
                  numbers.format(work.check.attemptCount),
                )
              : r.checkStopped(numbers.format(work.check.attemptCount))}
          </p>
          {work.check.criteria.length === 0 ? (
            <p className="hint">{r.checkNone}</p>
          ) : (
            <>
              <h3>{r.checkResults}</h3>
              <ul className="admin-check-results">
                {work.check.criteria.map((c) => (
                  <li key={c.id}>
                    <bdi dir="auto">{c.label}</bdi>
                    {': '}
                    <strong>{c.passed ? r.passed : r.failed}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Card>
  );

  // The status line is always rendered with a fixed role, so each new text
  // is announced; an error is its own alert, rendered with its text.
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
          : busy && !confirming && !message
            ? r.saving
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
          {signIn(message.error)}
        </p>
      )}
    </>
  );

  if (finalized)
    return (
      <>
        {header}
        {status}
        <Card
          className="admin-card admin-final-card"
          aria-labelledby={`${id}-result`}
        >
          <div className="admin-card-head">
            <AppIcon name="check" />
            <h2 id={`${id}-result`}>{r.scoresTitle}</h2>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">{r.scoresTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">{r.criterionColumn}</th>
                  <th scope="col">{r.pointsColumn}</th>
                </tr>
              </thead>
              <tbody>
                {rubric.map((c) => (
                  <tr key={c.key}>
                    <td data-label={r.criterionColumn}>
                      <CriterionName t={t} rubricKey={c.key} />
                    </td>
                    <td data-label={r.pointsColumn}>
                      {numbers.format(review.scores?.[c.key] ?? 0)} /{' '}
                      {numbers.format(c.maxPoints)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="admin-facts">
            <div>
              <dt>{r.total}</dt>
              <dd>
                {numbers.format(review.total ?? savedTotal)} /{' '}
                {numbers.format(maxTotal)}
              </dd>
            </div>
            <div>
              <dt>{r.verdict}</dt>
              <dd>
                <strong>
                  {review.verdict ? r.verdicts[review.verdict] : ''}
                </strong>
              </dd>
            </div>
            {review.finalizedAt && (
              <div>
                <dt>{r.finalizedAt}</dt>
                <dd>{time(review.finalizedAt)}</dd>
              </div>
            )}
            <div>
              <dt>{r.feedbackLabel}</dt>
              <dd className="admin-feedback-text">
                <bdi dir="auto">{review.feedback ?? ''}</bdi>
              </dd>
            </div>
          </dl>
          <p>
            <Link className="admin-back" href="/admin/reviews">
              {t.back}
            </Link>
          </p>
        </Card>
      </>
    );

  const feedbackHintId = `${id}-feedback-hint`;
  const feedbackCountId = `${id}-feedback-count`;
  const feedbackErrorId = `${id}-feedback-error`;
  const finalizeHintId = `${id}-finalize-hint`;
  return (
    <>
      {header}
      {status}
      <Card
        className="admin-card admin-score-card"
        aria-labelledby={`${id}-scores`}
      >
        <div className="admin-card-head">
          <AppIcon name="tune" />
          <h2 id={`${id}-scores`}>{r.scoresTitle}</h2>
        </div>
        <form
          ref={formRef}
          className="admin-form admin-score-form"
          onSubmit={save}
          noValidate
        >
          {rubric.map((c) => {
            const field = `${id}-score-${c.key}`;
            const invalid = errors.scores[c.key] === true;
            return (
              <div className="field" key={c.key}>
                <label htmlFor={field}>
                  <CriterionName t={t} rubricKey={c.key} /> {range(c)}
                </label>
                <input
                  id={field}
                  name={c.key}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={String(c.maxPoints)}
                  step="1"
                  required
                  value={scores[c.key] ?? ''}
                  onChange={(event) =>
                    setScores((current) => ({
                      ...current,
                      [c.key]: event.target.value,
                    }))
                  }
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy(invalid && `${field}-error`)}
                />
                {invalid && (
                  <p className="admin-field-error" id={`${field}-error`}>
                    {r.scoreInvalid(numbers.format(c.maxPoints))}
                  </p>
                )}
              </div>
            );
          })}
          <p className="admin-total" aria-live="polite">
            {r.total}: {numbers.format(total)} / {numbers.format(maxTotal)}
          </p>
          <p className="hint">{passLine}</p>
          <div className="field">
            <label htmlFor={`${id}-feedback`}>{r.feedbackLabel}</label>
            <textarea
              id={`${id}-feedback`}
              name="feedback"
              dir="auto"
              rows={6}
              maxLength={feedbackMax}
              required
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
              aria-invalid={errors.feedback || undefined}
              aria-describedby={describedBy(
                feedbackHintId,
                feedbackCountId,
                errors.feedback && feedbackErrorId,
              )}
            />
            <p className="hint" id={feedbackHintId}>
              {r.feedbackHint}
            </p>
            <p className="hint" id={feedbackCountId}>
              {r.charactersLeft}{' '}
              {numbers.format(Math.max(0, feedbackMax - feedback.length))}
            </p>
            {errors.feedback && (
              <p className="admin-field-error" id={feedbackErrorId}>
                {feedback.length > feedbackMax
                  ? r.feedbackTooLong
                  : r.feedbackInvalid}
              </p>
            )}
          </div>
          <div className="admin-dialog-actions admin-score-actions">
            <Button type="submit" disabled={busy}>
              {r.save}
            </Button>
            <Button
              variant="outlined"
              disabled={!canFinalize}
              aria-describedby={unsaved ? finalizeHintId : undefined}
              onClick={() => setConfirming(true)}
            >
              {r.finalize}
            </Button>
          </div>
          {unsaved && (
            <p className="hint" id={finalizeHintId}>
              {r.finalizeHint}
            </p>
          )}
        </form>
        <p>
          <Link className="admin-back" href="/admin/reviews">
            {t.back}
          </Link>
        </p>
      </Card>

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
            <dt>{r.total}</dt>
            <dd>
              {numbers.format(savedTotal)} / {numbers.format(maxTotal)}
            </dd>
          </div>
          <div>
            <dt>{r.expected}</dt>
            <dd>
              {r.verdicts[savedTotal >= work.passThreshold ? 'pass' : 'fail']}
            </dd>
          </div>
        </dl>
        <p id={`${id}-final-warning`}>{r.final}</p>
        {dialogError && (
          <p
            ref={dialogErrorRef}
            className="alert admin-dialog-error"
            role="alert"
            tabIndex={-1}
          >
            {t.errors[dialogError]}
            {signIn(dialogError)}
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
