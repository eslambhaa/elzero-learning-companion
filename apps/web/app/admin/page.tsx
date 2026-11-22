import Link from 'next/link';
import {
  contentAdminTargetSchema,
  type ContentAdminDetail,
} from '@elzero/shared';
import {
  getContentAdmin,
  getContentDraft,
  type AdminError,
} from '../api-client';
import type { Locale } from '../preferences';
import { getPreferences } from '../server-preferences';
import { AdminActionForm } from './action-form';
import { changeDraft, importSnapshot } from './actions';
import { adminCopy } from './copy';

type Copy = (typeof adminCopy)[Locale];

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminCopy[locale].title };
}

function ErrorMessage({ error, t }: { error: AdminError; t: Copy }) {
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

function ImportForm({ locale, t }: { locale: Locale; t: Copy }) {
  return (
    <section className="admin-card">
      <h2>{t.importTitle}</h2>
      <p id="snapshot-upload-hint">{t.importHint}</p>
      <AdminActionForm
        action={importSnapshot}
        locale={locale}
        label={t.importButton}
      >
        <div className="field">
          <label htmlFor="version-label">{t.label}</label>
          <input
            id="version-label"
            name="label"
            dir="auto"
            required
            maxLength={100}
          />
        </div>
        <div className="admin-fields">
          <div className="field">
            <label htmlFor="inventory">{t.inventory}</label>
            <input
              id="inventory"
              name="inventory"
              type="file"
              accept=".json,application/json"
              aria-describedby="snapshot-upload-hint"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="prerequisites">{t.prerequisites}</label>
            <input
              id="prerequisites"
              name="prerequisites"
              type="file"
              accept=".json,application/json"
              aria-describedby="snapshot-upload-hint"
              required
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="rights">{t.rights}</label>
          <select id="rights" name="rights" required>
            <option value="unknown">{t.rightsUnknown}</option>
            <option value="documented">{t.rightsDocumented}</option>
          </select>
        </div>
        <div className="admin-fields">
          <div className="field">
            <label htmlFor="attribution">{t.attribution}</label>
            <input
              id="attribution"
              name="attribution"
              dir="auto"
              maxLength={2000}
            />
          </div>
          <div className="field">
            <label htmlFor="rights-note">{t.rightsNote}</label>
            <textarea
              id="rights-note"
              name="note"
              dir="auto"
              rows={2}
              maxLength={2000}
            />
          </div>
        </div>
      </AdminActionForm>
    </section>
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
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  });
  return (
    <section className="admin-card">
      <h2>{t.audit}</h2>
      <ol className="admin-audit" role="list">
        {detail.events.map((event) => (
          <li key={`${event.action}/${event.baselineRevision}`}>
            <strong>{t.events[event.action]}</strong>
            <time dateTime={event.at}>
              {formatter.format(new Date(event.at))} <bdi>UTC</bdi>
            </time>
            <bdi>{event.actor}</bdi>
          </li>
        ))}
      </ol>
    </section>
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
  return (
    <div className="admin-comparison">
      <section className="admin-card">
        <h2>{t.diffTitle}</h2>
        <p role="status">
          <strong>
            <bdi>{draft.label}</bdi>
          </strong>{' '}
          · {t.status[draft.status]}
        </p>
        {baseline ? (
          <p>
            {t.baseline} <bdi>{baseline.label}</bdi>
          </p>
        ) : (
          <p>{t.noBaseline}</p>
        )}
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
          </div>
        )}
      </section>
      <Audit detail={detail} locale={locale} t={t} />
    </div>
  );
}

export default async function Admin({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const [{ locale }, { draft }, result] = await Promise.all([
    getPreferences(),
    searchParams,
    getContentAdmin(),
  ]);
  const t = adminCopy[locale];
  const selected = contentAdminTargetSchema.safeParse({ id: draft });
  const detail =
    result.ok && selected.success
      ? await getContentDraft(selected.data.id)
      : null;
  return (
    <div className="admin-page">
      <header>
        <h1>{t.title}</h1>
        {result.ok && (
          <p>
            {Object.entries(result.data.roles)
              .filter(([, granted]) => granted)
              .map(([role]) => t.roles[role as keyof Copy['roles']])
              .join(' · ')}
          </p>
        )}
      </header>
      {!result.ok ? (
        <ErrorMessage error={result.error} t={t} />
      ) : (
        <>
          {detail ? (
            <>
              <Link href="/admin">{t.back}</Link>
              {detail.ok ? (
                <Comparison detail={detail.data} locale={locale} t={t} />
              ) : (
                <ErrorMessage error={detail.error} t={t} />
              )}
            </>
          ) : (
            <>
              {draft !== undefined && <ErrorMessage error="missing" t={t} />}
              {result.data.roles.editor && <ImportForm locale={locale} t={t} />}
              <section className="admin-card">
                <h2>{t.versions}</h2>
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
                          <span>
                            <bdi>{version.trackKey}</bdi> ·{' '}
                            {t.status[version.status]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
