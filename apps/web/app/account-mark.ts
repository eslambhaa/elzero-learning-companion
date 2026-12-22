import { createHash } from 'node:crypto';
import { getSignedInUserId } from './supabase-server';

// The opaque mark of the account a lesson page was rendered for (#187). The
// page passes it to the client and the completion action compares it with the
// mark of whoever is signed in now, before any write. It is a plain hash of
// the user id, which the client already holds, so it hides nothing and is not
// a credential: it can only make the action refuse. Server-only.
const ACCOUNT_MARK_PREFIX = 'elzero-lesson-account:';

export function accountMark(userId: string): string {
  return createHash('sha256')
    .update(ACCOUNT_MARK_PREFIX + userId)
    .digest('hex');
}

/** The mark of the user signed in now, or null when signed out. */
export async function currentAccountMark(): Promise<string | null> {
  const signedIn = await getSignedInUserId();
  return signedIn ? accountMark(signedIn) : null;
}
