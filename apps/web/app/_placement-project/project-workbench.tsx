'use client';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH } from '@elzero/shared';
import { CodeEditorField } from '../assignments/[id]/code-editor';
import { countNumber } from '../_placement-practical/practical-copy';
import type { Locale } from '../preferences';
import { projectText } from './project-copy';
import {
  isPage,
  joinFiles,
  projectLanguage,
  splitFiles,
} from './project-files';
import { ProjectPreview } from './project-preview';

// The learner's side of a placement project: one tab per file over the code
// field of the assignments, and the preview. The answer stays one text
// (project-files.ts), so the form around it keeps, sends and restores it as
// it does any other practical answer.
export function ProjectWorkbench({
  locale,
  names,
  answer,
  onAnswer,
}: {
  locale: Locale;
  names: readonly string[];
  answer: string;
  onAnswer: (answer: string) => void;
}) {
  const t = projectText[locale];
  const id = useId();
  const list = names.join(',');
  // One list for one text, so the preview draws again only when it changes.
  const files = useMemo(
    () => splitFiles(list.split(','), answer),
    [list, answer],
  );
  const [open, setOpen] = useState(names[0]!);
  const [page, setPage] = useState(names[0]!);

  const show = (name: string) => {
    setOpen(name);
    if (isPage(name)) setPage(name);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = names.indexOf(open);
    const to: Record<string, number | undefined> = {
      ArrowRight: (from + 1) % names.length,
      ArrowLeft: (from + names.length - 1) % names.length,
      Home: 0,
      End: names.length - 1,
    };
    const next = names[to[event.key] ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    show(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };
  const tooLong = answer.length > PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH;
  return (
    <div className="check-runner project-workbench">
      <div className="workbench-title">
        <h3 id={`${id}-title`}>{t.editor}</h3>
      </div>
      <div className="workbench-tabs" dir="ltr">
        <div role="tablist" aria-label={t.files} onKeyDown={onKeyDown}>
          {names.map((name) => (
            <button
              key={name}
              id={`${id}-tab-${name}`}
              className="workbench-tab"
              type="button"
              role="tab"
              aria-selected={name === open}
              aria-controls={`${id}-file-${name}`}
              tabIndex={name === open ? 0 : -1}
              onClick={() => show(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="workbench-files project-files" dir="ltr">
        {files.map(({ name, text }) => (
          <div
            key={name}
            id={`${id}-file-${name}`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${name}`}
            hidden={name !== open}
          >
            <CodeEditorField
              label={name}
              language={projectLanguage(name)}
              active={name === open}
              value={text}
              onChange={(value) =>
                onAnswer(
                  joinFiles(
                    files.map((file) =>
                      file.name === name ? { name, text: value } : file,
                    ),
                  ),
                )
              }
              onCaret={() => undefined}
              readOnly={false}
              describedBy={`${id}-hint`}
            />
          </div>
        ))}
      </div>
      <ProjectPreview locale={locale} files={files} page={page} onPage={show} />
      <div className="workbench-status project-status">
        <p id={`${id}-hint`}>{t.editorHint}</p>
        <p className={tooLong ? 'placement-error' : undefined}>
          <bdi>
            {t.count(
              countNumber(locale, answer.length),
              countNumber(locale, PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH),
            )}
          </bdi>
        </p>
        {tooLong && (
          <p className="placement-error" role="alert">
            {t.tooLong}
          </p>
        )}
      </div>
    </div>
  );
}
