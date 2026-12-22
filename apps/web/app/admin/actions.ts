'use server';

import {
  contentAdminActionSchema,
  contentAdminTargetSchema,
  contentImportMaxBytes,
  type ContentImportFieldErrors,
} from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  importContentDraft,
  removeContentVersion,
  transitionContentDraft,
  type AdminError,
} from '../api-client';

export type AdminActionState =
  AdminError | 'saved' | { fields: ContentImportFieldErrors } | null;

async function readUpload(
  field: 'inventory' | 'prerequisites',
  file: FormDataEntryValue | null,
  errors: ContentImportFieldErrors,
): Promise<unknown> {
  if (!(file instanceof File) || !file.name) {
    errors[field] = 'fileMissing';
    return;
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return JSON.parse(decoder.decode(await file.arrayBuffer())) as unknown;
  } catch {
    errors[field] = 'invalidJson';
  }
}

function optionalText(field: FormDataEntryValue | null) {
  return typeof field === 'string' ? field.trim() || null : field;
}

export async function importSnapshot(
  _previous: AdminActionState,
  form: FormData,
): Promise<AdminActionState> {
  const inventoryFile = form.get('inventory');
  const graphFile = form.get('prerequisites');
  const totalBytes =
    (inventoryFile instanceof File ? inventoryFile.size : 0) +
    (graphFile instanceof File ? graphFile.size : 0);
  if (totalBytes > contentImportMaxBytes) return 'tooLarge';

  const fields: ContentImportFieldErrors = {};
  const [inventory, prerequisites] = await Promise.all([
    readUpload('inventory', inventoryFile, fields),
    readUpload('prerequisites', graphFile, fields),
  ]);
  if (Object.keys(fields).length) return { fields };

  const result = await importContentDraft({
    label: form.get('label'),
    inventory,
    prerequisites,
    rights: {
      status: form.get('rights'),
      attribution: optionalText(form.get('attribution')),
      note: optionalText(form.get('note')),
    },
  });
  if (!result.ok)
    return result.fields ? { fields: result.fields } : result.error;
  redirect(`/admin?draft=${result.data.id}`);
}

export async function changeDraft(
  action: 'review' | 'publish',
  id: string,
  baselineId: string | null,
  baselineRevision: string | null,
  _previous: AdminActionState,
  form: FormData,
): Promise<AdminActionState> {
  const target = contentAdminTargetSchema.safeParse({ id });
  const comparison = contentAdminActionSchema.safeParse({
    baselineId,
    baselineRevision,
  });
  if (
    !target.success ||
    !comparison.success ||
    (action !== 'review' && action !== 'publish')
  ) {
    return 'invalid';
  }
  if (action === 'publish' && form.get('confirmed') !== 'yes') return 'invalid';
  const result = await transitionContentDraft(
    target.data.id,
    action,
    comparison.data,
  );
  if (!result.ok) return result.error;
  revalidatePath('/admin');
  return 'saved';
}

// Withdraw a publication (publisher) or discard a never-published draft
// (editor). Both need the ticked confirmation. A discarded draft leaves the
// list, so the page goes back to /admin.
export async function removeContent(
  action: 'withdraw' | 'discard',
  id: string,
  _previous: AdminActionState,
  form: FormData,
): Promise<AdminActionState> {
  const target = contentAdminTargetSchema.safeParse({ id });
  if (!target.success || (action !== 'withdraw' && action !== 'discard')) {
    return 'invalid';
  }
  if (form.get('confirmed') !== 'yes') return 'invalid';
  const result = await removeContentVersion(target.data.id, action);
  if (!result.ok) return result.error;
  revalidatePath('/admin');
  if (action === 'discard') redirect('/admin');
  return 'saved';
}
