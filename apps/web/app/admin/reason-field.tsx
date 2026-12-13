'use client';

import { adminReasonMaxLength } from '@elzero/shared';
import type { KeyboardEvent, Ref } from 'react';
import type { Locale } from '../preferences';
import { adminActionsCopy } from './actions-copy';

// Counted as the shared adminReasonSchema counts: code points after NFC and
// trimming.
export const reasonLength = (value: string) =>
  [...value.normalize('NFC').trim()].length;
// maxLength counts UTF-16 units, so it allows two per code point and the
// counter and the schema decide.
const reasonMaxLength = 2 * adminReasonMaxLength;
// A reason is one line: Enter adds no line break.
const oneLine = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing)
    event.preventDefault();
};

// The required reason of a confirmation dialog (#37, 37c), as on
// /admin/roles: a one-line textarea with its hint, a live counter of the
// characters left and an error linked through aria-describedby. The value
// is kept on every error.
export function ReasonField({
  id,
  locale,
  value,
  onChange,
  invalid,
  inputRef,
}: {
  id: string;
  locale: Locale;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
}) {
  const f = adminActionsCopy[locale].form;
  const count = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en');
  const left = adminReasonMaxLength - reasonLength(value);
  const counter =
    left >= 0
      ? `${f.charactersRemaining} ${count.format(left)}`
      : `${f.charactersOver} ${count.format(-left)}`;
  const describedBy = [
    `${id}-hint`,
    `${id}-count`,
    invalid ? `${id}-error` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field admin-form">
      <label htmlFor={id}>{f.reasonLabel}</label>
      <textarea
        ref={inputRef}
        id={id}
        name="reason"
        dir="auto"
        rows={3}
        maxLength={reasonMaxLength}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={oneLine}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-autofocus
      />
      <p className="hint" id={`${id}-hint`}>
        {f.reasonHint} {f.reasonOneLine}
      </p>
      <p className="hint" id={`${id}-count`}>
        {counter}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {left <= 50 ? counter : ''}
      </p>
      {invalid && (
        <p className="admin-field-error" id={`${id}-error`} role="alert">
          {f.reasonInvalid}
        </p>
      )}
    </div>
  );
}
