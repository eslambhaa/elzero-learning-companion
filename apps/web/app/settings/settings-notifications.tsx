'use client';
import { useRef, useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { Switch } from '@elzero/ui';
import type {
  NotificationPreferencesResponse,
  NotificationSwitch,
} from '@elzero/shared';
import { fill } from '../habits-view';
import { notificationsText, switchCopy } from '../notifications-view';
import type { Locale } from '../preferences';
import { saveErrorText } from './settings-copy';

// The three in-app notification switches (#85a), the same ones as on the
// Dashboard card and saved through the same server action. They are
// pessimistic: a switch shows the saved state until the API answers.

type NotifyResult =
  | { ok: true; data: NotificationPreferencesResponse }
  | { ok: false; error: string };
export type SaveSwitch = (
  name: NotificationSwitch,
  value: boolean,
) => Promise<NotifyResult>;

export function SettingsNotifications({
  locale,
  initial,
  notify,
}: {
  locale: Locale;
  initial: NotificationPreferencesResponse;
  notify: SaveSwitch;
}) {
  const t = notificationsText[locale];
  const [pending, start] = useTransition();
  const [prefs, setPrefs] = useState(initial);
  const [given, setGiven] = useState(initial);
  if (given !== initial) {
    setGiven(initial);
    setPrefs(initial);
  }
  const [busy, setBusy] = useState<NotificationSwitch | null>(null);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<{
    at: NotificationSwitch;
    kind: string;
  } | null>(null);
  const running = useRef(false);

  const toggle = (name: NotificationSwitch, next: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    setStatus('');
    setFailure(null);
    start(async () => {
      let result: NotifyResult;
      try {
        result = await notify(name, next);
      } catch (error) {
        unstable_rethrow(error);
        result = { ok: false, error: 'unavailable' };
      }
      running.current = false;
      if (!result.ok) {
        setFailure({ at: name, kind: result.error });
        return;
      }
      setPrefs(result.data);
      setStatus(
        fill(result.data[name] ? t.switchOn : t.switchOff, {
          label: t.switches[name].label,
        }),
      );
    });
  };

  const message = (kind: string) =>
    kind === 'unauthenticated'
      ? saveErrorText(locale, kind)
      : kind === 'unavailable'
        ? t.unavailable
        : t.notSaved;
  const copy = switchCopy(prefs, locale);
  return (
    <>
      <p id="settings-notifications-consent" className="settings-row-hint">
        {copy.consent}
      </p>
      {copy.switches.map((item) => (
        <div key={item.name} className="settings-switch">
          <Switch
            checked={prefs[item.name]}
            label={item.label}
            description={item.description}
            busy={(pending && busy === item.name) || undefined}
            onChange={(next) => toggle(item.name, next)}
          />
          {failure?.at === item.name && (
            <p className="settings-error" role="alert">
              {message(failure.kind)}
            </p>
          )}
        </div>
      ))}
      <p className="settings-status" role="status">
        {status}
      </p>
    </>
  );
}
