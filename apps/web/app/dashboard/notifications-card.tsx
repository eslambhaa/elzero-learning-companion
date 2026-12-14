'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Banner, Button, Card, StatusBadge, Switch } from '@elzero/ui';
import {
  notificationsConfig,
  type NotificationItem,
  type NotificationPreferencesResponse,
  type NotificationSwitch,
  type NotificationsResponse,
} from '@elzero/shared';
import type { NotificationResult } from '../api-client';
import { fill, habitsText } from '../habits-view';
import {
  formatNoticeTime,
  localeTag,
  noticeText,
  notificationsText,
  settleAction,
  switchCopy,
  unreadCount,
} from '../notifications-view';
import type { Locale } from '../preferences';
import { BellIcon } from '../roadmap/roadmap-icons';
import {
  loadNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
  setNotificationSwitchAction,
} from './actions';

// Notifications card on the Dashboard (#38, 38b). Data comes from the page
// (server-rendered); every change goes through a server action and the API
// decides the rest. Switches are pessimistic: they show the saved state
// until the API answers. The list is read on load, after a switch change and
// after a notice turns out to be gone; there is no polling (Q3).

// Notices shown before "Show all" (Q2).
const shownFirst = 5;
// Focus target for the "Latest" heading; notice ids are UUIDs.
const latestTarget = 'latest';

type Busy = `switch:${NotificationSwitch}` | `read:${string}` | 'all';
// A failed action's message, shown next to the control that failed (one at a
// time, so it is announced once).
type Failure = { at: Busy; text: string };

export function NotificationsCard({
  locale,
  preferences,
  notifications,
  timeZone,
}: {
  locale: Locale;
  preferences: NotificationResult<NotificationPreferencesResponse>;
  notifications: NotificationResult<NotificationsResponse>;
  timeZone: string | null;
}) {
  const t = notificationsText[locale];
  const [pending, start] = useTransition();
  const [prefs, setPrefs] = useState(preferences);
  const [list, setList] = useState(notifications);
  // New props (a later server render) replace the card's copies.
  const [given, setGiven] = useState({ preferences, notifications });
  if (
    given.preferences !== preferences ||
    given.notifications !== notifications
  ) {
    setGiven({ preferences, notifications });
    setPrefs(preferences);
    setList(notifications);
  }
  const [expanded, setExpanded] = useState(false);
  const [busyKey, setBusyKey] = useState<Busy | null>(null);
  // One visible status line for outcomes; failures use a danger banner next
  // to the control that failed.
  const [status, setStatus] = useState('');
  const [error, setError] = useState<Failure | null>(null);
  // One action at a time: a press while one runs is ignored, with a note in
  // the status line (and a busy cursor on the card's controls).
  const running = useRef(false);
  const titles = useRef(new Map<string, HTMLHeadingElement>());
  const latest = useRef<HTMLHeadingElement>(null);
  // Where focus goes once the next render is on screen.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const node =
      target === latestTarget ? latest.current : titles.current.get(target);
    node?.focus();
  });

  const number = (n: number) =>
    new Intl.NumberFormat(localeTag(locale)).format(n);
  const isBusy = (key: Busy) => (pending && busyKey === key) || undefined;
  // A signed-out session can't be fixed by trying again.
  const failure = (code: string, fallback: string) =>
    code === 'unauthenticated'
      ? t.signInAgain
      : code === 'rate_limited'
        ? t.rateLimited
        : fallback;
  const fail = (at: Busy, text: string) => {
    setStatus('');
    setError({ at, text });
  };
  const ignored = () => {
    if (!running.current) return false;
    setStatus(t.stillSaving);
    return true;
  };
  // Runs one action. The status line and any banner are cleared first by the
  // caller, outside the transition, so a repeated outcome is announced again.
  // Anything the task throws becomes a message next to its control.
  const run = (key: Busy, task: () => Promise<void>) => {
    running.current = true;
    setBusyKey(key);
    start(async () => {
      try {
        await task();
      } catch {
        fail(
          key,
          key === 'all'
            ? t.markAllFailed
            : key.startsWith('switch:')
              ? t.unavailable
              : t.markFailed,
        );
      } finally {
        running.current = false;
      }
    });
  };
  const reread = async () => {
    const fresh = await settleAction(loadNotificationsAction());
    setList(fresh);
  };
  const markLocally = (id: string | null) =>
    setList((current) =>
      current.ok
        ? {
            ok: true,
            data: {
              items: current.data.items.map((item) =>
                id === null || item.id === id ? { ...item, read: true } : item,
              ),
            },
          }
        : current,
    );

  const toggle = (name: NotificationSwitch, next: boolean) => {
    if (ignored()) return;
    setStatus('');
    setError(null);
    run(`switch:${name}`, async () => {
      const result = await settleAction(
        setNotificationSwitchAction(name, next),
      );
      if (!result.ok) {
        fail(
          `switch:${name}`,
          failure(
            result.error,
            result.error === 'unavailable' ? t.unavailable : t.notSaved,
          ),
        );
        return;
      }
      setPrefs({ ok: true, data: result.data });
      await reread();
      setStatus(
        fill(result.data[name] ? t.switchOn : t.switchOff, {
          label: t.switches[name].label,
        }),
      );
    });
  };
  const markRead = (item: NotificationItem) => {
    if (ignored()) return;
    setStatus('');
    setError(null);
    run(`read:${item.id}`, async () => {
      const result = await settleAction(markNotificationReadAction(item.id));
      if (result.ok) {
        markLocally(item.id);
        focusNext.current = item.id;
        setStatus(t.markedRead);
      } else if (result.error === 'not_found') {
        await reread();
        focusNext.current = latestTarget;
        setStatus(t.gone);
      } else {
        fail(`read:${item.id}`, failure(result.error, t.markFailed));
      }
    });
  };
  const markAll = () => {
    if (ignored()) return;
    setStatus('');
    setError(null);
    run('all', async () => {
      const result = await settleAction(markAllNotificationsReadAction());
      if (!result.ok) {
        fail('all', failure(result.error, t.markAllFailed));
        return;
      }
      markLocally(null);
      focusNext.current = latestTarget;
      setStatus(t.allMarkedRead);
    });
  };

  const signedOut =
    (!prefs.ok && prefs.error === 'unauthenticated') ||
    (!list.ok && list.error === 'unauthenticated');
  const allDown =
    !prefs.ok &&
    prefs.error === 'unavailable' &&
    !list.ok &&
    list.error === 'unavailable';
  const items = list.ok ? list.data.items : [];
  const unread = unreadCount(items);
  const shown = expanded ? items : items.slice(0, shownFirst);
  const reveal = () => {
    setExpanded(true);
    focusNext.current = items[shownFirst]?.id ?? null;
  };
  const allOff =
    prefs.ok &&
    !prefs.data.reminders &&
    !prefs.data.milestones &&
    !prefs.data.weeklySummary;
  // The one danger banner, placed by the control whose action failed.
  const failedAt = (key: Busy) =>
    error?.at === key ? <Banner tone="danger">{error.text}</Banner> : null;

  const notice = (item: NotificationItem) => {
    const { title, body } = noticeText(item, locale);
    return (
      <li key={item.id} className="notifications-item">
        <h4
          tabIndex={-1}
          ref={(node) => {
            if (node) titles.current.set(item.id, node);
            else titles.current.delete(item.id);
          }}
        >
          {title}
        </h4>
        <p>{body}</p>
        <div className="notifications-meta">
          <time dateTime={item.createdAt}>
            {formatNoticeTime(item.createdAt, locale, timeZone)}
          </time>
          {!item.read && <StatusBadge tone="info">{t.newBadge}</StatusBadge>}
        </div>
        {!item.read && (
          <Button
            variant="text"
            aria-busy={isBusy(`read:${item.id}`)}
            onClick={() => markRead(item)}
          >
            {t.markRead}
            <span className="visually-hidden">: {title}</span>
          </Button>
        )}
        {failedAt(`read:${item.id}`)}
      </li>
    );
  };

  const listPart = !list.ok ? (
    <Banner tone="warning">
      {list.error === 'unavailable' ? t.unavailable : t.listFailed}
    </Banner>
  ) : items.length === 0 ? (
    <p className="hint">{allOff ? t.emptyOff : t.emptyOn}</p>
  ) : (
    <>
      <ul className="notifications-list" aria-labelledby="notifications-latest">
        {shown.map(notice)}
      </ul>
      {!expanded && items.length > shownFirst && (
        <Button variant="text" className="notifications-more" onClick={reveal}>
          {fill(t.showAll, { n: number(items.length) })}
        </Button>
      )}
      {items.length === notificationsConfig.listLimit && (
        <p className="hint">
          {fill(t.latestLimit, { n: number(notificationsConfig.listLimit) })}
        </p>
      )}
    </>
  );

  const settings = (saved: NotificationPreferencesResponse) => {
    const copy = switchCopy(saved, locale);
    return (
      <>
        <p id="notifications-consent" className="notifications-consent">
          {copy.consent}
        </p>
        {copy.switches.map((item) => (
          <Switch
            key={item.name}
            checked={saved[item.name]}
            label={item.label}
            description={item.description}
            busy={isBusy(`switch:${item.name}`)}
            onChange={(next) => toggle(item.name, next)}
          />
        ))}
        {error?.at.startsWith('switch:') && failedAt(error.at)}
      </>
    );
  };
  const settingsPart = prefs.ok ? (
    settings(prefs.data)
  ) : (
    <Banner tone="warning">
      {prefs.error === 'unavailable' ? t.unavailable : t.settingsFailed}
    </Banner>
  );

  return (
    <Card
      className={`habits-card notifications-card${pending ? ' notifications-busy' : ''}`}
      aria-labelledby="notifications-title"
    >
      <div className="habits-card-head notifications-head">
        <BellIcon />
        <h2 id="notifications-title">{t.title}</h2>
        {!signedOut && !allDown && unread > 0 && (
          <>
            <StatusBadge tone="info">
              {fill(t.unread, { n: number(unread) })}
            </StatusBadge>
            <Button variant="text" aria-busy={isBusy('all')} onClick={markAll}>
              {t.markAll}
            </Button>
          </>
        )}
      </div>
      {failedAt('all')}
      {signedOut ? (
        <p className="hint">{habitsText[locale].signIn}</p>
      ) : allDown ? (
        <Banner tone="warning">{t.unavailable}</Banner>
      ) : (
        <>
          <h3 id="notifications-latest" tabIndex={-1} ref={latest}>
            {t.latest}
          </h3>
          {listPart}
          <p className="hint notifications-status" role="status">
            {status}
          </p>
          <section
            className="notifications-settings"
            aria-labelledby="notifications-settings-title"
            aria-describedby={prefs.ok ? 'notifications-consent' : undefined}
          >
            <h3 id="notifications-settings-title">{t.settingsTitle}</h3>
            {settingsPart}
          </section>
        </>
      )}
    </Card>
  );
}
