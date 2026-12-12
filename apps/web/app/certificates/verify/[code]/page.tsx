import { normalizeVerificationCode } from '@elzero/shared';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyCertificate } from '../../../api-client';
import { certificateText } from '../../../certificate/certificate-text';
import { PageContent } from '../../../page-content';
import { getPreferences } from '../../../server-preferences';
import { verifyClientKey, verifyPageLimit } from '../verify-limit';
import { VerifyView, type VerifyResult } from '../verify-view';

// Public: no sign-in, never the visitor's session token, and the same page
// for everyone. The title carries no code; search engines and referrers get
// nothing.
export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${certificateText[locale].verify.metaTitle} | Elzero Learning Companion`,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}
export default async function VerifyCode({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: segment } = await params;
  let typed = '';
  try {
    typed = decodeURIComponent(segment);
  } catch {
    // A malformed escape cannot be a code.
  }
  const code = normalizeVerificationCode(typed);
  // The display form, upper case and Crockford look-alikes move to the
  // canonical address.
  if (code && code !== segment) redirect(`/certificates/verify/${code}`);
  const { locale } = await getPreferences();
  let result: VerifyResult = 'not_found';
  if (code) {
    // Only lookups count toward the per-visitor limit.
    const limit = verifyPageLimit.check(verifyClientKey(await headers()));
    result = 'ok' in limit ? await verifyCertificate(code) : 'rate_limited';
  }
  return (
    <PageContent page="certificateVerify">
      <VerifyView locale={locale} result={result} code={code ?? undefined} />
    </PageContent>
  );
}
