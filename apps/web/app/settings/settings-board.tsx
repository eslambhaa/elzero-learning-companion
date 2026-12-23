import type { ReactNode } from 'react';
import Link from 'next/link';
import { AppIcon, Banner, Card } from '@elzero/ui';
import type {
  CommunityStatus,
  NotificationPreferencesResponse,
  ReleaseHistory,
} from '@elzero/shared';
import type { SavedPreferences } from '../api-preferences';
import { ReleaseHistoryDialog } from '../dashboard/release-history';
import { habitsText } from '../habits-view';
import { notificationsText } from '../notifications-view';
import { PartialBanner } from '../partial-banner';
import type { Locale, Motion, Theme } from '../preferences';
import { BellIcon, TargetIcon } from '../roadmap/roadmap-icons';
import { CardFailed, CardHead } from '../track-cards';
import { DataExportButton } from '../data-export-button';
import { SettingsDisplay, type SaveDisplay } from './settings-display';
import {
  SettingsNotifications,
  type SaveSwitch,
} from './settings-notifications';
import { SettingsStudy, type SaveStudy } from './settings-study';
import { publishedDateText, settingsText, signInHref } from './settings-copy';

// The settings page (#85a, Figma Settings frames). A server module: the page
// reads every result and this board only renders them; the three islands
// hold the controls. Each card handles its own result, so one failed read
// never blanks another card. Nothing is simulated: no version switching or
// migration, no export, no deletion, no success before the API answers.

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export type SettingsActions = {
  display: SaveDisplay;
  study: SaveStudy;
  notify: SaveSwitch;
};

const ids = {
  display: 'settings-display-title',
  content: 'settings-content-title',
  study: 'settings-study-title',
  notify: 'settings-notifications-title',
} as const;

/** The page header: eyebrow, title and the privacy lead. */
export function SettingsHeader({ locale }: { locale: Locale }) {
  const t = settingsText[locale];
  return (
    <header className="settings-header">
      <div className="eyebrow">
        <span aria-hidden="true" />
        {t.eyebrow}
      </div>
      <h1 className="settings-title">{t.title}</h1>
      <p className="settings-lead">{t.lead}</p>
    </header>
  );
}

/** A labelled row with no control: the label and its lines. */
function Row({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <p className="settings-row-label">{label}</p>
        {children}
      </div>
      {action}
    </div>
  );
}

function VersionRow({
  locale,
  releases,
  timeZone,
}: {
  locale: Locale;
  releases: Result<ReleaseHistory>;
  timeZone: string | null;
}) {
  const t = settingsText[locale];
  const current = releases.ok ? releases.data.current : null;
  return (
    <Row
      label={t.version}
      action={
        current && (
          <div className="settings-row-action">
            <ReleaseHistoryDialog locale={locale} />
          </div>
        )
      }
    >
      {current ? (
        <>
          <p className="settings-row-value">
            <bdi>{current.label}</bdi>
          </p>
          <p className="settings-row-hint">
            {t.publishedOn}{' '}
            <time dateTime={current.publishedAt}>
              <bdi>
                {publishedDateText(locale, current.publishedAt, timeZone)}
              </bdi>
            </time>
          </p>
        </>
      ) : (
        <p className="settings-row-hint">
          {releases.ok ? t.noVersion : t.versionFailed}
        </p>
      )}
      <p className="settings-row-hint">{t.noSwitching}</p>
    </Row>
  );
}

function CommunityRow({
  locale,
  community,
}: {
  locale: Locale;
  community: Result<CommunityStatus | null>;
}) {
  const t = settingsText[locale];
  const status = community.ok ? community.data : null;
  const line = !community.ok ? (
    t.communityFailed
  ) : status?.joined && status.alias ? (
    <>
      {t.listedBefore}
      <bdi dir={locale === 'ar' ? 'ltr' : undefined}>{status.alias}</bdi>
      {t.listedAfter}
    </>
  ) : status?.joined ? (
    t.listedNoAlias
  ) : (
    t.notListed
  );
  return (
    <Row
      label={t.community}
      action={
        <Link
          className="dashboard-pill dashboard-pill-outlined settings-pill"
          href="/community"
        >
          {t.manage}
        </Link>
      }
    >
      <p className="settings-row-hint">{line}</p>
    </Row>
  );
}

function ContentCard({
  locale,
  releases,
  community,
  timeZone,
}: {
  locale: Locale;
  releases: Result<ReleaseHistory>;
  community: Result<CommunityStatus | null>;
  timeZone: string | null;
}) {
  const t = settingsText[locale];
  return (
    <Card
      tone="outlined"
      className="settings-card settings-content"
      aria-labelledby={ids.content}
    >
      <CardHead
        id={ids.content}
        icon={<AppIcon name="lock" size={20} />}
        title={t.contentTitle}
      />
      <VersionRow locale={locale} releases={releases} timeZone={timeZone} />
      <hr className="settings-divider" />
      <CommunityRow locale={locale} community={community} />
      <Row label={t.exportLabel} action={<DataExportButton locale={locale} />}>
        <p className="settings-row-hint">{t.exportText}</p>
      </Row>
      <Row label={t.deleteLabel}>
        <p className="settings-row-hint">{t.deleteText}</p>
      </Row>
      <p className="settings-privacy">{t.privacy}</p>
    </Card>
  );
}

function NotificationsBody({
  locale,
  notifications,
  notify,
}: {
  locale: Locale;
  notifications: Result<NotificationPreferencesResponse>;
  notify: SaveSwitch;
}) {
  const t = notificationsText[locale];
  if (notifications.ok)
    return (
      <SettingsNotifications
        locale={locale}
        initial={notifications.data}
        notify={notify}
      />
    );
  if (notifications.error === 'unauthenticated')
    return <p className="hint">{habitsText[locale].signIn}</p>;
  return (
    <Banner tone="warning">
      {notifications.error === 'unavailable' ? t.unavailable : t.settingsFailed}
    </Banner>
  );
}

export function SettingsView({
  locale,
  theme,
  motion,
  saved,
  notifications,
  community,
  releases,
  timeZones,
  actions,
  retry = false,
}: {
  locale: Locale;
  theme: Theme;
  motion: Motion;
  saved: Result<SavedPreferences>;
  notifications: Result<NotificationPreferencesResponse>;
  community: Result<CommunityStatus | null>;
  releases: Result<ReleaseHistory>;
  timeZones: readonly string[];
  actions: SettingsActions;
  /** Some cards failed while the server answered others (183c). */
  retry?: boolean;
}) {
  const t = settingsText[locale];
  const timeZone = saved.ok ? saved.data.timeZone : null;
  return (
    <section className="page-content settings-page">
      <SettingsHeader locale={locale} />
      {retry ? <PartialBanner locale={locale} /> : null}
      <div className="settings-grid">
        <Card
          tone="outlined"
          className="settings-card settings-display"
          aria-labelledby={ids.display}
        >
          <CardHead
            id={ids.display}
            icon={<AppIcon name="tune" size={20} />}
            title={t.displayTitle}
          />
          <SettingsDisplay
            locale={locale}
            theme={theme}
            motion={motion}
            display={actions.display}
          />
        </Card>
        <ContentCard
          locale={locale}
          releases={releases}
          community={community}
          timeZone={timeZone}
        />
        <Card
          tone="outlined"
          className="settings-card settings-study"
          aria-labelledby={ids.study}
        >
          <CardHead id={ids.study} icon={<TargetIcon />} title={t.studyTitle} />
          {saved.ok ? (
            <SettingsStudy
              locale={locale}
              initial={{
                timeZone: saved.data.timeZone,
                dailyMinutesGoal: saved.data.dailyMinutesGoal,
                dailyTasksGoal: saved.data.dailyTasksGoal,
              }}
              timeZones={timeZones}
              study={actions.study}
            />
          ) : (
            <CardFailed result={saved} locale={locale} />
          )}
        </Card>
        <Card
          tone="outlined"
          className="settings-card settings-notifications"
          aria-labelledby={ids.notify}
        >
          <CardHead id={ids.notify} icon={<BellIcon />} title={t.notifyTitle} />
          <NotificationsBody
            locale={locale}
            notifications={notifications}
            notify={actions.notify}
          />
          <p className="settings-row-hint">{t.dashboardOnly}</p>
        </Card>
      </div>
    </section>
  );
}

/** Signed out: the header and a way back here after sign-in; no reads. */
export function SettingsSignedOut({ locale }: { locale: Locale }) {
  const t = settingsText[locale];
  return (
    <section className="page-content settings-page">
      <SettingsHeader locale={locale} />
      <div className="settings-signed-out">
        <p>{t.signedOut}</p>
        <Link
          className="dashboard-pill dashboard-pill-filled"
          href={signInHref}
        >
          {t.signIn}
        </Link>
        <p className="settings-signed-out-note">{t.topBar}</p>
      </div>
    </section>
  );
}
