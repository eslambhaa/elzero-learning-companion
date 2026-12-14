'use client';

import type { ContentImportFieldErrors } from '@elzero/shared';
import { AppIcon, Card } from '@elzero/ui';
import type { ReactNode } from 'react';
import type { Locale } from '../preferences';
import { AdminActionForm } from './action-form';
import { importSnapshot } from './actions';
import { adminCopy } from './copy';

type FieldName = keyof ContentImportFieldErrors;

function ImportField({
  name,
  label,
  error,
  hint,
  children,
}: {
  name: FieldName;
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    id: string;
    name: FieldName;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
}) {
  const id = `import-${name}`;
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        name,
        'aria-invalid': error ? true : undefined,
        'aria-describedby':
          [hint, error && errorId].filter(Boolean).join(' ') || undefined,
      })}
      {error && (
        <p className="admin-field-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

export function ImportForm({ locale }: { locale: Locale }) {
  const t = adminCopy[locale];
  const uploadHint = 'snapshot-upload-hint';
  return (
    <Card
      className="admin-card admin-import"
      aria-labelledby="admin-import-title"
    >
      <div className="admin-card-head">
        <AppIcon name="roadmap" />
        <h2 id="admin-import-title">{t.importTitle}</h2>
      </div>
      <p id={uploadHint}>{t.importHint}</p>
      <AdminActionForm
        action={importSnapshot}
        locale={locale}
        label={t.importButton}
      >
        {(fields) => {
          const errorFor = (name: FieldName) => {
            const issue = fields[name];
            return issue ? t.fieldErrors[issue] : undefined;
          };
          return (
            <>
              <ImportField
                name="label"
                label={t.label}
                error={errorFor('label')}
              >
                {(props) => (
                  <input {...props} dir="auto" required maxLength={100} />
                )}
              </ImportField>
              <div className="admin-fields">
                {(['inventory', 'prerequisites'] as const).map((name) => (
                  <ImportField
                    key={name}
                    name={name}
                    label={t[name]}
                    hint={uploadHint}
                    error={errorFor(name)}
                  >
                    {(props) => (
                      <input
                        {...props}
                        type="file"
                        accept=".json,application/json"
                        required
                      />
                    )}
                  </ImportField>
                ))}
              </div>
              <ImportField
                name="rights"
                label={t.rights}
                error={errorFor('rights')}
              >
                {(props) => (
                  <select {...props} required>
                    <option value="unknown">{t.rightsUnknown}</option>
                    <option value="documented">{t.rightsDocumented}</option>
                  </select>
                )}
              </ImportField>
              <div className="admin-fields">
                <ImportField
                  name="attribution"
                  label={t.attribution}
                  error={errorFor('attribution')}
                >
                  {(props) => <input {...props} dir="auto" maxLength={2000} />}
                </ImportField>
                <ImportField
                  name="note"
                  label={t.rightsNote}
                  error={errorFor('note')}
                >
                  {(props) => (
                    <textarea {...props} dir="auto" rows={2} maxLength={2000} />
                  )}
                </ImportField>
              </div>
            </>
          );
        }}
      </AdminActionForm>
    </Card>
  );
}
