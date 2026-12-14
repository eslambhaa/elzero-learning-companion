'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { unstable_rethrow, useRouter } from 'next/navigation';
import { AppIcon, Button, Switch } from '@elzero/ui';
import { mascotChangeEvent, mascotStorageKey } from '../milestones';
import type { Locale, Motion, Theme } from '../preferences';
import { saveErrorText, settingsText } from './settings-copy';

// The display and accessibility rows (#85a). Language and theme are saved to
// the account by the server action, which sets the shell's cookie only once
// the API accepts; the page is then refreshed. Reduced motion and the study
// buddy stay on this device, as the shell's own toggles do.

type DisplayField = 'locale' | 'theme';
type DisplayResult = { ok: true } | { ok: false; error: string };
export type SaveDisplay = (
  field: DisplayField,
  value: string,
) => Promise<DisplayResult>;

export function SettingsDisplay({
  locale,
  theme,
  motion,
  display,
}: {
  locale: Locale;
  theme: Theme;
  motion: Motion;
  display: SaveDisplay;
}) {
  const t = settingsText[locale];
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<DisplayField | null>(null);
  const [failure, setFailure] = useState<{
    at: DisplayField;
    kind: string;
  } | null>(null);
  const running = useRef(false);

  // Reduced motion follows the cookie the page was rendered with; a press
  // shows at once, since the cookie is written here.
  const [reduce, setReduce] = useState(motion === 'reduce');
  const [givenMotion, setGivenMotion] = useState(motion);
  if (givenMotion !== motion) {
    setGivenMotion(motion);
    setReduce(motion === 'reduce');
  }

  // The study buddy is read from this browser after mount, so the server
  // markup shows no switch and nothing flips on load.
  const [buddy, setBuddy] = useState<'unknown' | 'shown' | 'hidden'>('unknown');
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let hidden = false;
    try {
      hidden = window.localStorage.getItem(mascotStorageKey) === '1';
    } catch {
      // Blocked storage: the study buddy shows, as in the shell.
    }
    setBuddy(hidden ? 'hidden' : 'shown');
  }, []);

  const isBusy = (field: DisplayField) =>
    (pending && busy === field) || undefined;

  const press = (field: DisplayField, value: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(field);
    setFailure(null);
    start(async () => {
      let result: DisplayResult;
      try {
        result = await display(field, value);
      } catch (error) {
        unstable_rethrow(error);
        result = { ok: false, error: 'failed' };
      }
      running.current = false;
      if (result.ok) router.refresh();
      else setFailure({ at: field, kind: result.error });
    });
  };

  const toggleMotion = (next: boolean) => {
    setReduce(next);
    document.cookie = `elzero-motion=${next ? 'reduce' : 'system'}; Path=/; Max-Age=31536000; SameSite=Lax`;
    router.refresh();
  };

  const toggleBuddy = (show: boolean) => {
    let saved = true;
    try {
      if (show) window.localStorage.removeItem(mascotStorageKey);
      else window.localStorage.setItem(mascotStorageKey, '1');
    } catch {
      saved = false;
    }
    setBlocked(!saved);
    setBuddy(show ? 'shown' : 'hidden');
    if (saved) window.dispatchEvent(new Event(mascotChangeEvent));
  };

  const error = (field: DisplayField) =>
    failure?.at === field ? (
      <p className="settings-error" role="alert">
        {saveErrorText(locale, failure.kind)}
      </p>
    ) : null;

  const other = locale === 'ar' ? 'en' : 'ar';
  return (
    <>
      <div className="settings-row">
        <div className="settings-row-text">
          <p className="settings-row-label">{t.language}</p>
          <p className="settings-row-hint">{t.accountDevice}</p>
          {error('locale')}
        </div>
        <Button
          variant="outlined"
          className="settings-pill"
          aria-busy={isBusy('locale')}
          aria-disabled={isBusy('locale')}
          onClick={() => {
            if (!isBusy('locale')) press('locale', other);
          }}
        >
          {t.switchTo}{' '}
          {other === 'en' ? (
            <span lang="en">English</span>
          ) : (
            <span lang="ar">العربية</span>
          )}
        </Button>
      </div>
      <div className="settings-row">
        <div className="settings-row-text">
          <p className="settings-row-label">{t.theme}</p>
          <p className="settings-row-hint">{t.accountDevice}</p>
          {error('theme')}
        </div>
        <Button
          variant="outlined"
          className="settings-pill"
          aria-busy={isBusy('theme')}
          aria-disabled={isBusy('theme')}
          onClick={() => {
            if (!isBusy('theme'))
              press('theme', theme === 'light' ? 'dark' : 'light');
          }}
        >
          <AppIcon name={theme === 'light' ? 'moon' : 'sun'} size={18} />
          {theme === 'light' ? t.toDark : t.toLight}
        </Button>
      </div>
      <div className="settings-switch">
        <Switch
          checked={reduce}
          label={t.motion}
          description={t.motionHint}
          onChange={toggleMotion}
        />
      </div>
      <div className="settings-switch">
        {buddy === 'unknown' ? (
          <div className="ui-switch-row">
            <span className="ui-switch-text">
              <span>{t.buddy}</span>
              <small>{t.buddyHint}</small>
            </span>
          </div>
        ) : (
          <Switch
            checked={buddy === 'shown'}
            label={t.buddy}
            description={t.buddyHint}
            onChange={toggleBuddy}
          />
        )}
        {blocked && <p className="settings-row-hint">{t.buddyBlocked}</p>}
      </div>
    </>
  );
}
