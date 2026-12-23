import Link from 'next/link';
import { AppIcon, Card, StatusBadge, type StatusTone } from '@elzero/ui';
import {
  contentAdminTargetSchema,
  type ContentAdminDetail,
} from '@elzero/shared';
import {
  getAdminMe,
  getContentAdmin,
  getContentDraft,
  type AdminReadError,
} from '../api-client';
import type { Locale } from '../preferences';
import { getPreferences } from '../server-preferences';
import { AdminActionForm } from './action-form';
import { adminWaking } from './admin-waking';
import { AdminNav } from './admin-nav';
import { changeDraft, removeContent } from './actions';
import { ImportForm } from './import-form';
import { adminCopy } from './copy';

type Copy = (typeof adminCopy)[Locale];

const statusTones: Record<ContentAdminDetail['draft']['status'], StatusTone> = {
  draft: 'warning',
  published: 'success',
  archived: 'neutral',
};

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminCopy[locale].title };
}

// A read that did not reach the API, while another read did (so no waking
// panel), says what a failed read says (183d).
function ErrorMessage({ error: read, t }: { error: AdminReadError; t: Copy }) {
  const error = read === 'unavailable' ? 'failed' : read;
  return (
    <p className="alert" role="alert">
      {t.errors[error]}{' '}
      {error === 'unauthenticated' && (
        <Link href="/login?next=/admin">{t.signIn}</Link>
      )}
      {error === 'failed' && <a href="">{t.reload}</a>}
      {error === 'missing' && <Link href="/admin">{t.back}</Link>}
    </p>
  );
}

function FactValue({ value, t }: { value: unknown; t: Copy }) {
  if (value === null || value === undefined) return t.unknown;
  if (Array.isArray(value)) {
    return value.length === 0 ? (
      t.none
    ) : (
      <ul className="admin-sources" role="list">
        {value.map((source, index) => (
          <li key={index}>
            <Facts data={source as Record<string, unknown>} t={t} />
          </li>
        ))}
      </ul>
    );
  }
  const text = String(value);
  return (
    <bdi>
      {Object.hasOwn(t.values, text)
        ? t.values[text as keyof Copy['values']]
        : text}
    </bdi>
  );
}

function Facts({ data, t }: { data: Record<string, unknown> | null; t: Copy }) {
  if (!data) return <p>{t.none}</p>;
  return (
    <dl className="admin-facts">
      {Object.keys(t.attributes)
        .filter((key) => Object.hasOwn(data, key))
        .map((key) => (
          <div key={key}>
            <dt>{t.attributes[key as keyof Copy['attributes']]}</dt>
            <dd>
              <FactValue value={data[key]} t={t} />
            </dd>
          </div>
        ))}
    </dl>
  );
}

function Audit({
  detail,
  locale,
  t,
}: {
  detail: ContentAdminDetail;
  locale: Locale;
  t: Copy;
}) {
  const formatter = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en', {
    dateStyle: 'long',
    timeStyle: 'medium',
    timeZone: 'UTC',
  });
  return (
    <Card
      className="admin-card admin-audit-card"
      aria-labelledby="admin-audit-title"
    >
      <div className="admin-card-head">
        <AppIcon name="info" />
        <h2 id="admin-audit-title">{t.audit}</h2>
      </div>
      <ol className="admin-audit" role="list">
        {detail.events.map((event) => (
          <li key={`${event.action}/${event.baselineRevision}`}>
            <strong>{t.events[event.action]}</strong>
            <time dateTime={event.at}>
              <bdi>{formatter.format(new Date(event.at))}</bdi> <bdi>UTC</bdi>
            </time>
            <bdi dir="ltr">{event.actor}</bdi>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Comparison({
  detail,
  locale,
  t,
}: {
  detail: ContentAdminDetail;
  locale: Locale;
  t: Copy;
}) {
  const { draft, baseline, baselineRevision, roles, reviewed } = detail;
  const stale =
    !reviewed && detail.events.some((event) => event.action === 'review');
  const withdrawn =
    draft.status === 'archived' &&
    detail.events.some((event) => event.action === 'withdraw');
  return (
    <div className="admin-comparison">
      <Card
        className="admin-card admin-diff"
        aria-labelledby="admin-diff-title"
      >
        <div className="admin-card-head">
          <AppIcon name="tune" />
          <h2 id="admin-diff-title">{t.diffTitle}</h2>
          <StatusBadge tone={statusTones[draft.status]}>
            {t.status[draft.status]}
          </StatusBadge>
        </div>
        <p role="status">
          <strong>
            <bdi>{draft.label}</bdi>
          </strong>
        </p>
        {baseline ? (
          <p>
            {t.baseline} <bdi>{baseline.label}</bdi>
          </p>
        ) : (
          <p>{t.noBaseline}</p>
        )}
        {withdrawn && <p>{t.withdrawnNote}</p>}
        {baseline?.legacy && <p className="alert">{t.legacy}</p>}
        {detail.incompleteCourses.length > 0 && (
          <p className="alert">
            {t.incomplete} <bdi>{detail.incompleteCourses.join(', ')}</bdi>
          </p>
        )}
        {detail.baselineIncompleteCourses.length > 0 && (
          <p className="alert">
            {t.baselineIncomplete}{' '}
            <bdi>{detail.baselineIncompleteCourses.join(', ')}</bdi>
          </p>
        )}
        <details className="admin-change">
          <summary>{t.contentSource}</summary>
          <Facts data={detail.source.roadmap} t={t} />
          <Facts data={detail.source.rights} t={t} />
          <h3>{t.sourceSnapshot}</h3>
          <Facts data={detail.source.snapshot} t={t} />
        </details>
        <p>{t.candidateNote}</p>
        {detail.changes.length === 0 && <p>{t.noChanges}</p>}
        {detail.changes.map((change) => (
          <details
            key={`${change.entity}/${change.key}`}
            className="admin-change"
            data-change={change.change}
          >
            <summary>
              <strong>{t.changed[change.change]}</strong> ·{' '}
              {t.entity[change.entity]} · <bdi>{change.key}</bdi>
            </summary>
            <div className="admin-fields">
              <div>
                <h3>{t.before}</h3>
                <Facts data={change.before} t={t} />
              </div>
              <div>
                <h3>{t.after}</h3>
                <Facts data={change.after} t={t} />
              </div>
            </div>
          </details>
        ))}
        {draft.status === 'draft' && (
          <div className="admin-decisions">
            <p role="status">
              {reviewed ? t.reviewed : stale ? t.staleReview : t.awaitingReview}
            </p>
            {!reviewed && roles.editor && (
              <AdminActionForm
                key={`review/${draft.id}/${baselineRevision}`}
                action={changeDraft.bind(
                  null,
                  'review',
                  draft.id,
                  baseline?.id ?? null,
                  baselineRevision,
                )}
                locale={locale}
                label={t.review}
              />
            )}
            {reviewed && roles.publisher && (
              <AdminActionForm
                key={`publish/${draft.id}/${baselineRevision}`}
                action={changeDraft.bind(
                  null,
                  'publish',
                  draft.id,
                  baseline?.id ?? null,
                  baselineRevision,
                )}
                locale={locale}
                label={t.publish}
              >
                <label className="admin-confirm">
                  <input
                    type="checkbox"
                    name="confirmed"
                    value="yes"
                    required
                  />{' '}
                  {t.confirmPublish}
                </label>
              </AdminActionForm>
            )}
            {roles.editor && (
              <AdminActionForm
                key={`discard/${draft.id}`}
                action={removeContent.bind(null, 'discard', draft.id)}
                locale={locale}
                label={t.discard}
              >
                <label className="admin-confirm">
                  <input
                    type="checkbox"
                    name="confirmed"
                    value="yes"
                    required
                  />{' '}
                  {t.confirmDiscard}
                </label>
              </AdminActionForm>
            )}
          </div>
        )}
        {draft.status === 'published' && roles.publisher && (
          <div className="admin-decisions">
            <AdminActionForm
              key={`withdraw/${draft.id}`}
              action={removeContent.bind(null, 'withdraw', draft.id)}
              locale={locale}
              label={t.withdraw}
            >
              <p>{t.withdrawNote}</p>
              <label className="admin-confirm">
                <input type="checkbox" name="confirmed" value="yes" required />{' '}
                {t.confirmWithdraw}
              </label>
            </AdminActionForm>
          </div>
        )}
      </Card>
      <Audit detail={detail} locale={locale} t={t} />
    </div>
  );
}

export default async function Admin({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const [{ locale }, { draft }, result, me] = await Promise.all([
    getPreferences(),
    searchParams,
    getContentAdmin(),
    getAdminMe(),
  ]);
  const t = adminCopy[locale];
  const waking = await adminWaking(locale, t.title, [result, me]);
  if (waking) return waking;
  const selected = contentAdminTargetSchema.safeParse({ id: draft });
  const detail =
    result.ok && selected.success
      ? await getContentDraft(selected.data.id)
      : null;
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {t.eyebrow}
        </div>
        <h1>{t.title}</h1>
        {result.ok && !me.ok && (
          <p className="admin-header-roles">
            {Object.entries(result.data.roles)
              .filter(([, granted]) => granted)
              .map(([role]) => t.roles[role as keyof Copy['roles']])
              .join(' · ')}
          </p>
        )}
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="content" />
      )}
      {!result.ok ? (
        <ErrorMessage error={result.error} t={t} />
      ) : (
        <>
          {detail ? (
            <>
              <Link href="/admin" className="admin-back">
                {t.back}
              </Link>
              {detail.ok ? (
                <Comparison detail={detail.data} locale={locale} t={t} />
              ) : (
                <ErrorMessage error={detail.error} t={t} />
              )}
            </>
          ) : (
            <>
              {draft !== undefined && <ErrorMessage error="missing" t={t} />}
              <div className="admin-catalog">
                {result.data.roles.editor && <ImportForm locale={locale} />}
                <Card
                  className="admin-card admin-versions-card"
                  aria-labelledby="admin-versions-title"
                >
                  <div className="admin-card-head">
                    <AppIcon name="menu" />
                    <h2 id="admin-versions-title">{t.versions}</h2>
                  </div>
                  {result.data.versions.length === 0 ? (
                    <p>{t.empty}</p>
                  ) : (
                    <>
                      <p>{t.pick}</p>
                      <ul className="admin-versions" role="list">
                        {result.data.versions.map((version) => (
                          <li key={version.id}>
                            <Link href={`/admin?draft=${version.id}`}>
                              <bdi>{version.label}</bdi>
                            </Link>
                            <span className="admin-version-meta">
                              <bdi dir="ltr">{version.trackKey}</bdi>
                              <StatusBadge tone={statusTones[version.status]}>
                                {t.status[version.status]}
                              </StatusBadge>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
