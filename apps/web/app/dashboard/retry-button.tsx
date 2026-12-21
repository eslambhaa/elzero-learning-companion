'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Locale } from '../preferences';
import { dashboardText } from './dashboard-copy';

// Some dashboard sections could not be loaded (#179): ask the server for the
// page again. The cards keep their own messages until the new page arrives.
export function RetryButton({ locale }: { locale: Locale }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="dashboard-pill dashboard-pill-outlined"
      aria-busy={pending ? 'true' : undefined}
      aria-disabled={pending ? 'true' : undefined}
      onClick={() => {
        if (!pending) startTransition(() => router.refresh());
      }}
    >
      {dashboardText[locale].retryAction}
    </button>
  );
}
