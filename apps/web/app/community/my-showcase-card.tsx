'use client';
import { useId, useState, useTransition } from 'react';
import { AppIcon, Button, Card, ModalDialog } from '@elzero/ui';
import type { ShowcaseMineResponse } from '@elzero/shared';
import type { Locale } from '../preferences';
import { communityText } from './community-text';
import {
  titleIn,
  type ShowcaseNotice,
  type ShowcaseOutcome,
} from './showcase-card';

// The learner's own passed projects and their showcase state (#124). Sharing
// is opt-in per project and removing always works (owner Q3), also while a
// moderator holds the project or has paused the learner's access; the API
// keeps a moderator's hold or removal whatever the learner does.
export type MyShowcaseActions = {
  publishShowcase: (submissionId: unknown) => Promise<string | null>;
  unpublishShowcase: (entryId: unknown) => Promise<string | null>;
};
type Item = ShowcaseMineResponse['items'][number];
type Confirming = { entryId: string; title: string; hidden: boolean };

export function MyShowcaseCard({
  locale,
  mine,
  actions,
  onOutcome,
  suspended = false,
}: {
  locale: Locale;
  // GET /v1/community/showcase/mine; null when that read failed.
  mine: ShowcaseMineResponse | null;
  actions: MyShowcaseActions;
  onOutcome: ShowcaseOutcome;
  // Inside the suspended card: only the shared projects, with Remove.
  suspended?: boolean;
}) {
  const text = communityText[locale];
  const t = text.myShowcase;
  const id = useId();
  const [busy, start] = useTransition();
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const numbers = locale === 'ar' ? 'ar-EG' : 'en';
  const date = new Intl.DateTimeFormat(numbers, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });

  // Runs one action. The previous outcome is cleared first, so a repeated
  // outcome is announced again; a success reloads the page.
  const act = (task: () => Promise<string | null>, done: ShowcaseNotice) => {
    onOutcome(null, null, false);
    start(async () => {
      const error = await task();
      if (error) {
        onOutcome(error, null, false);
        return;
      }
      onOutcome(null, done, true);
    });
  };
  const publish = (item: Item) =>
    act(() => actions.publishShowcase(item.submissionId), 'showcasePublished');
  const closeConfirm = () => {
    if (!busy) setConfirming(null);
  };
  const unpublish = () => {
    if (!confirming) return;
    setConfirming(null);
    onOutcome(null, null, false);
    start(async () => {
      const error = await actions.unpublishShowcase(confirming.entryId);
      if (error) {
        onOutcome(error, null, false);
        return;
      }
      onOutcome(null, 'showcaseUnpublished', true);
    });
  };

  const button = (
    label: string,
    title: string,
    onClick: () => void,
    variant: 'filled' | 'outlined' = 'outlined',
  ) => (
    <Button
      variant={variant}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-label={`${label}: ${title}`}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const row = (item: Item) => {
    const title = titleIn(locale, item.title, text.showcase.untitled);
    const entry = item.entry;
    const hidden = entry?.state === 'hidden';
    const removeButton =
      entry &&
      button(t.unpublish, title.text, () =>
        setConfirming({ entryId: entry.id, title: title.text, hidden }),
      );
    let state = null;
    let note = null;
    let controls = null;
    if (item.removed) {
      state = (
        <span className="community-chip showcase-chip showcase-chip-warning">
          <AppIcon name="warn" />
          {t.removed}
        </span>
      );
      note = t.removedNote;
    } else if (hidden) {
      state = (
        <span className="community-chip showcase-chip showcase-chip-warning">
          <AppIcon name="warn" />
          {t.hidden}
        </span>
      );
      note = t.hiddenNote;
      controls = removeButton;
    } else if (entry) {
      state = (
        <span className="community-chip showcase-chip">
          <AppIcon name="check" />
          {t.shared}
        </span>
      );
      controls = removeButton;
    } else {
      controls = button(t.publish, title.text, () => publish(item), 'filled');
    }
    return (
      <li className="my-showcase-item" key={item.submissionId}>
        <div className="my-showcase-who">
          <h3 className="showcase-title">
            <bdi lang={title.lang}>{title.text}</bdi>
          </h3>
          <p className="showcase-meta">
            {t.reviewedOn}{' '}
            <time dateTime={item.reviewedAt}>
              {date.format(new Date(item.reviewedAt))}
            </time>
          </p>
          {state}
          {note && <p className="hint my-showcase-note">{note}</p>}
        </div>
        {controls && <div className="my-showcase-actions">{controls}</div>}
      </li>
    );
  };

  // While suspended, only what can still be undone: the shared projects.
  const items = mine
    ? suspended
      ? mine.items.filter((item) => item.entry && !item.removed)
      : mine.items
    : null;
  const list = items && items.length > 0 && (
    <ul className="my-showcase-list">{items.map(row)}</ul>
  );
  const dialog = (
    <ModalDialog
      open={confirming !== null}
      onClose={closeConfirm}
      title={
        confirming
          ? `${t.confirmTitle} \u2068${confirming.title}\u2069`
          : t.confirmTitle
      }
      closeLabel={t.close}
      className="friends-modal"
    >
      {confirming && (
        <>
          <p>{confirming.hidden ? t.confirmHiddenBody : t.confirmBody}</p>
          <div className="friends-dialog-actions">
            {/* Opens on the safe choice. */}
            <Button variant="text" onClick={closeConfirm} data-autofocus>
              {t.cancel}
            </Button>
            <Button onClick={unpublish}>{t.unpublish}</Button>
          </div>
        </>
      )}
    </ModalDialog>
  );

  if (suspended)
    return list ? (
      <section
        className="my-showcase-suspended"
        aria-labelledby={`${id}-title`}
      >
        <h3 id={`${id}-title`}>{t.suspendedTitle}</h3>
        <p className="hint">{t.suspendedNote}</p>
        {list}
        {dialog}
      </section>
    ) : null;

  return (
    <Card
      className="community-card my-showcase-card"
      aria-labelledby={`${id}-title`}
    >
      <div className="community-card-head">
        <AppIcon name="progress" />
        <h2 id={`${id}-title`}>{t.title}</h2>
      </div>
      <p className="hint">{t.lead}</p>
      {!items ? (
        <p className="hint">{t.loadError}</p>
      ) : list ? (
        list
      ) : (
        <p className="hint">{t.none}</p>
      )}
      {dialog}
    </Card>
  );
}
