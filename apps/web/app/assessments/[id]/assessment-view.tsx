import type { ReactNode } from 'react';
import Link from 'next/link';
import { Banner, Card, StatusBadge, type StatusTone } from '@elzero/ui';
import type { RoadmapResponse } from '@elzero/shared';
import type { Locale } from '../../preferences';
import { formatDay } from '../../roadmap/roadmap-copy';
import {
  BackIcon,
  ChecklistIcon,
  ExternalIcon,
  FolderIcon,
} from '../../roadmap/roadmap-icons';
import { stageTitle } from '../../roadmap/stage-model';
import { CardHead } from '../../track-cards';
import {
  assessmentPath,
  assessmentText,
  displayAddress,
} from './assessment-copy';

// The official assessment page (#83c): what the platform knows about
// Elzero's official test for one roadmap stage, from the reviewed quiz fact
// of GET /v1/tracks/front-end. A server module: it renders the state the page
// read, writes nothing and offers no field, form or button.

type Stage = RoadmapResponse['stages'][number];
type Quiz = Stage['quiz'];
type Text = (typeof assessmentText)[Locale];

export type AssessmentState =
  | { kind: 'notFound' }
  | { kind: 'signedOut'; stageKey: string }
  | { kind: 'error'; stageKey: string }
  | { kind: 'stage'; stage: Stage };

const stagePath = (stageKey: string) =>
  `/roadmap/${encodeURIComponent(stageKey)}`;

/** A link that opens outside the platform, in a new tab, with a hint. */
function External({
  href,
  className,
  hint,
  children,
}: {
  href: string;
  className?: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <span className="visually-hidden"> {hint}</span>
    </a>
  );
}

/** The page with the generic title and one block: sign-in or a failure. */
function Plain({ t, children }: { t: Text; children: ReactNode }) {
  return (
    <section className="page-content assessment-page">
      <h1 className="assessment-title">{t.title}</h1>
      {children}
    </section>
  );
}

function Failure({ t, line }: { t: Text; line: string }) {
  return (
    <div className="assessment-failure">
      <Banner tone="warning">{line}</Banner>
      <Link className="dashboard-pill dashboard-pill-outlined" href="/roadmap">
        {t.backToRoadmap}
      </Link>
    </div>
  );
}

function SignedOut({ t, stageKey }: { t: Text; stageKey: string }) {
  const next = encodeURIComponent(assessmentPath(stageKey));
  return (
    <div className="dashboard-signed-out assessment-signed-out">
      <p>{t.signIn}</p>
      <Link
        className="dashboard-pill dashboard-pill-filled"
        href={`/login?next=${next}`}
      >
        {t.signInAction}
      </Link>
    </div>
  );
}

function Header({ t, title }: { t: Text; title: string }) {
  return (
    <header className="assessment-header">
      <p className="assessment-eyebrow">{t.eyebrow}</p>
      <h1 className="assessment-title">
        {t.titlePrefix}
        <bdi>{title}</bdi>
      </h1>
      <p className="assessment-lead">{t.lead}</p>
      <p className="assessment-independent">{t.independent}</p>
    </header>
  );
}

const sourceTone: Record<Quiz['state'], StatusTone> = {
  available: 'info',
  absent: 'warning',
  unknown: 'neutral',
};

function SourceCard({
  t,
  locale,
  quiz,
}: {
  t: Text;
  locale: Locale;
  quiz: Quiz;
}) {
  const s = t.source;
  const state = s[quiz.state];
  return (
    <Card
      className="habits-card assessment-card assessment-source"
      aria-labelledby="assessment-source-title"
    >
      <CardHead
        id="assessment-source-title"
        icon={<ExternalIcon />}
        title={s.title}
      >
        <StatusBadge tone={sourceTone[quiz.state]}>{state.badge}</StatusBadge>
      </CardHead>
      <p className="assessment-muted">{state.line}</p>
      {quiz.state !== 'unknown' && (
        <p className="assessment-evidence">
          {s.evidence}
          <External href={quiz.sourceUrl} hint={t.newTab}>
            <bdi>{quiz.sourceName}</bdi>
          </External>
          {s.checkedOn}
          <time dateTime={quiz.retrievedOn}>
            {formatDay(locale, quiz.retrievedOn)}
          </time>
        </p>
      )}
      {quiz.state === 'available' && (
        <>
          <div className="assessment-reference">
            <p className="assessment-reference-label">{s.testLink}</p>
            <p className="assessment-address">
              <bdi dir="ltr">{displayAddress(quiz.quizUrl)}</bdi>
            </p>
          </div>
          <External
            className="dashboard-pill assessment-open"
            href={quiz.quizUrl}
            hint={t.newTab}
          >
            <ExternalIcon />
            {s.open}
          </External>
        </>
      )}
    </Card>
  );
}

function RecordCard({ t }: { t: Text }) {
  const r = t.record;
  return (
    <Card
      className="habits-card assessment-card assessment-record"
      aria-labelledby="assessment-record-title"
    >
      <CardHead
        id="assessment-record-title"
        icon={<ChecklistIcon />}
        title={r.title}
      >
        <StatusBadge tone="neutral">{r.badge}</StatusBadge>
      </CardHead>
      <p className="assessment-muted">{r.line}</p>
      <Banner tone="info">{r.banner}</Banner>
    </Card>
  );
}

function AlternativeCard({ t, stageKey }: { t: Text; stageKey: string }) {
  const a = t.alternative;
  return (
    <Card
      className="habits-card assessment-card assessment-alternative"
      aria-labelledby="assessment-alternative-title"
    >
      <CardHead
        id="assessment-alternative-title"
        icon={<FolderIcon />}
        title={a.title}
      >
        <StatusBadge tone="neutral">{a.badge}</StatusBadge>
      </CardHead>
      <p className="assessment-muted">{a.line}</p>
      <Link
        className="dashboard-pill dashboard-pill-outlined assessment-stage-link"
        href={stagePath(stageKey)}
      >
        {a.link}
      </Link>
    </Card>
  );
}

export function AssessmentView({
  locale,
  state,
}: {
  locale: Locale;
  state: AssessmentState;
}) {
  const t = assessmentText[locale];
  if (state.kind === 'signedOut')
    return (
      <Plain t={t}>
        <SignedOut t={t} stageKey={state.stageKey} />
      </Plain>
    );
  if (state.kind === 'notFound')
    return (
      <Plain t={t}>
        <Failure t={t} line={t.notFound} />
      </Plain>
    );
  if (state.kind === 'error')
    return (
      <Plain t={t}>
        <Failure t={t} line={t.loadError} />
      </Plain>
    );
  const { stage } = state;
  const { quiz } = stage;
  return (
    <section className="page-content assessment-page">
      <Link className="assessment-back" href={stagePath(stage.key)}>
        <BackIcon />
        {t.back}
      </Link>
      <Header t={t} title={stageTitle(stage, locale) || stage.key} />
      {stage.access.state === 'locked' && (
        <p className="assessment-locked" role="note">
          {t.locked}
        </p>
      )}
      <div className="assessment-grid">
        <SourceCard t={t} locale={locale} quiz={quiz} />
        {quiz.state === 'available' && <RecordCard t={t} />}
        {quiz.state === 'absent' && (
          <AlternativeCard t={t} stageKey={stage.key} />
        )}
      </div>
    </section>
  );
}
