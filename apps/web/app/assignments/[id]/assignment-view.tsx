import Link from 'next/link';
import { Banner, Card, StatusBadge } from '@elzero/ui';
import type { AssignmentResponse } from '@elzero/shared';
import type { AssignmentResult } from '../../api-client';
import { localizedTitle } from '../../lesson-player';
import type { Locale } from '../../preferences';
import { ChecklistIcon, ExternalIcon } from '../../roadmap/roadmap-icons';
import { CardHead } from '../../track-cards';
import {
  assignmentText,
  rangeText,
  retrievedOnText,
  submittedOnText,
  type SubmitState,
} from './assignment-copy';
import type { CodeDraftResult } from '../../code-draft-sync';
import type { StageAssignment } from '../../roadmap/stage-model';
import { CheckRunner, type CheckActions } from './check-runner';
import { ResultsSection } from './results-view';
import { SubmissionForm } from './submission-form';

// The assignment page (#83a, Figma Assignment frames). A server module: it
// shows what GET /v1/assignments/:id returns, plus the group's other
// assignments from the server catalog (titles and keys only). The assignment
// text stays on its source; a submission is always shown as submitted and
// unverified; no difficulty, XP or number is shown. The learner's own check
// and review results (#41 41b) show in the status card when the API sends
// them: the check as unverified feedback, the review as the reviewer left it.

export type AssignmentActions = CheckActions & {
  submit: (
    assignmentKey: unknown,
    previous: SubmitState,
    form: FormData,
  ) => Promise<SubmitState>;
};

type Text = (typeof assignmentText)[Locale];
type Data = AssignmentResponse;

const loginHref = (assignmentKey: string) =>
  `/login?next=${encodeURIComponent(`/assignments/${encodeURIComponent(assignmentKey)}`)}`;

function SignInCard({ t, assignmentKey }: { t: Text; assignmentKey: string }) {
  return (
    <div className="dashboard-signed-out assignment-signed-out">
      <p>{t.signIn}</p>
      <Link
        className="dashboard-pill dashboard-pill-filled"
        href={loginHref(assignmentKey)}
      >
        {t.signInAction}
      </Link>
    </div>
  );
}

/** Signed out: the page title and a sign-in card, nothing from the API. */
export function AssignmentSignedOut({
  locale,
  assignmentKey,
}: {
  locale: Locale;
  assignmentKey: string;
}) {
  const t = assignmentText[locale];
  return (
    <section className="page-content assignment-page">
      <h1 className="assignment-title">{t.title}</h1>
      <SignInCard t={t} assignmentKey={assignmentKey} />
    </section>
  );
}

function Chip({ data, locale, t }: { data: Data; locale: Locale; t: Text }) {
  const { course, group } = data;
  return (
    <div className="assignment-chips">
      <StatusBadge tone="neutral">
        <bdi>{localizedTitle(course, locale)}</bdi>
        {group && (
          <>
            {' · '}
            {t.lessons}{' '}
            <bdi dir="ltr">
              {rangeText(group.firstLesson, group.lastLesson)}
            </bdi>
          </>
        )}
      </StatusBadge>
    </div>
  );
}

function Source({ data, locale, t }: { data: Data; locale: Locale; t: Text }) {
  const { source } = data.assignment;
  return (
    <div className="assignment-source">
      {source ? (
        <>
          <a
            className="dashboard-pill dashboard-pill-outlined"
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>
              {t.source.read}
              <bdi>{source.sourceName}</bdi>
            </span>
            <span className="visually-hidden"> {t.newTab}</span>
            <ExternalIcon />
          </a>
          <p className="hint">
            {t.source.retrieved(retrievedOnText(locale, source.retrievedOn))}
          </p>
          {source.attributionNote !== null && (
            <p className="hint">
              <bdi>{source.attributionNote}</bdi>
            </p>
          )}
        </>
      ) : (
        <p className="hint">{t.source.missing}</p>
      )}
      <p className="hint">{t.source.only}</p>
    </div>
  );
}

function StatusCard({
  data,
  locale,
  t,
  timeZone,
  hasBrowserCheck,
}: {
  data: Data;
  locale: Locale;
  t: Text;
  timeZone: string | null;
  hasBrowserCheck: boolean;
}) {
  const latest = data.latestSubmission;
  return (
    <Card
      className="habits-card assignment-status-card"
      aria-labelledby="assignment-status-title"
    >
      <CardHead
        id="assignment-status-title"
        icon={<ChecklistIcon />}
        title={t.card.title}
      />
      {latest ? (
        <dl className="assignment-facts">
          <div>
            <dt>{t.card.link}</dt>
            <dd>
              <a
                href={latest.githubUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                <bdi dir="ltr">{latest.githubUrl}</bdi>
                <span className="visually-hidden"> {t.newTab}</span>
              </a>
            </dd>
          </div>
          <div>
            <dt>{t.card.submittedOn}</dt>
            <dd>{submittedOnText(locale, latest.submittedAt, timeZone)}</dd>
          </div>
        </dl>
      ) : (
        <p>{t.card.empty}</p>
      )}
      <p className="hint">{t.card.notVerified}</p>
      {/* An older API sends no results: the line of before #41 41b. */}
      {data.results === undefined ? (
        <p className="hint">{t.card.noResults}</p>
      ) : (
        <ResultsSection
          results={data.results}
          locale={locale}
          timeZone={timeZone}
          hasBrowserCheck={hasBrowserCheck}
        />
      )}
    </Card>
  );
}

/** The human-review note that stands in for the check runner (#41, AC16). */
function ReviewNote({ t }: { t: Text }) {
  return (
    <Card
      className="habits-card assignment-review-note"
      aria-labelledby="assignment-review-title"
    >
      <CardHead
        id="assignment-review-title"
        icon={<ChecklistIcon />}
        title={t.review.title}
      />
      <p>{t.review.text}</p>
    </Card>
  );
}

/** The other assignments of the group, the current one marked (AC15). */
function GroupNav({
  t,
  locale,
  siblings,
  assignmentKey,
}: {
  t: Text;
  locale: Locale;
  siblings: StageAssignment[];
  assignmentKey: string;
}) {
  return (
    <nav
      className="assignment-group-nav"
      aria-labelledby="assignment-group-title"
    >
      <h2 id="assignment-group-title">{t.group.title}</h2>
      <ol>
        {siblings.map((sibling) => (
          <li key={sibling.key}>
            <Link
              href={`/assignments/${encodeURIComponent(sibling.key)}`}
              aria-current={sibling.key === assignmentKey ? 'page' : undefined}
            >
              <bdi>{localizedTitle(sibling, locale)}</bdi>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Failure({
  error,
  t,
  assignmentKey,
}: {
  error: Exclude<AssignmentResult, { ok: true }>['error'];
  t: Text;
  assignmentKey: string;
}) {
  if (error === 'unauthenticated')
    return <SignInCard t={t} assignmentKey={assignmentKey} />;
  const line =
    error === 'notFound'
      ? t.errors.notFound
      : error === 'locked'
        ? t.errors.locked
        : t.errors.unavailable;
  return (
    <div className="assignment-failure">
      <Banner tone="warning">{line}</Banner>
      {(error === 'notFound' || error === 'locked') && (
        <Link
          className="dashboard-pill dashboard-pill-outlined"
          href="/roadmap"
        >
          {t.backToRoadmap}
        </Link>
      )}
    </div>
  );
}

export function AssignmentView({
  locale,
  result,
  timeZone,
  scope,
  assignmentKey,
  draft,
  actions,
  siblings = [],
  hasBrowserCheck = true,
}: {
  locale: Locale;
  result: AssignmentResult;
  timeZone: string | null;
  scope: string | null;
  assignmentKey: string;
  // The learner's draft in their account (#126), loaded with the page.
  draft?: CodeDraftResult;
  actions: AssignmentActions;
  // The assignments of its group, from the server catalog (#41).
  siblings?: StageAssignment[];
  // False shows the human-review note in place of the check runner (#41).
  hasBrowserCheck?: boolean;
}) {
  const t = assignmentText[locale];
  if (!result.ok)
    return (
      <section className="page-content assignment-page">
        <h1 className="assignment-title">{t.title}</h1>
        <Failure error={result.error} t={t} assignmentKey={assignmentKey} />
      </section>
    );
  const { data } = result;
  const latestSubmission = data.latestSubmission;
  return (
    <section className="page-content assignment-page">
      <header className="assignment-header">
        <Chip data={data} locale={locale} t={t} />
        <h1 className="assignment-title">
          <bdi>{localizedTitle(data.assignment, locale)}</bdi>
        </h1>
        <p className="assignment-status">
          {latestSubmission ? (
            <StatusBadge tone="info">{t.status.submitted}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{t.status.none}</StatusBadge>
          )}
        </p>
        <Source data={data} locale={locale} t={t} />
      </header>
      <div className="assignment-grid">
        <StatusCard
          data={data}
          locale={locale}
          t={t}
          timeZone={timeZone}
          hasBrowserCheck={hasBrowserCheck}
        />
        <SubmissionForm
          locale={locale}
          submit={actions.submit.bind(null, assignmentKey)}
          hasSubmission={latestSubmission !== null}
        />
        {/* One editor per account and assignment (#126 round 4): another
            account remounts it with fresh state; a new submission keeps it
            and its unsent edits. */}
        {hasBrowserCheck ? (
          <CheckRunner
            key={`${scope ?? ''}:${assignmentKey}`}
            locale={locale}
            submissionId={latestSubmission?.id ?? null}
            assignmentKey={assignmentKey}
            scope={scope}
            draft={draft}
            actions={{
              start: actions.start,
              report: actions.report,
              loadDraft: actions.loadDraft,
              saveDraft: actions.saveDraft,
            }}
          />
        ) : (
          <ReviewNote t={t} />
        )}
        {siblings.length >= 2 && (
          <GroupNav
            t={t}
            locale={locale}
            siblings={siblings}
            assignmentKey={assignmentKey}
          />
        )}
      </div>
    </section>
  );
}
