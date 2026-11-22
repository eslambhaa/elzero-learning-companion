'use server';

import {
  contentAdminActionSchema,
  contentAdminTargetSchema,
  contentImportMaxBytes,
} from '@elzero/shared';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  importContentDraft,
  transitionContentDraft,
  type AdminError,
} from '../api-client';

export type AdminActionState = AdminError | 'saved' | null;

export async function importSnapshot(
  _previous: AdminActionState,
  form: FormData,
): Promise<AdminActionState> {
  const inventory = form.get('inventory');
  const prerequisites = form.get('prerequisites');
  if (!(inventory instanceof File) || !(prerequisites instanceof File)) {
    return 'invalid';
  }
  if (inventory.size + prerequisites.size > contentImportMaxBytes) {
    return 'tooLarge';
  }
  let input;
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    input = {
      label: form.get('label'),
      inventory: JSON.parse(
        decoder.decode(await inventory.arrayBuffer()),
      ) as unknown,
      prerequisites: JSON.parse(
        decoder.decode(await prerequisites.arrayBuffer()),
      ) as unknown,
      rights: {
        status: form.get('rights'),
        attribution: form.get('attribution') || null,
        note: form.get('note') || null,
      },
    };
  } catch {
    return 'invalid';
  }
  const result = await importContentDraft(input);
  if (!result.ok) return result.error;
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
