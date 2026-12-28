import type { Page } from '@playwright/test';

// One JavaScript or React run, as the assignment page does it: a sandboxed
// srcdoc frame that says it is ready, gets the run by postMessage and posts
// one answer.
export function runInFrame(
  page: Page,
  srcdoc: string,
  sandbox: string,
  message: object,
): Promise<unknown> {
  return page.evaluate(
    (run) =>
      new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', run.sandbox!);
        window.addEventListener('message', function onMessage(event) {
          if (event.source !== frame.contentWindow) return;
          if (event.data?.type === 'elzero-js-ready') {
            frame.contentWindow!.postMessage(JSON.parse(run.message!), '*');
            return;
          }
          window.removeEventListener('message', onMessage);
          frame.remove();
          resolve(event.data);
        });
        frame.srcdoc = run.srcdoc!;
        document.body.append(frame);
      }),
    { srcdoc, sandbox, message: JSON.stringify(message) } as Record<
      string,
      string
    >,
  );
}
