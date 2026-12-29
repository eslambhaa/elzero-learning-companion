import type { ReactNode } from 'react';
import Link from 'next/link';
import { Banner, Card, StatusBadge } from '@elzero/ui';
import {
  placementAttemptIdSchema,
  type PlacementAttemptResponse,
  type PlacementPracticalResponse,
  type PlacementQuestionsResponse,
} from '@elzero/shared';
import type { PlacementReadResult } from '../../api-client';
import type { Locale } from '../../preferences';
import {
  PracticalBeforeTheory,
  PracticalFeedback,
  PracticalLoadFailed,
  PracticalWaiting,
} from '../../_placement-practical/practical-blocks';
import {
  practicalText,
  type PracticalSubmitState,
} from '../../_placement-practical/practical-copy';
import { PracticalForm } from '../../_placement-practical/practical-form';
import { ChecklistIcon } from '../../roadmap/roadmap-icons';
import { CardHead } from '../../track-cards';
import { AnswersForm } from './answers-form';
import {
  momentText,
  percentText,
  placementText,
  type PlacementText,
  type StartState,
  type SubmitState,
} from './placement-copy';
import { StartForm } from './start-form';

// The placement page (#83b, Figma Placement frames, step 1 only). A server
// module: it shows only what the placement routes return. A null verdict is
// never shown as a pass or a fail; no timer, XP, weights or sample numbers
// are shown. The practical part (issue 117, part 117b) is reviewed by people: when the
// attempt's revision has practical tasks, the learner sends one plain-text
// answer per task after the theory part, then waits for the review; without
// practical tasks (or without a practical read) the page is the 83b page,
// with its "not available" card and no control.

export type PlacementState =
  | { kind: 'notFound' }
  | { kind: 'intro' }
  | { kind: 'attemptNotFound' }
  | {
      kind: 'attempt';
      attemptId: string;
      attempt: PlacementReadResult<PlacementAttemptResponse>;
      /** The open test's questions; a submitted attempt needs none. */
      questions?: PlacementReadResult<PlacementQuestionsResponse>;
      /** GET …/practical; missing or null reads as no practical tasks. */
      practical?: PlacementReadResult<PlacementPracticalResponse> | null;
    };

export type PlacementActions = {
  start: (
    stageKey: unknown,
    previous: StartState,
    form: FormData,
  ) => Promise<StartState>;
  submit: (
    stageKey: unknown,
    attemptId: unknown,
    previous: SubmitState,
    form: FormData,
  ) => Promise<SubmitState>;
  submitPractical?: (
    attemptId: unknown,
    answers: unknown,
  ) => Promise<PracticalSubmitState>;
};

type Text = PlacementText;
type Attempt = PlacementAttemptResponse;
type Practical = PlacementPracticalResponse;

/** The 83b copy with the lines that said "not available yet" replaced, for
 *  an attempt whose practical part is reviewed by people. */
function withPractical(t: Text, locale: Locale, sent: boolean): Text {
  const p = practicalText[locale];
  const when = sent ? 'sent' : 'open';
  return {
    ...t,
    thresholds: t.thresholds.map((entry, i) =>
      i === 2 ? { ...entry, note: p.thresholdNote } : entry,
    ),
    result: {
      ...t.result,
      practicalMissing: p.practicalMissing[when],
      waitingLines: p.waitingLines[when],
    },
  };
}

/** The practical part, when the read worked and the revision has tasks. */
const practicalOf = (
  state: Extract<PlacementState, { kind: 'attempt' }>,
): Practical | null =>
  state.practical?.ok && state.practical.data.questions.length > 0
    ? state.practical.data
    : null;
const practicalFailed = (state: Extract<PlacementState, { kind: 'attempt' }>) =>
  state.practical !== undefined &&
  state.practical !== null &&
  !state.practical.ok &&
  (state.practical.error === 'unavailable' ||
    state.practical.error === 'failed');

const stagePath = (stageKey: string) =>
  `/placement/${encodeURIComponent(stageKey)}`;
const loginHref = (stageKey: string, attemptId: string | null) => {
  const valid =
    attemptId !== null && placementAttemptIdSchema.safeParse(attemptId).success;
  const next = valid
    ? `${stagePath(stageKey)}?attempt=${attemptId}`
    : stagePath(stageKey);
  return `/login?next=${encodeURIComponent(next)}`;
};

function SignInCard({
  t,
  stageKey,
  attemptId,
}: {
  t: Text;
  stageKey: string;
  attemptId: string | null;
}) {
  return (
    <div className="dashboard-signed-out placement-signed-out">
      <p>{t.signIn}</p>
      <Link
        className="dashboard-pill dashboard-pill-filled"
        href={loginHref(stageKey, attemptId)}
      >
        {t.signInAction}
      </Link>
    </div>
  );
}

/** The page with the generic title and one block: an error or sign-in. */
function Plain({ t, children }: { t: Text; children: ReactNode }) {
  return (
    <section className="page-content placement-page">
      <h1 className="placement-title">{t.title}</h1>
      {children}
    </section>
  );
}

function Failure({
  line,
  link,
}: {
  line: string;
  link?: { href: string; label: string };
}) {
  return (
    <div className="placement-failure">
      <Banner tone="warning">{line}</Banner>
      {link && (
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href={link.href}
        >
          {link.label}
        </Link>
      )}
    </div>
  );
}

/** Signed out: the page title and a sign-in card, nothing from the API. */
export function PlacementSignedOut({
  locale,
  stageKey,
  attemptId,
}: {
  locale: Locale;
  stageKey: string;
  attemptId: string | null;
}) {
  const t = placementText[locale];
  return (
    <Plain t={t}>
      <SignInCard t={t} stageKey={stageKey} attemptId={attemptId} />
    </Plain>
  );
}

function Header({
  t,
  stageTitle,
  step,
}: {
  t: Text;
  stageTitle: string | null;
  step: 0 | 1 | 2;
}) {
  return (
    <header className="placement-header">
      <div className="placement-heading">
        <p className="placement-eyebrow">{t.eyebrow}</p>
        <h1 className="placement-title" id="placement-heading" tabIndex={-1}>
          {stageTitle ? (
            <>
              {t.titlePrefix}
              <bdi>{stageTitle}</bdi>
            </>
          ) : (
            t.title
          )}
        </h1>
        <p className="placement-lead">{t.lead}</p>
      </div>
      {/* Where the learner is; not a control. */}
      <ol className="placement-steps" aria-label={t.stepsLabel}>
        {t.steps.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined}>
            <bdi>{`${i + 1}.`}</bdi> {label}
          </li>
        ))}
      </ol>
    </header>
  );
}

function Moment({
  before,
  after = '',
  locale,
  iso,
  timeZone,
}: {
  before: string;
  after?: string;
  locale: Locale;
  iso: string;
  timeZone: string | null;
}) {
  return (
    <>
      {before}
      <bdi>{momentText(locale, iso, timeZone)}</bdi>
      {after}
    </>
  );
}

function Thresholds({
  t,
  locale,
  attempt,
}: {
  t: Text;
  locale: Locale;
  attempt: Attempt;
}) {
  const { overall, theory, practical } = attempt.thresholds;
  return (
    <div className="placement-thresholds">
      {[overall, theory, practical].map((value, i) => (
        <Card key={t.thresholds[i]!.label} className="placement-threshold">
          <p className="placement-threshold-label">{t.thresholds[i]!.label}</p>
          <p className="placement-threshold-value">
            <bdi>{percentText(locale, value)}</bdi>
          </p>
          <p className="placement-threshold-note">{t.thresholds[i]!.note}</p>
        </Card>
      ))}
    </div>
  );
}

function PracticalCard({ t }: { t: Text }) {
  return (
    <Card
      className="habits-card placement-practical"
      aria-labelledby="placement-practical-title"
    >
      <div className="placement-card-head">
        <h2 id="placement-practical-title">{t.practical.title}</h2>
        <StatusBadge tone="neutral">{t.practical.badge}</StatusBadge>
      </div>
      <p>{t.practical.line}</p>
    </Card>
  );
}

function Intro({
  t,
  locale,
  timeZone,
  start,
}: {
  t: Text;
  locale: Locale;
  timeZone: string | null;
  start: (previous: StartState, form: FormData) => Promise<StartState>;
}) {
  return (
    <Card
      className="habits-card placement-policy"
      aria-labelledby="placement-policy-title"
    >
      <CardHead
        id="placement-policy-title"
        icon={<ChecklistIcon />}
        title={t.policy.title}
      />
      <ul className="placement-policy-list">
        {t.policy.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <StartForm locale={locale} start={start} timeZone={timeZone} />
    </Card>
  );
}

function Score({
  locale,
  value,
  missing,
}: {
  locale: Locale;
  value: number | null;
  missing: string;
}) {
  return value === null ? (
    <>{missing}</>
  ) : (
    <bdi>{percentText(locale, value)}</bdi>
  );
}

function Result({
  t,
  locale,
  attempt,
  stageKey,
  timeZone,
}: {
  t: Text;
  locale: Locale;
  attempt: Attempt;
  stageKey: string;
  timeZone: string | null;
}) {
  const r = t.result;
  const { verdict } = attempt;
  return (
    <Card
      className="habits-card placement-result"
      aria-labelledby="placement-result-title"
    >
      <h2 id="placement-result-title">{r.title}</h2>
      <dl className="placement-scores">
        <div>
          <dt>{r.theory}</dt>
          <dd>
            <Score
              locale={locale}
              value={attempt.theoryScore}
              missing={r.theoryMissing}
            />
          </dd>
        </div>
        <div>
          <dt>{r.practical}</dt>
          <dd>
            <Score
              locale={locale}
              value={attempt.practicalScore}
              missing={r.practicalMissing}
            />
          </dd>
        </div>
        <div>
          <dt>{r.overall}</dt>
          <dd>
            <Score
              locale={locale}
              value={attempt.overallScore}
              missing={r.overallMissing}
            />
          </dd>
        </div>
      </dl>
      {verdict === null &&
        r.waitingLines.map((line) => <p key={line}>{line}</p>)}
      {verdict === 'pass' && <p>{r.passedLine}</p>}
      {verdict === 'fail' && attempt.retryEligibleAt !== null && (
        <p>
          <Moment
            before={r.retry.before}
            after={r.retry.after}
            locale={locale}
            iso={attempt.retryEligibleAt}
            timeZone={timeZone}
          />
        </p>
      )}
      {verdict === 'fail' && (
        <Link
          className="dashboard-pill dashboard-pill-outlined placement-back"
          href={stagePath(stageKey)}
        >
          {t.backToTest}
        </Link>
      )}
    </Card>
  );
}

function VerdictBadge({ t, attempt }: { t: Text; attempt: Attempt }) {
  // Only a verdict the server returned is a pass or a fail.
  if (attempt.verdict === 'pass')
    return <StatusBadge tone="success">{t.result.passed}</StatusBadge>;
  if (attempt.verdict === 'fail')
    return <StatusBadge tone="warning">{t.result.notPassed}</StatusBadge>;
  return <StatusBadge tone="info">{t.result.waiting}</StatusBadge>;
}

export function PlacementView({
  locale,
  stageKey,
  stageTitle,
  timeZone,
  state,
  actions,
}: {
  locale: Locale;
  stageKey: string;
  stageTitle: string | null;
  timeZone: string | null;
  state: PlacementState;
  actions: PlacementActions;
}) {
  const t = placementText[locale];
  const backToTest = { href: stagePath(stageKey), label: t.backToTest };
  if (state.kind === 'notFound')
    return (
      <Plain t={t}>
        <Failure
          line={t.notFound}
          link={{ href: '/roadmap', label: t.backToRoadmap }}
        />
      </Plain>
    );
  if (state.kind === 'intro')
    return (
      <section className="page-content placement-page">
        <Header t={t} stageTitle={stageTitle} step={0} />
        <Intro
          t={t}
          locale={locale}
          timeZone={timeZone}
          start={actions.start.bind(null, stageKey)}
        />
      </section>
    );
  const missing = (
    <Plain t={t}>
      <Failure line={t.attemptNotFound} link={backToTest} />
    </Plain>
  );
  if (state.kind === 'attemptNotFound') return missing;
  const { attempt, questions, attemptId } = state;
  if (!attempt.ok) {
    if (attempt.error === 'notFound') return missing;
    if (attempt.error === 'unauthenticated')
      return (
        <Plain t={t}>
          <SignInCard t={t} stageKey={stageKey} attemptId={attemptId} />
        </Plain>
      );
    return (
      <Plain t={t}>
        <Failure line={t.attemptUnavailable} />
      </Plain>
    );
  }
  // The page has checked that the attempt belongs to this stage.
  const data = attempt.data;
  const practical = practicalOf(state);
  if (data.submittedAt === null) {
    if (questions?.ok === false && questions.error === 'unauthenticated')
      return (
        <Plain t={t}>
          <SignInCard t={t} stageKey={stageKey} attemptId={attemptId} />
        </Plain>
      );
    return (
      <section className="page-content placement-page">
        <Header t={t} stageTitle={stageTitle} step={1} />
        <p className="placement-meta">
          <Moment
            before={t.startedOn}
            locale={locale}
            iso={data.startedAt}
            timeZone={timeZone}
          />
        </p>
        <Thresholds t={t} locale={locale} attempt={data} />
        {questions?.ok ? (
          <AnswersForm
            locale={locale}
            questions={questions.data.questions}
            submit={actions.submit.bind(null, stageKey, attemptId)}
          />
        ) : (
          <Failure line={t.attemptUnavailable} />
        )}
        {practical ? (
          <PracticalBeforeTheory locale={locale} />
        ) : (
          <PracticalCard t={t} />
        )}
      </section>
    );
  }
  const sent = practical?.submitted === true;
  const shown = practical ? withPractical(t, locale, sent) : t;
  const submitPractical = actions.submitPractical;
  return (
    <section className="page-content placement-page">
      <Header t={t} stageTitle={stageTitle} step={2} />
      <p className="placement-status">
        <VerdictBadge t={t} attempt={data} />
      </p>
      <p className="placement-meta">
        <Moment
          before={t.submittedOn}
          locale={locale}
          iso={data.submittedAt}
          timeZone={timeZone}
        />
      </p>
      <Thresholds t={shown} locale={locale} attempt={data} />
      <Result
        t={shown}
        locale={locale}
        attempt={data}
        stageKey={stageKey}
        timeZone={timeZone}
      />
      {practical &&
        !sent &&
        data.verdict === null &&
        (submitPractical ? (
          <PracticalForm
            locale={locale}
            attemptId={attemptId}
            questions={practical.questions}
            submit={submitPractical.bind(null, attemptId)}
          />
        ) : (
          <PracticalLoadFailed locale={locale} />
        ))}
      {practical && sent && practical.review?.state !== 'finalized' && (
        <PracticalWaiting locale={locale} />
      )}
      {practical?.review?.state === 'finalized' && (
        <PracticalFeedback
          locale={locale}
          feedback={practical.review.feedback}
        />
      )}
      {!practical && data.verdict === null && practicalFailed(state) && (
        <PracticalLoadFailed locale={locale} />
      )}
    </section>
  );
}
