import type { CertificateMeResponse, CertificateShare } from '@elzero/shared';
import type { CertificateShareErrorKey } from './certificate-text';

// The address of the learner's public share link (#128, 36c). With a bare
// http(s) origin (no path, query, fragment or credentials) it is absolute,
// otherwise the path alone. It is built from the share code only, never from
// the verification code.
export function certificateShareAddress(
  origin: string | null,
  shareCode: string,
): string {
  const path = `/certificates/share/${shareCode}`;
  if (!origin) return path;
  try {
    const url = new URL(origin);
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === origin &&
      url.username === '' &&
      url.password === ''
    )
      return `${url.origin}${path}`;
  } catch {
    // Not a URL: the path is still a working link.
  }
  return path;
}

// A share change the learner made on /certificate, tied to the /me the page
// showed when the change came back.
export type LocalShare = {
  me: CertificateMeResponse | null;
  share: CertificateShare;
};

// The share state the card shows: undefined means no card. A change made on
// the page wins while the page still shows the /me it was made over; a fresh
// /me (router.refresh() after issuing, or a later render from the server)
// replaces it, so an eligible page that becomes issued shows the card at
// once.
export function shownShare(
  me: CertificateMeResponse | null,
  local: LocalShare | null,
): CertificateShare | undefined {
  if (local && local.me === me) return local.share;
  return me?.state === 'issued' ? me.share : undefined;
}

// Whether an answer to a share change still belongs on the page (#176): only
// while the page shows an issued /me for the certificate the request was sent
// for. Another account or certificate shown in place (an in-place
// router.refresh() while the request was in flight) gets nothing.
export function answerApplies(
  sentCode: unknown,
  me: CertificateMeResponse | null,
): boolean {
  return (
    typeof sentCode === 'string' &&
    me?.state === 'issued' &&
    me.certificate.verificationCode === sentCode
  );
}

// A share error the card shows, tied to the /me the page showed when it came
// back (round 6). `refresh` marks a kind the view answers with
// router.refresh(): a stale page, a changed link, no certificate, or a lost
// answer ('unknown'). #176: a lost answer also records what the learner asked
// for (`intent`) and the share code the page showed when the request was sent
// (or null), so a fresh /me can tell whether the change landed.
export type LocalShareError = {
  me: CertificateMeResponse | null;
  kind: CertificateShareErrorKey;
  refresh: boolean;
  intent?: 'on' | 'off';
  shareCode?: string | null;
};

// The share error the card shows, or null. A refresh kind stays while the
// page still shows the /me it came back over (the refresh is pending) and
// goes once fresh server data arrives. Every other kind stays until the next
// change.
// #176: a lost answer ('unknown' with an intent) stays until a newer /me
// shows the outcome. A newer /me that is not issued or names another
// certificate drops it; one that still shows the old state turns it into
// 'unknown_unconfirmed' (the change may still land).
export function shownShareError(
  me: CertificateMeResponse | null,
  local: LocalShareError | null,
): CertificateShareErrorKey | null {
  if (!local) return null;
  if (local.kind === 'unknown' && local.intent) {
    if (local.me === me) return 'unknown';
    const sent =
      local.me?.state === 'issued'
        ? local.me.certificate.verificationCode
        : null;
    if (!answerApplies(sent, me) || me?.state !== 'issued') return null;
    const now = me.share;
    const landed =
      local.intent === 'on'
        ? now?.enabled === true
        : now?.enabled !== true || now.shareCode !== local.shareCode;
    return landed ? null : 'unknown_unconfirmed';
  }
  return local.refresh && local.me !== me ? null : local.kind;
}

// The switch cannot be used for a revoked certificate whose link is off: it
// cannot be turned on again. After a change that leaves it so, keyboard focus
// moves to the card's note that says why, not to the page body.
export const shareSwitchDisabled = (
  active: boolean,
  share: CertificateShare | undefined,
) => !active && share?.enabled !== true;
