import { newNonce } from '../check-runner';
import {
  checkProject,
  type Criterion,
  type FrameResult,
  type FrameRun,
} from './project-checks';
import type { ProjectFile } from './project-files';
import { buildReact, isReactProject, type ReactBuild } from './project-react';
import { projectDocument, projectSandbox } from './project-frame';

// The closed frames of a check, opened out of sight and taken away again.
const frameTimeoutMs = 15_000;
const framesAtOnce = 4;
const screenHeight = 800;

function runFrame(
  host: HTMLElement,
  files: readonly ProjectFile[],
  { page, width, checks, server }: FrameRun,
  react?: ReactBuild,
): Promise<FrameResult[] | null> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', projectSandbox(files));
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.referrerPolicy = 'no-referrer';
    frame.style.cssText = `position:absolute;inset:0 auto auto 0;border:0;width:${width}px;height:${screenHeight}px`;
    const run = newNonce();
    let end = 0;
    const settle = (results: FrameResult[] | null) => {
      window.clearTimeout(end);
      window.removeEventListener('message', onMessage);
      frame.remove();
      resolve(results);
    };
    const onMessage = (event: MessageEvent) => {
      // The page is the only frame inside this one.
      if (!frame.contentWindow || event.source !== frame.contentWindow[0])
        return;
      const data = (event.data ?? {}) as Record<string, unknown>;
      if (data.type === 'elzero-project-ready') {
        (event.source as Window).postMessage(
          { type: 'elzero-project-task', do: 'check', run, checks },
          '*',
        );
      } else if (data.type === 'elzero-project' && data.run === run) {
        const results = data.results;
        settle(
          Array.isArray(results) &&
            results.length === checks.length &&
            results.every(
              (result, i) =>
                typeof result ===
                (checks[i]!.kind === 'html' ? 'string' : 'boolean'),
            )
            ? results
            : null,
        );
      }
    };
    window.addEventListener('message', onMessage);
    end = window.setTimeout(() => settle(null), frameTimeoutMs);
    frame.srcdoc = projectDocument(files, page, newNonce(), react, server);
    host.append(frame);
  });
}

/** Checks a project in this browser. */
export async function runProjectChecks(
  files: readonly ProjectFile[],
  rubric: readonly Criterion[],
) {
  const react = isReactProject(files) ? await buildReact(files) : undefined;
  const host = document.createElement('div');
  host.style.cssText =
    'position:fixed;inset:0 auto auto 0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none';
  document.body.append(host);
  const waiting: (() => void)[] = [];
  let open = 0;
  const frame = async (run: FrameRun) => {
    if (open >= framesAtOnce)
      await new Promise<void>((next) => waiting.push(next));
    open += 1;
    try {
      return await runFrame(host, files, run, react);
    } finally {
      open -= 1;
      waiting.shift()?.();
    }
  };
  try {
    return await checkProject(
      files,
      rubric,
      (html) => new DOMParser().parseFromString(html, 'text/html'),
      frame,
    );
  } finally {
    host.remove();
  }
}
