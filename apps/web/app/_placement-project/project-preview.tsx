'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@elzero/ui';
import { newNonce } from '../check-runner';
import type { Locale } from '../preferences';
import { projectText } from './project-copy';
import { isPage, type ProjectFile } from './project-files';
import {
  linkedPage,
  projectDocument,
  projectSandbox,
  runsScript,
} from './project-frame';
import { buildReact, isReactProject } from './project-react';

const widths = [1200, 768, 375] as const;
const redrawAfterMs = 500;

// One page of the project as a browser shows it, at the width of a computer,
// a tablet or a phone, made smaller to fit. A link opens the project's file
// of that name. A project with a script waits for the button: a script that
// never ends would take this page with it.
export function ProjectPreview({
  locale,
  files,
  page,
  onPage,
}: {
  locale: Locale;
  files: readonly ProjectFile[];
  page: string;
  onPage: (page: string) => void;
}) {
  const t = projectText[locale];
  const id = useId();
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<(typeof widths)[number]>(1200);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [drawn, setDrawn] = useState<readonly ProjectFile[] | null>(null);
  const [doc, setDoc] = useState<{ key: string; html: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // What went wrong in a React project, which would leave the page empty.
  const [problem, setProblem] = useState<string | null>(null);
  const manual = runsScript(files);
  const pages = files.filter((file) => isPage(file.name)).map((f) => f.name);

  useEffect(() => {
    if (manual) return;
    const timer = window.setTimeout(
      () => setDrawn(files),
      drawn ? redrawAfterMs : 0,
    );
    return () => window.clearTimeout(timer);
  }, [files, manual]);
  // A new document for every change of files, page or width, so nothing of
  // the last one stays.
  useEffect(() => {
    const nonce = newNonce();
    setProblem(null);
    if (!drawn || !isReactProject(drawn)) {
      setDoc(
        drawn
          ? { key: nonce, html: projectDocument(drawn, page, nonce) }
          : null,
      );
      return;
    }
    let current = true;
    buildReact(drawn).then(
      (react) =>
        current &&
        setDoc({
          key: nonce,
          html: projectDocument(drawn, page, nonce, react),
        }),
      () => current && setProblem(t.notLoaded),
    );
    return () => {
      current = false;
    };
  }, [drawn, page]);
  useEffect(() => setMissing(null), [page]);
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const watch = new ResizeObserver(() =>
      setRoom({ width: box.clientWidth, height: box.clientHeight }),
    );
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const outer = frame.current?.contentWindow;
      if (!outer || event.source !== outer[0]) return;
      const data = (event.data ?? {}) as Record<string, unknown>;
      if (data.type === 'elzero-project-error') {
        // The first one: the others often follow from it.
        setProblem((first) => first ?? String(data.message).slice(0, 400));
        return;
      }
      if (data.type !== 'elzero-project-open') return;
      const href = typeof data.href === 'string' ? data.href : '';
      const to = linkedPage(href, pages);
      if (to) onPage(to);
      setMissing(to ? null : href.slice(0, 80));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });

  const empty = !(drawn ?? files).find((f) => f.name === page)?.text.trim();
  const scale = room.width > 0 ? Math.min(1, room.width / width) : 1;
  return (
    <section className="project-preview" aria-labelledby={`${id}-title`}>
      <div className="project-preview-bar">
        <h3 id={`${id}-title`}>{t.preview}</h3>
        <label>
          {t.page}{' '}
          <select
            dir="ltr"
            value={page}
            onChange={(event) => onPage(event.target.value)}
          >
            {pages.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <div role="group" aria-label={t.width} className="project-widths">
          {widths.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === width}
              onClick={() => setWidth(value)}
            >
              {t.widths[value]} <bdi dir="ltr">{value}px</bdi>
            </button>
          ))}
        </div>
      </div>
      {manual && (
        <div className="project-preview-run">
          <Button
            type="button"
            variant="outlined"
            onClick={() => setDrawn([...files])}
          >
            {drawn ? t.runAgain : t.run}
          </Button>
          <p>{t.runNote}</p>
        </div>
      )}
      {problem !== null && (
        <p className="placement-error" role="alert">
          {t.problem} <bdi dir="auto">{problem}</bdi>
        </p>
      )}
      <div className="project-preview-stage" ref={stage} dir="ltr">
        {doc && !empty ? (
          <iframe
            key={doc.key}
            ref={frame}
            title={t.previewOf(page)}
            sandbox={projectSandbox(drawn ?? files)}
            srcDoc={doc.html}
            referrerPolicy="no-referrer"
            style={{
              inlineSize: width,
              blockSize: room.height > 0 ? room.height / scale : undefined,
              transform: `scale(${scale})`,
              marginInlineStart: Math.max(0, (room.width - width * scale) / 2),
            }}
          />
        ) : (
          empty && <p dir="auto">{t.previewEmpty(page)}</p>
        )}
      </div>
      <p className="project-preview-note" role="status">
        {missing === null ? t.previewNote : t.missing(missing)}
      </p>
    </section>
  );
}
