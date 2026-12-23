'use client';
import { useState } from 'react';
import { Button } from '@elzero/ui';
import type { Locale } from './preferences';
import { settingsText } from './settings/settings-copy';

// "Download my data" on /settings (#40 40f, AC-16). GET /data-export answers
// the learner's own export as a file; the browser saves it under a fixed
// name. Each state is announced in the polite status line.
type State =
  'idle' | 'pending' | 'done' | 'unauthenticated' | 'unavailable' | 'failed';

export function DataExportButton({ locale }: { locale: Locale }) {
  const t = settingsText[locale];
  const [state, setState] = useState<State>('idle');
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
  const line =
    state === 'idle'
      ? ''
      : state === 'pending'
        ? t.exportPreparing
        : state === 'done'
          ? t.exportDone
          : t.exportErrors[state];
  return (
    <div className="settings-export">
      <Button
        variant="outlined"
        className="settings-pill"
        disabled={pending}
        aria-busy={pending}
        onClick={download}
      >
        {t.exportButton}
      </Button>
      <p className="settings-row-hint" role="status" aria-live="polite">
        {line}
      </p>
    </div>
  );
}
