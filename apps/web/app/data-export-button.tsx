'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@elzero/ui';
import type { Locale } from './preferences';
import { settingsText, signInHref } from './settings/settings-copy';

// "Download my data" on /settings (#40 40f, AC-16). GET /data-export answers
// the learner's own export as a file; the browser saves it under a fixed
// name. Progress is announced in the polite status line, a failure in an
// alert, as elsewhere on the page. The button stays focusable while the file
// is prepared (aria-disabled, not disabled), so keyboard focus is kept.
export type DataExportState =
  'idle' | 'pending' | 'done' | 'unauthenticated' | 'unavailable' | 'failed';

/** The line under the button: status while preparing or done, alert on failure. */
export function DataExportStatus({
  locale,
  state,
}: {
  locale: Locale;
  state: DataExportState;
}) {
  const t = settingsText[locale];
  if (state === 'idle' || state === 'pending' || state === 'done')
    return (
      <p className="settings-status" role="status" aria-live="polite">
        {state === 'pending'
          ? t.exportPreparing
          : state === 'done'
            ? t.exportDone
            : ''}
      </p>
    );
  return (
    <p className="settings-error" role="alert">
      {state === 'unauthenticated' ? (
        <>
          {t.exportErrors.unauthenticated}{' '}
          <Link href={signInHref}>{t.signIn}</Link>
        </>
      ) : (
        t.exportErrors[state]
      )}
    </p>
  );
}

export function DataExportButton({ locale }: { locale: Locale }) {
  const t = settingsText[locale];
  const [state, setState] = useState<DataExportState>('idle');
  const pending = state === 'pending';
  const download = async () => {
    if (pending) return;
    setState('pending');
    try {
      const response = await fetch('/data-export', { cache: 'no-store' });
      if (!response.ok) {
        setState(
          response.status === 401
            ? 'unauthenticated'
            : response.status === 503
              ? 'unavailable'
              : 'failed',
        );
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'elzero-data-export.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState('done');
    } catch {
      setState('unavailable');
    }
  };
  return (
    <div className="settings-row-action settings-export">
      <Button
        variant="outlined"
        className="settings-pill"
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        onClick={download}
      >
        {t.exportButton}
      </Button>
      <DataExportStatus locale={locale} state={state} />
    </div>
  );
}
