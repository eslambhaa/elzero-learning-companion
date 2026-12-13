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
  switchCopy,
  unreadCount,
} from '../notifications-view';
import type { Locale } from '../preferences';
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
  const [expanded, setExpanded] = useState(false);
  const [busyKey, setBusyKey] = useState<Busy | null>(null);
  // One visible status line for outcomes; failures use a danger banner.
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  // One action at a time: a press while one runs is ignored.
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
  const failure = (code: string, fallback: string) =>
    code === 'rate_limited' ? t.rateLimited : fallback;
  // Runs one action. The status line and any banner are cleared first,
  // outside the transition, so a repeated outcome is announced again.
  const run = (key: Busy, task: () => Promise<void>) => {
    running.current = true;
    setBusyKey(key);
    start(async () => {
      try {
        await task();
      } finally {
        running.current = false;
      }
    });
  };
  const reread = async () => {
    const fresh = await loadNotificationsAction();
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
    if (running.current) return;
    setStatus('');
    setError(null);
    run(`switch:${name}`, async () => {
      const result = await setNotificationSwitchAction(name, next);
      if (!result.ok) {
        setError(
          result.error === 'unavailable'
            ? t.unavailable
            : failure(result.error, t.notSaved),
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
    if (running.current) return;
    setStatus('');
    setError(null);
    run(`read:${item.id}`, async () => {
      const result = await markNotificationReadAction(item.id);
      if (result.ok) {
        markLocally(item.id);
        focusNext.current = item.id;
        setStatus(t.markedRead);
      } else if (result.error === 'not_found') {
        await reread();
        focusNext.current = latestTarget;
        setStatus(t.gone);
      } else {
        setError(failure(result.error, t.markFailed));
      }
    });
  };
  const markAll = () => {
    if (running.current) return;
    setStatus('');
    setError(null);
    run('all', async () => {
      const result = await markAllNotificationsReadAction();
      if (!result.ok) {
        setError(failure(result.error, t.markFailed));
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
        <p className="notifications-consent">{copy.consent}</p>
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
      className="habits-card notifications-card"
      aria-labelledby="notifications-title"
    >
      <div className="habits-card-head notifications-head">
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
          {error && <Banner tone="danger">{error}</Banner>}
          <section
            className="notifications-settings"
            aria-labelledby="notifications-settings-title"
          >
            <h3 id="notifications-settings-title">{t.settingsTitle}</h3>
            {settingsPart}
          </section>
        </>
      )}
    </Card>
  );
}
