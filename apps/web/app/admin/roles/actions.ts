'use server';

import { roleChangeBodySchema } from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import { changeRole } from '../../api-client';
import type { RoleChangeResult } from './roles-view';

// The API decides the admin from the session token and checks every rule
// again (admin, own roles, target, reason); this only forwards the change
// the admin confirmed.
export async function changeRoleAction(
  change: unknown,
): Promise<RoleChangeResult> {
  const parsed = roleChangeBodySchema.safeParse(change);
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  const result = await changeRole(parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath('/admin/roles');
  revalidatePath('/admin/audit');
  return { ok: true, outcome: result.data.outcome };
}
