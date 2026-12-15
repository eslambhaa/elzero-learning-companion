import { normalizeShareCode } from '@elzero/shared';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { viewSharedCertificate } from '../../../api-client';
import { certificateText } from '../../../certificate/certificate-text';
import { PageContent } from '../../../page-content';
import { getPreferences } from '../../../server-preferences';
import { verifyClientKey, verifyPageLimit } from '../../verify/verify-limit';
import { VerifyView, type VerifyResult } from '../../verify/verify-view';

// A shared certificate link (#128, 36c). Public: no sign-in, never the
// visitor's session token, and the same page for everyone. It shows what the
// verify page shows. The metadata is generic: link previews keep what they
// fetched after a link is turned off, so no name, date, status, code, URL or
// image goes in it. Search engines and referrers get nothing.
export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const { locale } = await getPreferences();
  const t = certificateText[locale];
  const title = `${t.share.metaTitle} | Elzero Learning Companion`;
  return {
    title,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
    openGraph: { title, description: t.unofficial, type: 'website' },
    twitter: { card: 'summary', title, description: t.unofficial },
  };
}
export default async function SharedCertificate({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: segment } = await params;
  let typed = '';
  try {
    typed = decodeURIComponent(segment);
  } catch {
    // A malformed escape cannot be a share code.
  }
  const code = normalizeShareCode(typed);
  // Upper case and surrounding spaces move to the canonical address.
  if (code && code !== segment) redirect(`/certificates/share/${code}`);
  const { locale } = await getPreferences();
  let result: VerifyResult = 'not_found';
  if (code) {
    // Only lookups count, in the one per-visitor limit of the verify page.
    const limit = verifyPageLimit.check(verifyClientKey(await headers()));
    result = 'ok' in limit ? await viewSharedCertificate(code) : 'rate_limited';
  }
  return (
    <PageContent page="certificateShare">
      <VerifyView
        locale={locale}
        result={result}
        kind="share"
        retryHref={code ? `/certificates/share/${code}` : undefined}
      />
    </PageContent>
  );
}
