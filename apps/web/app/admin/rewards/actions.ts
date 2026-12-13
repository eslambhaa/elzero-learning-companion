'use server';

import {
  adminXpQuerySchema,
  xpReversalBodySchema,
  type AdminXpResponse,
  type XpReversalResponse,
} from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import {
  getLearnerXp,
  reverseXp,
  type AdminActionResult,
} from '../../api-client';

// The API decides the admin from the session token and the database checks
// every rule again (admin, learner, entry, reason); these only forward what
// the admin asked for. The user ID stays out of every URL of the site.
export async function lookupXpAction(
  userId: unknown,
): Promise<AdminActionResult<AdminXpResponse>> {
  const parsed = adminXpQuerySchema.safeParse({ userId });
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  return getLearnerXp(parsed.data.userId);
}

export async function reverseXpAction(
  body: unknown,
): Promise<AdminActionResult<XpReversalResponse>> {
  const parsed = xpReversalBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  const result = await reverseXp(parsed.data);
  if (result.ok) revalidatePath('/admin/audit');
  return result;
}
