'use server';
import { normalizeVerificationCode } from '@elzero/shared';
import { redirect } from 'next/navigation';

// Normalises the typed code and opens its result page, which does the
// lookup. An invalid code is answered here, without any lookup.
export async function verifyFormAction(
  _previous: 'invalid' | null,
  form: FormData,
): Promise<'invalid' | null> {
  const value = form.get('code');
  const code = normalizeVerificationCode(
    typeof value === 'string' ? value : '',
  );
  if (!code) return 'invalid';
  redirect(`/certificates/verify/${code}`);
}
