'use client';

import {
  contentImportMaxBytes,
  type ContentImportFieldErrors,
} from '@elzero/shared';
import { Button } from '@elzero/ui';
import Link from 'next/link';
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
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
  children?: ReactNode | ((fields: ContentImportFieldErrors) => ReactNode);
  locale: Locale;
  label: string;
}) {
  const t = adminCopy[locale];
  const [serverState, submit, pending] = useActionState(action, null);
  const [uploadTooLarge, setUploadTooLarge] = useState(false);
  const state = uploadTooLarge ? 'tooLarge' : serverState;
  const formRef = useRef<HTMLFormElement>(null);
  const fieldErrors = state && typeof state === 'object' ? state.fields : null;

  useEffect(() => {
    if (fieldErrors) {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    }
  }, [fieldErrors]);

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
    <form
      ref={formRef}
      action={submit}
      onSubmit={submitForm}
      className="admin-form"
    >
      <fieldset disabled={pending}>
        {typeof children === 'function'
          ? children(fieldErrors ?? {})
          : children}
        <Button type="submit" variant="filled">
          {pending ? t.pending : label}
        </Button>
      </fieldset>
      {state === 'saved' && <p role="status">{t.saved}</p>}
      {typeof state === 'string' && state !== 'saved' && (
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
