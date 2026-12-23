'use server';

import {
  liftSuspensionSchema,
  moderationActionSchema,
  restoreEntrySchema,
} from '@elzero/shared';
import {
  liftSuspension,
  moderateReport,
  restoreEntry,
  type ModerationError,
} from '../../api-client';

// The API decides the moderator from the session token and the database
// checks every rule again (the moderator role, an open report, not about
// themselves, the reason); these only forward what the moderator chose.
// Each answers null on success or a key of the moderation copy's errors.
const errorOf = (
  result: { ok: true } | { ok: false; error: ModerationError },
) => (result.ok ? null : result.error);

export async function moderateAction(
  reportId: unknown,
  action: unknown,
  reason: unknown,
): Promise<ModerationError | null> {
  const body = moderationActionSchema.safeParse({ action, reason });
  if (!body.success || typeof reportId !== 'string') return 'invalid_request';
  return errorOf(
    await moderateReport(reportId, body.data.action, body.data.reason),
  );
}

export async function restoreEntryAction(
  entryId: unknown,
  reason: unknown,
): Promise<ModerationError | null> {
  const body = restoreEntrySchema.safeParse({ reason });
  if (!body.success || typeof entryId !== 'string') return 'invalid_request';
  return errorOf(await restoreEntry(entryId, body.data.reason));
}

export async function liftSuspensionAction(
  alias: unknown,
  reason: unknown,
): Promise<ModerationError | null> {
  const body = liftSuspensionSchema.safeParse({ alias, reason });
  if (!body.success) return 'invalid_request';
  return errorOf(await liftSuspension(body.data.alias, body.data.reason));
}
