'use client';

import { contentImportMaxBytes } from '@elzero/shared';
import Link from 'next/link';
import {
  startTransition,
  useActionState,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { Locale } from '../preferences';
import type { AdminActionState } from './actions';
import { adminCopy } from './copy';

export function AdminActionForm({
  action,
  children,
  locale,
  label,
}: {
  action: (
    previous: AdminActionState,
    form: FormData,
  ) => Promise<AdminActionState>;
  children?: ReactNode;
  locale: Locale;
  label: string;
}) {
  const t = adminCopy[locale];
  const [serverState, submit, pending] = useActionState(action, null);
  const [uploadTooLarge, setUploadTooLarge] = useState(false);
  const state = uploadTooLarge ? 'tooLarge' : serverState;

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const bytes = form
      .getAll('inventory')
      .concat(form.getAll('prerequisites'))
      .reduce(
        (total, field) => total + (field instanceof File ? field.size : 0),
        0,
      );
    setUploadTooLarge(bytes > contentImportMaxBytes);
    if (bytes <= contentImportMaxBytes) {
      startTransition(() => submit(form));
    }
  }

  return (
    <form action={submit} onSubmit={submitForm} className="admin-form">
      <fieldset disabled={pending}>
        {children}
        <button className="button" type="submit">
          {pending ? t.pending : label}
        </button>
      </fieldset>
      {state === 'saved' && <p role="status">{t.saved}</p>}
      {state && state !== 'saved' && (
        <p className="alert" role="alert">
          {t.errors[state]}{' '}
          {state === 'unauthenticated' && (
            <Link href="/login?next=/admin">{t.signIn}</Link>
          )}
          {state === 'conflict' && <a href="">{t.reload}</a>}
        </p>
      )}
    </form>
  );
}
