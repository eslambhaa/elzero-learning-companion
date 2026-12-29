import { Banner, Card, StatusBadge } from '@elzero/ui';
import type { Locale } from '../preferences';
import { PlacementPicture } from './placement-picture';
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

/** A placement text: what stands between backticks is code, always left to
 *  right, so a tag reads correctly inside an Arabic sentence. Code of more
 *  than one line is a block of its own, and so is a picture,
 *  "![words](pic:shapes)". Everything stays text, never markup. */
export function PromptText({ text }: { text: string }) {
  return (
    <>
      {text
        .split(
          /\n?(`[^`]*\n[^`]*`)\n?|(`[^`\n]+`)|\n?!\[([^\]\n]*)\]\(pic:([^)\n]*)\)\n?/,
        )
        .map((part, i, parts) => {
          // Per match: text, a code block, code, a picture's words, its shapes.
          const kind = i % 5;
          if (kind === 3 && part !== undefined)
            return (
              <PlacementPicture
                key={i}
                words={part}
                spec={parts[i + 1] ?? ''}
              />
            );
          if (!part || kind === 4) return null;
          if (kind === 0) return part;
          return (
            <code
              key={i}
              dir="ltr"
              className={
                kind === 1
                  ? 'placement-code placement-code-block'
                  : 'placement-code'
              }
            >
              {part.slice(1, -1)}
            </code>
          );
        })}
    </>
  );
}
