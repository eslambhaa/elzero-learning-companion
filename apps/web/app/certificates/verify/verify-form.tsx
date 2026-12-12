'use client';
import { useActionState, useId } from 'react';
import { Button } from '@elzero/ui';
import type { Locale } from '../../preferences';
import { certificateText } from '../../certificate/certificate-text';
import { verifyFormAction } from './actions';

export function VerifyForm({ locale }: { locale: Locale }) {
  const t = certificateText[locale].verify;
  const id = useId();
  const [state, action, pending] = useActionState(verifyFormAction, null);
  const invalid = state?.error === 'invalid';
  return (
    <form action={action} className="certificate-form" noValidate>
      <div className="field">
        <label htmlFor={`${id}-code`}>{t.codeLabel}</label>
        <input
          key={state?.attempt ?? 0}
          defaultValue={state?.value ?? ''}
          id={`${id}-code`}
          name="code"
          type="text"
          dir="ltr"
          className="mono"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={64}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
        />
        <p className="hint" id={`${id}-hint`}>
          {t.codeHint}
        </p>
        {invalid && (
          <p className="certificate-error" id={`${id}-error`} role="alert">
            {t.invalid}
          </p>
        )}
      </div>
      <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
        {t.check}
      </Button>
    </form>
  );
}
