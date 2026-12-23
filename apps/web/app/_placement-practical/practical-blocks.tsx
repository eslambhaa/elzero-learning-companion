import { Banner, Card, StatusBadge } from '@elzero/ui';
import type { Locale } from '../preferences';
import { practicalText } from './practical-copy';

// The practical part's read-only blocks (issue 117, part 117b), shared by the server
// placement view and the client form (which shows the waiting card as soon
// as the answers are sent). Every text from the API (feedback) is rendered
// as React text, never as HTML.

/** Before the theory submit: what happens next, no control. */
export function PracticalBeforeTheory({ locale }: { locale: Locale }) {
  const t = practicalText[locale];
  return (
    <Card
      className="habits-card placement-practical"
      aria-labelledby="placement-practical-title"
    >
      <div className="placement-card-head">
        <h2 id="placement-practical-title">{t.title}</h2>
        <StatusBadge tone="neutral">{t.beforeTheory.badge}</StatusBadge>
      </div>
      <p>{t.beforeTheory.line}</p>
    </Card>
  );
}

/** The answers were sent and wait for a reviewer. */
export function PracticalWaiting({ locale }: { locale: Locale }) {
  const t = practicalText[locale];
  return (
    <Card
      className="habits-card placement-practical-waiting"
      aria-labelledby="placement-practical-waiting-title"
    >
      <div className="placement-card-head">
        <h2 id="placement-practical-waiting-title">{t.title}</h2>
        <StatusBadge tone="info">{t.sentBadge}</StatusBadge>
      </div>
      <p>{t.sentLine}</p>
      <p className="placement-muted">{t.sentDetail}</p>
    </Card>
  );
}

/** The reviewer's feedback after the review is final, kept as typed. */
export function PracticalFeedback({
  locale,
  feedback,
}: {
  locale: Locale;
  feedback: string | null;
}) {
  const t = practicalText[locale];
  return (
    <Card
      className="habits-card placement-practical-feedback"
      aria-labelledby="placement-practical-feedback-title"
    >
      <h2 id="placement-practical-feedback-title">{t.feedbackTitle}</h2>
      {feedback === null || feedback.trim() === '' ? (
        <p className="placement-muted">{t.noFeedback}</p>
      ) : (
        <p className="placement-practical-feedback-text" dir="auto">
          {feedback}
        </p>
      )}
    </Card>
  );
}

/** The practical read failed (an outage or a server that is starting). */
export function PracticalLoadFailed({ locale }: { locale: Locale }) {
  const t = practicalText[locale];
  return (
    <div className="placement-failure placement-practical-failed">
      <Banner tone="warning">{t.loadFailed}</Banner>
      <a className="dashboard-pill dashboard-pill-outlined" href="">
        {t.reload}
      </a>
    </div>
  );
}
