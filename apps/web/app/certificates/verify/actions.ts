'use server';
import { normalizeVerificationCode } from '@elzero/shared';
import { redirect } from 'next/navigation';

// The form's state after an invalid code: the typed text comes back, so the
// field keeps it (React resets a form after its action), and attempt
// remounts the field with it.
export type VerifyFormState = {
  error: 'invalid';
  value: string;
  attempt: number;
} | null;

// Normalises the typed code and opens its result page, which does the
// lookup. An invalid code is answered here, without any lookup.
export async function verifyFormAction(
  previous: VerifyFormState,
  form: FormData,
): Promise<VerifyFormState> {
  const value = form.get('code');
  const typed = typeof value === 'string' ? value : '';
  const code = normalizeVerificationCode(typed);
  if (!code)
    return {
      error: 'invalid',
      value: typed.slice(0, 64),
      attempt: (previous?.attempt ?? 0) + 1,
    };
  redirect(`/certificates/verify/${code}`);
}
