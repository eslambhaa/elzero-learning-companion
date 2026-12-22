'use client';
import { useId, useState, useTransition } from 'react';
import { AppIcon, Banner, Button, Card, ModalDialog } from '@elzero/ui';
import {
  reportReasons,
  type ReportReason,
  type ShowcaseListResponse,
} from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';

// The project showcase (#124, owner Q3): projects that passed review, shared
// by their owners. Only community members see it; the API filters blocks
// and suspensions. An entry shows its registry title, alias, date and the
// reviewed GitHub link, never an id.
export type ShowcaseActions = {
  reportShowcase: (
    entryId: unknown,
    reason: unknown,
    details: unknown,
  ) => Promise<string | null>;
};
export type ShowcaseNotice =
  'showcasePublished' | 'showcaseUnpublished' | 'showcaseReported';
// error: a communityText.errors key; notice: null clears the messages;
// refresh: reload the whole page.
export type ShowcaseOutcome = (
  error: string | null,
  notice: ShowcaseNotice | null,
  refresh: boolean,
) => void;
type Entry = ShowcaseListResponse['items'][number];
type Title = Entry['title'];

const pageSize = 20;
const detailsMax = 500;
// The remaining count is announced only near the limit, not on every key.
const announceBelow = 20;

// The title in the page language, else the other one (marked with its
// language), else a plain word.
export function titleIn(locale: Locale, title: Title, fallback: string) {
  const other = locale === 'ar' ? 'en' : 'ar';
  if (title[locale]) return { text: title[locale]!, lang: undefined };
  if (title[other]) return { text: title[other]!, lang: other };
  return { text: fallback, lang: undefined };
}
export const showcaseHref = (offset: number) =>
  offset > 0 ? `/community?showcase=${offset}#showcase` : '/community#showcase';

export function ShowcaseCard({
  locale,
  showcase,
  offset,
  actions,
  onOutcome,
}: {
  locale: Locale;
  // GET /v1/community/showcase; null when that read failed.
  showcase: ShowcaseListResponse | null;
  offset: number;
  actions: ShowcaseActions;
  onOutcome: ShowcaseOutcome;
}) {
  const text = communityText[locale];
  const t = text.showcase;
  const f = text.friends;
  const id = useId();
  const [busy, start] = useTransition();
  const [reporting, setReporting] = useState<Entry | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const numbers = locale === 'ar' ? 'ar-EG' : 'en';
  const date = new Intl.DateTimeFormat(numbers, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const count = new Intl.NumberFormat(numbers);
  const left = detailsMax - details.length;

  const openReport = (entry: Entry) => {
    // A fresh report form each time it opens.
    setReason(null);
    setDetails('');
    setReportError(null);
    setReporting(entry);
  };
  const closeReport = () => {
    // A report keeps its dialog until the server answers.
    if (!busy) setReporting(null);
  };
  const sendReport = (entry: Entry, chosen: ReportReason) => {
    if (busy) return;
    setReportError(null);
    onOutcome(null, null, false);
    start(async () => {
      const error = await actions.reportShowcase(entry.id, chosen, details);
      if (error) {
        setReportError(error);
        return;
      }
      setReporting(null);
      onOutcome(null, 'showcaseReported', false);
    });
  };

  const item = (entry: Entry) => {
    const title = titleIn(locale, entry.title, t.untitled);
    return (
      <li className="showcase-item" key={entry.id}>
        <h3 className="showcase-title">
          <bdi lang={title.lang}>{title.text}</bdi>
        </h3>
        <p className="showcase-meta">
          <bdi dir="ltr">@{entry.alias}</bdi>
          <span>
            {t.sharedOn}{' '}
            <time dateTime={entry.publishedAt}>
              {date.format(new Date(entry.publishedAt))}
            </time>
          </span>
        </p>
        <div className="showcase-actions">
          <a
            className="showcase-link"
            href={entry.url}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
          >
            {t.open}
            <span className="ui-visually-hidden"> {t.newTab}</span>
          </a>
          {entry.mine ? (
            <span className="community-chip showcase-yours">{t.yours}</span>
          ) : (
            <Button
              variant="outlined"
              disabled={busy}
              aria-busy={busy || undefined}
              aria-label={`${t.report} ${entry.alias}, ${title.text}`}
              onClick={() => openReport(entry)}
            >
              {t.report}
            </Button>
          )}
        </div>
      </li>
    );
  };

  // Paging sits outside the empty branch: a page past the first can be empty
  // once entries were unpublished or hidden, and still leads back.
  const body = !showcase ? (
    <p className="hint">{t.loadError}</p>
  ) : (
    <>
      {showcase.items.length > 0 ? (
        <ul className="showcase-list">{showcase.items.map(item)}</ul>
      ) : (
        <p className="hint">{offset > 0 ? t.emptyPage : t.empty}</p>
      )}
      {(showcase.hasMore || offset > 0) && (
        <p className="showcase-paging">
          {offset > 0 && (
            <a className="community-action" href={showcaseHref(0)}>
              {t.newest}
            </a>
          )}
          {showcase.hasMore && (
            <a
              className="community-action"
              href={showcaseHref(offset + pageSize)}
            >
              {t.more}
            </a>
          )}
        </p>
      )}
    </>
  );

  return (
    <Card
      id="showcase"
      className="community-card showcase-card"
      aria-labelledby={`${id}-title`}
    >
      <div className="community-card-head">
        <AppIcon name="check" />
        <h2 id={`${id}-title`}>{t.title}</h2>
      </div>
      <p className="hint showcase-lead">{t.lead}</p>
      {body}

      <ModalDialog
        open={reporting !== null}
        onClose={closeReport}
        title={
          reporting
            ? `${t.reportTitle} \u2068${titleIn(locale, reporting.title, t.untitled).text}\u2069`
            : t.reportTitle
        }
        closeLabel={f.close}
        className="friends-modal"
      >
        {reporting && (
          <form
            className="friends-report"
            onSubmit={(event) => {
              event.preventDefault();
              if (reason) sendReport(reporting, reason);
            }}
          >
            {reportError && (
              <Banner tone="danger">
                {text.errors[reportError] ?? text.errors.failed}
              </Banner>
            )}
            <fieldset className="friends-reasons">
              <legend>{f.reasonLegend}</legend>
              {reportReasons.map((value) => (
                <label key={value} className="friends-reason">
                  <input
                    type="radio"
                    name={`${id}-reason`}
                    value={value}
                    checked={reason === value}
                    onChange={() => setReason(value)}
                    required
                  />
                  {text.friends.reasons[value]}
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor={`${id}-details`}>{f.detailsLabel}</label>
              <textarea
                id={`${id}-details`}
                rows={3}
                maxLength={detailsMax}
                value={details}
                onChange={(event) => setDetails(event.target.value)}
                aria-describedby={`${id}-details-count ${id}-report-note`}
              />
              <p className="hint" id={`${id}-details-count`}>
                {f.charactersLeft} {count.format(left)}
              </p>
              <p className="ui-visually-hidden" aria-live="polite">
                {left <= announceBelow
                  ? `${f.charactersLeft} ${count.format(left)}`
                  : ''}
              </p>
            </div>
            <p className="hint" id={`${id}-report-note`}>
              {text.friends.reportNote}
            </p>
            <div className="friends-dialog-actions">
              <Button variant="text" onClick={closeReport}>
                {f.cancel}
              </Button>
              <Button
                type="submit"
                disabled={!reason}
                aria-busy={busy || undefined}
              >
                {f.submit}
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>
    </Card>
  );
}
