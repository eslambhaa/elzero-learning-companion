import {
  checkCriterionById,
  manualReviewConfig,
  type AssignmentResults,
} from '@elzero/shared';
import type { Locale } from '../../preferences';
import { assignmentText, submittedOnText } from './assignment-copy';

// The learner's check and review results (#41 41b), shown in the "Your
// submission" card. A server module: it shows what GET /v1/assignments/:id
// returns. The browser check is unverified feedback from the learner's own
// browser and never a pass; only the human review decides, and nothing here
// names who reviewed. The feedback is the reviewer's text, shown as text.

type Text = (typeof assignmentText)[Locale]['results'];
type Check = NonNullable<AssignmentResults['check']>;
type Review = NonNullable<AssignmentResults['review']>;

const numbersOf = (locale: Locale) =>
  new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');

function checkLine(
  t: Text['check'],
  status: Check['status'],
  onPlatform: boolean,
) {
  switch (status) {
    case 'passed':
      return t.met;
    case 'failed':
      return t.notMet;
    case 'needs_review':
      return t.stopped;
    default:
      // queued, running and pending (an interrupted run) are not finished.
      return onPlatform ? t.runningOnPlatform : t.running;
  }
}

function CheckPart({
  check,
  locale,
  timeZone,
  onPlatform,
}: {
  check: Check | null;
  locale: Locale;
  timeZone: string | null;
  onPlatform: boolean;
}) {
  const t = assignmentText[locale].results.check;
  return (
    <section
      className="assignment-results-check"
      aria-labelledby="assignment-results-check-title"
    >
      <h4 id="assignment-results-check-title">{t.title}</h4>
      <p>{check ? checkLine(t, check.status, onPlatform) : t.none}</p>
      {check && check.criteria.length > 0 && (
        <ul className="assignment-results-list">
          {check.criteria.map((criterion) => (
            <li key={criterion.id}>
              <bdi>
                {checkCriterionById(criterion.id)?.[locale] ?? criterion.label}
              </bdi>
              {': '}
              <strong>
                {criterion.passed ? t.criterionMet : t.criterionNotMet}
              </strong>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t.unverified}</p>
      {check && (
        <p className="hint">
          {t.checkedOn(submittedOnText(locale, check.checkedAt, timeZone))}
        </p>
      )}
    </section>
  );
}

function reviewLine(t: Text['review'], review: Review, locale: Locale) {
  if (review.state === 'review_needed')
    return t.waiting(numbersOf(locale).format(manualReviewConfig.dueHours));
  if (review.state === 'audit') return t.audit;
  return review.verdict === 'pass' ? t.pass : t.fail;
}

// Rubric v1 criteria in rubric order, then any other key by name (a stored
// jsonb object has no meaningful key order).
const rubricOrder: string[] = manualReviewConfig.rubricV1.map(({ key }) => key);
function scoreRows(scores: Record<string, number>): [string, number][] {
  const rank = (key: string) => {
    const at = rubricOrder.indexOf(key);
    return at < 0 ? rubricOrder.length : at;
  };
  return Object.entries(scores).sort(
    ([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0),
  );
}

function ReviewPart({
  review,
  locale,
  timeZone,
}: {
  review: Review | null;
  locale: Locale;
  timeZone: string | null;
}) {
  const t = assignmentText[locale].results.review;
  const numbers = numbersOf(locale);
  const finalized = review?.state === 'finalized' ? review : null;
  const maxOf = new Map<string, number>(
    manualReviewConfig.rubricV1.map(({ key, maxPoints }) => [key, maxPoints]),
  );
  const labels: Record<string, string> = t.criteria;
  return (
    <section
      className="assignment-results-review"
      aria-labelledby="assignment-results-review-title"
    >
      <h4 id="assignment-results-review-title">{t.title}</h4>
      <p>{review ? reviewLine(t, review, locale) : t.none}</p>
      {review?.reason === 'appeal' && <p className="hint">{t.appeal}</p>}
      {finalized && finalized.total !== undefined && (
        <>
          <p>
            <strong>
              {t.total(numbers.format(finalized.total), numbers.format(100))}
            </strong>
          </p>
          <p className="hint">
            {t.threshold(numbers.format(manualReviewConfig.passThreshold))}
          </p>
          {finalized.scores && Object.keys(finalized.scores).length > 0 && (
            <ul className="assignment-results-list">
              {scoreRows(finalized.scores).map(([key, points]) => {
                const max = maxOf.get(key);
                return (
                  <li key={key}>
                    {labels[key] !== undefined ? (
                      labels[key]
                    ) : (
                      <bdi dir="ltr">{key}</bdi>
                    )}
                    {': '}
                    {max === undefined
                      ? numbers.format(points)
                      : t.points(numbers.format(points), numbers.format(max))}
                  </li>
                );
              })}
            </ul>
          )}
          {finalized.feedback !== undefined && finalized.feedback !== '' && (
            <>
              <p className="assignment-results-label">{t.feedback}</p>
              <p className="assignment-results-feedback">
                <bdi dir="auto">{finalized.feedback}</bdi>
              </p>
            </>
          )}
          {finalized.finalizedAt && (
            <p className="hint">
              {t.finalizedOn(
                submittedOnText(locale, finalized.finalizedAt, timeZone),
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The results part of the status card. `results` null means they could not
 * be read; the check part shows only where the page has a browser check.
 */
export function ResultsSection({
  results,
  locale,
  timeZone,
  hasBrowserCheck,
  onPlatform,
}: {
  results: AssignmentResults | null;
  locale: Locale;
  timeZone: string | null;
  hasBrowserCheck: boolean;
  onPlatform: boolean;
}) {
  const t = assignmentText[locale].results;
  return (
    <section
      className="assignment-results-card"
      aria-labelledby="assignment-results-title"
    >
      <h3 id="assignment-results-title">{t.title}</h3>
      {results === null ? (
        <p className="hint">{t.failed}</p>
      ) : (
        <>
          {hasBrowserCheck && (
            <CheckPart
              check={results.check}
              locale={locale}
              timeZone={timeZone}
              onPlatform={onPlatform}
            />
          )}
          <ReviewPart
            review={results.review}
            locale={locale}
            timeZone={timeZone}
          />
        </>
      )}
    </section>
  );
}
