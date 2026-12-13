'use server';

import {
  adminCertificateQuerySchema,
  certificateRevocationBodySchema,
  type AdminCertificateResponse,
  type CertificateRevocationResponse,
} from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import {
  getCertificateForAdmin,
  revokeCertificate,
  type AdminActionResult,
} from '../../api-client';

// The API decides the admin from the session token and the database checks
// every rule again (admin, own certificate, reason); these only forward
// what the admin asked for. The user ID and the code stay out of every URL
// of the site.
export async function findCertificateAction(
  lookup: unknown,
): Promise<AdminActionResult<AdminCertificateResponse>> {
  const parsed = adminCertificateQuerySchema.safeParse(lookup);
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  return getCertificateForAdmin(parsed.data);
}

export async function revokeCertificateAction(
  body: unknown,
): Promise<AdminActionResult<CertificateRevocationResponse>> {
  const parsed = certificateRevocationBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: 'invalid_request' };
  const result = await revokeCertificate(parsed.data);
  if (result.ok) revalidatePath('/admin/audit');
  return result;
}
