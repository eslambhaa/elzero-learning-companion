import type { ReactNode } from 'react';
import { allUnavailable } from '../api-reachability';
import type { Locale } from '../preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { adminCopy } from './copy';
import { adminWakingText } from './waking-copy';

type Read = { readonly ok: boolean; readonly error?: string };

// The admin pages while the API is unreachable (183d of #183): when every
// read of the page failed as unavailable, the shared waking panel stands in
// for the refusal or the per-section errors, under the page's own eyebrow
// and title (the sub-navigation needs the roles, so it waits for the API).
// The admin reads answer "unavailable" without an API URL even when signed
// out, so the panel also needs a verified session: signed out, the panel's
// probe would answer "signed out" and the reload would show it again. The
// session is read only when the reads already point to a cold start.
export async function adminWaking(
  locale: Locale,
  title: string,
  reads: readonly Read[],
): Promise<ReactNode> {
  if (!allUnavailable(reads)) return null;
  if (!(await getSignedIn())) return null;
  return (
    <ServerWaking
      pageClassName="admin-page admin-content"
      header={
        <header className="admin-header">
          <div className="eyebrow">
            <span aria-hidden="true" />
            {adminCopy[locale].eyebrow}
          </div>
          <h1>{title}</h1>
        </header>
      }
      text={{
        wakingTitle: wakingText[locale].wakingTitle,
        wakingBody: wakingText[locale].wakingBody,
        wakingAction: wakingText[locale].wakingAction,
        gaveUpTitle: wakingText[locale].gaveUpTitle,
        gaveUpBody: wakingText[locale].gaveUpBody,
        gaveUpAction: wakingText[locale].gaveUpAction,
        loadFailedTitle: adminWakingText[locale].loadFailedTitle,
        loadFailedBody: adminWakingText[locale].loadFailedBody,
      }}
      layout={{}}
    />
  );
}
