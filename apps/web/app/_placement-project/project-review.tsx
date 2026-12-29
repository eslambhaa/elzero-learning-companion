'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@elzero/ui';
import { AnswerText } from '../admin/reviews/placement/answer-text';
import type { Locale } from '../preferences';
import type { Criterion, Outcome } from './project-checks';
import { projectText } from './project-copy';
import { splitFiles } from './project-files';
import { runsScript } from './project-frame';
import { ProjectPreview } from './project-preview';
import { runProjectChecks } from './run-project-checks';

export type ProjectOutcomes = Record<string, Outcome>;
type State = 'waiting' | 'running' | 'failed' | { met: number; total: number };

// The reviewer's side of a placement project: the files as text, the pages in
// the preview, and the checks. HTML and CSS are checked on arrival, since the
// learner's scripts are blocked there. A project with a script runs only when
// the reviewer asks for it.
export function ProjectReview({
  locale,
  names,
  answer,
  rubric,
  onChecked,
}: {
  locale: Locale;
  names: readonly string[];
  answer: string;
  rubric: readonly Criterion[];
  onChecked: (outcomes: ProjectOutcomes) => void;
}) {
  const t = projectText[locale];
  const id = useId();
  const [files] = useState(() => splitFiles(names, answer));
  const [page, setPage] = useState(names[0]!);
  const [state, setState] = useState<State>('waiting');
  const started = useRef(false);
  const manual = runsScript(files);
  const checkable = rubric.some((criterion) => criterion.checks?.length);

  async function check() {
    setState('running');
    try {
      const outcomes = await runProjectChecks(files, rubric);
      const found = Object.values(outcomes);
      if (found.every((outcome) => outcome === 'unknown')) {
        setState('failed');
        return;
      }
      setState({
        met: found.filter((outcome) => outcome === 'met').length,
        total: found.length,
      });
      onChecked(outcomes);
    } catch {
      setState('failed');
    }
  }
  useEffect(() => {
    if (manual || !checkable || started.current) return;
    started.current = true;
    void check();
  }, []);

  const n = (value: number) =>
    new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en').format(value);
  return (
    <div className="project-review">
      <div className="project-review-files">
        {files.map(({ name, text }, i) => (
          <details key={name}>
            <summary id={`${id}-${i}`}>
              <bdi dir="ltr">{name}</bdi>
            </summary>
            <AnswerText answer={text} labelledBy={`${id}-${i}`} />
          </details>
        ))}
      </div>
      <ProjectPreview
        locale={locale}
        files={files}
        page={page}
        onPage={setPage}
      />
      {checkable && (
        <div className="project-review-checks">
          {manual && (
            <>
              <p className="hint">{t.checks.runNote}</p>
              <Button
                type="button"
                variant="outlined"
                disabled={state === 'running'}
                onClick={() => void check()}
              >
                {t.checks.run}
              </Button>
            </>
          )}
          <p role="status">
            {typeof state === 'string'
              ? t.checks[state]
              : t.checks.done(n(state.met), n(state.total))}
          </p>
        </div>
      )}
    </div>
  );
}
