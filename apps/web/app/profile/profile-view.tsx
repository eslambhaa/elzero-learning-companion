import type { ReactNode } from 'react';
import Link from 'next/link';
import { AppIcon, Banner, Card, StatusBadge } from '@elzero/ui';
import type {
  AdminMeResponse,
  CertificateMeResponse,
  CommunityStatus,
  ProgressResponse,
  RewardsResponse,
} from '@elzero/shared';
import {
  formatNumber,
  ledgerEventText,
} from '../achievements/achievements-copy';
import { publishedDateText } from '../settings/settings-copy';
import type { AdminRoleResult } from '../api-client';
import type { SignedInIdentity } from '../supabase-server';
import { RetryButton } from '../dashboard/retry-button';
import type { Locale } from '../preferences';
import { wakingText } from '../waking-copy';
import {
  adminWorkspaceHref,
  profileText,
  signInHref,
  verifiedResults,
} from './profile-copy';

// The private profile page (85d of #85, Figma Profile frames). A server
// module: the page settles the five reads and this view only renders them.
// Each card handles its own results, so one failed read never blanks another
// card. Nothing is simulated: no project list,
// no scores, no public profile and no edit form. Every number comes from
// Intl in a <bdi>, every date from the saved zone (UTC when none).

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
type Text = (typeof profileText)[Locale];

const ended = (result: { ok: boolean; error?: string }) =>
  !result.ok && result.error === 'unauthenticated';

/** The session ended between the sign-in check and the read. */
function SessionEnded({ t }: { t: Text }) {
  return (
    <p className="profile-muted">
      {t.sessionEnded}{' '}
      <Link className="profile-text-link" href={signInHref}>
        {t.signInAgain}
      </Link>
      .
    </p>
  );
}

/** The page header: eyebrow, title, lead and the private chip. */
export function ProfileHeader({ locale }: { locale: Locale }) {
  const t = profileText[locale];
  return (
    <header className="profile-header">
      <div className="profile-heading">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {t.eyebrow}
        </div>
        <h1>{t.heading}</h1>
        <p className="profile-lead">{t.lead}</p>
      </div>
      <span className="profile-private-chip">
        <AppIcon name="lock" size={18} />
        {t.privateChip}
      </span>
    </header>
  );
}

/** Signed out: the header and the way back in, with no read. */
export function ProfileSignedOut({ locale }: { locale: Locale }) {
  const t = profileText[locale];
  return (
    <section className="page-content profile-page">
      <ProfileHeader locale={locale} />
      <div className="profile-signed-out">
        <p>{t.signedOut}</p>
        <Link
          className="profile-action profile-action-primary"
          href={signInHref}
        >
          {t.signIn}
        </Link>
      </div>
    </section>
  );
}

function CardHead({
  id,
  icon,
  title,
}: {
  id: string;
  icon: 'roadmap' | 'check' | 'lock' | 'tune';
  title: string;
}) {
  return (
    <div className="profile-card-head">
      <AppIcon name={icon} size={18} />
      <h2 id={id}>{title}</h2>
    </div>
  );
}

function IdentityCard({
  locale,
  identity,
  rewards,
  community,
}: {
  locale: Locale;
  identity: SignedInIdentity | null;
  rewards: Result<RewardsResponse>;
  community: Result<CommunityStatus | null>;
}) {
  const t = profileText[locale];
  const status = community.ok ? community.data : null;
  const alias = status?.joined && status.alias ? status.alias : null;
  const chips: ReactNode[] = [];
  if (rewards.ok) {
    chips.push(
      <li key="level" className="profile-chip profile-chip-level">
        {t.level(formatNumber(locale, rewards.data.level))}
      </li>,
      <li key="xp" className="profile-chip">
        {t.xp(formatNumber(locale, rewards.data.balance))}
      </li>,
    );
  }
  if (alias)
    chips.push(
      <li key="alias" className="profile-chip profile-chip-alias">
        {t.alias(alias)}
      </li>,
    );
  return (
    <Card
      className="profile-card profile-identity"
      aria-labelledby="profile-identity-title"
    >
      <span className="profile-avatar" aria-hidden="true">
        <AppIcon name="user" size={28} />
      </span>
      <div className="profile-identity-text">
        <h2 id="profile-identity-title">{t.identityTitle}</h2>
        {(identity?.name || identity?.email) && (
          <dl className="profile-facts">
            {identity.name && (
              <div>
                <dt>{t.name}</dt>
                <dd>
                  <bdi>{identity.name}</bdi>
                </dd>
              </div>
            )}
            {identity.email && (
              <div>
                <dt>{t.email}</dt>
                <dd>
                  <bdi dir="ltr">{identity.email}</bdi>
                </dd>
              </div>
            )}
          </dl>
        )}
        <p className="profile-muted">{t.privacy}</p>
        {chips.length > 0 && (
          <ul className="profile-chips" aria-label={t.summary}>
            {chips}
          </ul>
        )}
        {ended(rewards) ? (
          <SessionEnded t={t} />
        ) : (
          !rewards.ok && <p className="profile-muted">{t.rewardsFailed}</p>
        )}
      </div>
      <Link className="profile-action" href="/settings">
        {t.settings}
      </Link>
    </Card>
  );
}

function PortfolioCard({
  locale,
  rewards,
  progress,
}: {
  locale: Locale;
  rewards: Result<RewardsResponse>;
  progress: Result<ProgressResponse>;
}) {
  const t = profileText[locale];
  const reviewedLine = !rewards.ok
    ? t.reviewFailed
    : rewards.data.badges.includes('first_project')
      ? t.accepted
      : t.notAccepted;
  return (
    <Card
      className="profile-card profile-portfolio"
      aria-labelledby="profile-portfolio-title"
    >
      <CardHead
        id="profile-portfolio-title"
        icon="roadmap"
        title={t.portfolioTitle}
      />
      <div className="profile-tiles">
        <section
          className="profile-tile"
          aria-labelledby="profile-reviewed-title"
        >
          <div className="profile-tile-head">
            <h3 id="profile-reviewed-title">{t.reviewedTitle}</h3>
            <StatusBadge tone="success">{t.reviewedBadge}</StatusBadge>
          </div>
          <p className="profile-muted">{reviewedLine}</p>
        </section>
        <section
          className="profile-tile"
          aria-labelledby="profile-github-title"
        >
          <div className="profile-tile-head">
            <h3 id="profile-github-title">{t.githubTitle}</h3>
            <StatusBadge tone="neutral">{t.notVerified}</StatusBadge>
          </div>
          {progress.ok ? (
            <p className="profile-figure">
              <bdi>
                {formatNumber(
                  locale,
                  progress.data.evidence.bySource.githubUrl,
                )}
              </bdi>
            </p>
          ) : ended(progress) ? (
            <SessionEnded t={t} />
          ) : (
            <p className="profile-muted">{t.countFailed}</p>
          )}
          <p className="profile-muted">{t.quality}</p>
        </section>
      </div>
      <p className="profile-note">
        <AppIcon name="info" size={16} />
        {t.notAvailable}
      </p>
    </Card>
  );
}

function EvidenceItem({
  title,
  badge,
  at,
  date,
}: {
  title: string;
  badge: string;
  at: string;
  date: string;
}) {
  return (
    <li className="profile-tile">
      <div className="profile-tile-head">
        <span className="profile-tile-title">{title}</span>
        <StatusBadge tone="success">{badge}</StatusBadge>
      </div>
      <time className="profile-date" dateTime={at}>
        {date}
      </time>
    </li>
  );
}

function EvidenceCard({
  locale,
  rewards,
  progress,
  certificate,
  timeZone,
}: {
  locale: Locale;
  rewards: Result<RewardsResponse>;
  progress: Result<ProgressResponse>;
  certificate: Result<CertificateMeResponse>;
  timeZone: string | null;
}) {
  const t = profileText[locale];
  const issued =
    certificate.ok &&
    certificate.data.state === 'issued' &&
    certificate.data.certificate.status === 'active'
      ? certificate.data.certificate
      : null;
  const results = rewards.ok ? verifiedResults(rewards.data.ledger) : [];
  const items: ReactNode[] = [];
  if (issued)
    items.push(
      <EvidenceItem
        key="certificate"
        title={t.certificate}
        badge={t.verified}
        at={issued.issuedAt}
        date={publishedDateText(locale, issued.issuedAt, timeZone)}
      />,
    );
  for (const row of results)
    items.push(
      <EvidenceItem
        key={row.id}
        title={ledgerEventText(locale, row.eventKind, 'award')}
        badge={t.verified}
        at={row.createdAt}
        date={publishedDateText(locale, row.createdAt, timeZone)}
      />,
    );
  return (
    <Card
      className="profile-card profile-evidence"
      aria-labelledby="profile-evidence-title"
    >
      <CardHead
        id="profile-evidence-title"
        icon="check"
        title={t.evidenceTitle}
      />
      <p className="profile-muted">{t.evidenceLead}</p>
      {items.length > 0 && <ol className="profile-evidence-list">{items}</ol>}
      {!rewards.ok ? (
        <p className="profile-muted">{t.evidenceFailed}</p>
      ) : (
        items.length === 0 &&
        certificate.ok && <p className="profile-muted">{t.evidenceEmpty}</p>
      )}
      <hr className="profile-divider" />
      {progress.ok && (
        <p className="profile-muted">
          {t.selfReport(
            formatNumber(locale, progress.data.evidence.bySource.selfReport),
          )}
        </p>
      )}
      <div className="profile-actions">
        <Link className="profile-action" href="/achievements">
          {t.history}
        </Link>
        <Link className="profile-action" href="/progress">
          {t.progressLink}
        </Link>
      </div>
    </Card>
  );
}

function communityLine(t: Text, community: Result<CommunityStatus | null>) {
  if (ended(community)) return <SessionEnded t={t} />;
  if (!community.ok || !community.data) return t.communityFailed;
  const status = community.data;
  return status.joined && status.alias ? t.listed(status.alias) : t.notListed;
}

function certificateLine(t: Text, certificate: Result<CertificateMeResponse>) {
  if (ended(certificate)) return <SessionEnded t={t} />;
  if (!certificate.ok) return t.certificateFailed;
  const data = certificate.data;
  if (data.state !== 'issued') return t.noCertificate;
  const on = data.share?.enabled === true;
  // A revoked certificate keeps its link state: an existing link still opens
  // and shows the revocation. Read-only here; /certificate manages the link.
  if (data.certificate.status === 'revoked')
    return `${t.revoked} ${on ? t.revokedLinkOn : t.revokedLinkOff}`;
  return on ? t.linkOn : t.linkOff;
}

function VisibilityCard({
  locale,
  community,
  certificate,
}: {
  locale: Locale;
  community: Result<CommunityStatus | null>;
  certificate: Result<CertificateMeResponse>;
}) {
  const t = profileText[locale];
  return (
    <Card
      className="profile-card profile-visibility"
      aria-labelledby="profile-visibility-title"
    >
      <CardHead
        id="profile-visibility-title"
        icon="lock"
        title={t.visibilityTitle}
      />
      <dl className="profile-facts">
        <div>
          <dt>{t.thisPage}</dt>
          <dd>{t.onlyYou}</dd>
        </div>
        <div>
          <dt>{t.community}</dt>
          <dd>
            <div>{communityLine(t, community)}</div>
            <Link className="profile-text-link" href="/community">
              {t.manage}
            </Link>
          </dd>
        </div>
        <div>
          <dt>{t.certificateLink}</dt>
          <dd>
            <div>{certificateLine(t, certificate)}</div>
            <Link className="profile-text-link" href="/certificate">
              {t.certificatePage}
            </Link>
          </dd>
        </div>
      </dl>
    </Card>
  );
}

/** The way to the grading queue, only for a reviewer; see AdminCard. */
function ReviewerCard({ locale }: { locale: Locale }) {
  const t = profileText[locale];
  return (
    <Card className="profile-card" aria-labelledby="profile-reviewer-title">
      <CardHead
        id="profile-reviewer-title"
        icon="check"
        title={t.reviewerTitle}
      />
      <p className="profile-muted">{t.reviewerLead}</p>
      <Link className="profile-action" href="/admin/reviews">
        {t.reviewerOpen}
      </Link>
    </Card>
  );
}

/**
 * The way to the admin workspace (#181), only for an admin account. The page
 * passes the server's GET /v1/admin/me answer; the link hides nothing the API
 * would allow, and each admin page refuses on its own.
 */
function AdminCard({ locale, href }: { locale: Locale; href: string }) {
  const t = profileText[locale];
  return (
    <Card className="profile-card" aria-labelledby="profile-admin-title">
      <CardHead id="profile-admin-title" icon="tune" title={t.adminTitle} />
      <p className="profile-muted">{t.adminLead}</p>
      <Link className="profile-action" href={href}>
        {t.adminOpen}
      </Link>
    </Card>
  );
}

/** The signed-in page: the header, then the main and side columns. */
export function ProfileView({
  locale,
  identity = null,
  rewards,
  progress,
  community,
  certificate,
  timeZone,
  admin,
  retry = false,
}: {
  locale: Locale;
  identity?: SignedInIdentity | null;
  rewards: Result<RewardsResponse>;
  progress: Result<ProgressResponse>;
  community: Result<CommunityStatus | null>;
  certificate: Result<CertificateMeResponse>;
  timeZone: string | null;
  admin?: AdminRoleResult<AdminMeResponse>;
  /** Some cards failed while the server answered others (#183). */
  retry?: boolean;
}) {
  const adminHref = adminWorkspaceHref(admin);
  return (
    <section className="page-content profile-page">
      <ProfileHeader locale={locale} />
      {retry ? (
        <div className="dashboard-retry">
          <Banner tone="warning" action={<RetryButton locale={locale} />}>
            {wakingText[locale].partialNotice}
          </Banner>
        </div>
      ) : null}
      <div className="profile-columns">
        <div className="profile-main">
          <IdentityCard
            locale={locale}
            identity={identity}
            rewards={rewards}
            community={community}
          />
          <PortfolioCard
            locale={locale}
            rewards={rewards}
            progress={progress}
          />
        </div>
        <div className="profile-side">
          {adminHref && <AdminCard locale={locale} href={adminHref} />}
          {admin?.ok && admin.data.roles.reviewer && (
            <ReviewerCard locale={locale} />
          )}
          <EvidenceCard
            locale={locale}
            rewards={rewards}
            progress={progress}
            certificate={certificate}
            timeZone={timeZone}
          />
          <VisibilityCard
            locale={locale}
            community={community}
            certificate={certificate}
          />
        </div>
      </div>
    </section>
  );
}
