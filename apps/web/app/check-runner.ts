import {
  gradingCheckCriteria,
  gradingLimits,
  type CheckJobStatus,
} from '@elzero/shared';

// Browser HTML/CSS checks (ADR-T03). The learner's code runs only in a
// sandboxed iframe in their own browser: scripts allowed for the checker,
// no allow-same-origin (opaque origin, no access to this page or its
// cookies) and a CSP with no network. The result is unverified feedback and
// never a pass.
export const checkSandbox = 'allow-scripts';

export const checkCriteria = gradingCheckCriteria;
export type CheckCriterionId = (typeof checkCriteria)[number]['id'];
export type CheckResult = { id: CheckCriterionId; passed: boolean };

// A local run gives up well before the server's wall limit, so the job is
// reported as an error (pending, retryable) and never as failed.
export const checkTimeoutMs = Math.min(
  10_000,
  gradingLimits.job.wallSeconds * 1000,
);

export const contentBytes = (html: string, css: string) =>
  new TextEncoder().encode(html).length + new TextEncoder().encode(css).length;

// Runs inside the iframe after the learner's markup is parsed. It reads the
// DOM only and posts the per-criterion results to the parent.
const checkerScript = `(function () {
  function run() {
    var d = document, r = [];
    var title = d.querySelector('title');
    r.push({ id: 'has-title', passed: !!(title && title.textContent.trim()) });
    r.push({ id: 'has-h1', passed: d.querySelectorAll('h1').length === 1 });
    r.push({ id: 'html-lang', passed: !!(d.documentElement.getAttribute('lang') || '').trim() });
    var images = d.querySelectorAll('img'), alt = true;
    for (var i = 0; i < images.length; i++) if (!images[i].hasAttribute('alt')) alt = false;
    r.push({ id: 'img-alt', passed: alt });
    r.push({ id: 'semantic', passed: !!d.querySelector('header, nav, main, footer, section, article') });
    var rules = 0;
    for (var s = 0; s < d.styleSheets.length; s++) {
      try { rules += d.styleSheets[s].cssRules.length; } catch (e) {}
    }
    r.push({ id: 'has-css', passed: rules > 0 });
    parent.postMessage({ type: 'elzero-check', results: r }, '*');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();`;

// A meta refresh could navigate the frame away from the CSP. Tag names are
// never entity-decoded, so escaping every literal "<meta" means the parser
// cannot build any meta element from the markup, whatever its attributes
// (entities, quoted '>'). This needs no DOMParser, so it also runs in tests.
// Nested frames, objects and embeds are escaped the same way (an iframe
// srcdoc attribute is entity-decoded and could hold its own meta refresh).
// Nothing else in the markup can reach the network under the CSP below.
const blockedTag = /<(meta|iframe|frame|object|embed)(?=[\s/>]|$)/gi;

// One document builder for the check and the preview: the same CSP, apart
// from script-src, and the same escaping. Every fetch, image, font, frame
// and form target is 'none'; the learner's own scripts and inline handlers
// never run.
function sandboxDocument(
  html: string,
  css: string,
  scriptSrc: string,
  script: string | null,
) {
  const policy = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  const style = css.replace(/<\/style/gi, '<\\/style');
  return [
    '<!doctype html>',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    ...(script === null ? [] : [script]),
    `<style>${style}</style>`,
    html.replace(blockedTag, '&lt;$1'),
  ].join('\n');
}

// The srcdoc for one run. Only the nonce'd checker script may run.
export function checkDocument(html: string, css: string, nonce: string) {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Invalid nonce.');
  return sandboxDocument(
    html,
    css,
    `'nonce-${nonce}'`,
    `<script nonce="${nonce}">${checkerScript}</script>`,
  );
}

// The srcdoc of the live preview (#35): no script at all, so it posts no
// message and makes no request. It never grants XP, streak or progress.
export function previewDocument(html: string, css: string) {
  return sandboxDocument(html, css, "'none'", null);
}

export function newNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Accepts only the checker's message shape with known criteria ids.
export function readCheckMessage(data: unknown): CheckResult[] | null {
  if (!data || typeof data !== 'object') return null;
  const { type, results } = data as { type?: unknown; results?: unknown };
  if (type !== 'elzero-check' || !Array.isArray(results)) return null;
  if (results.length !== checkCriteria.length) return null;
  const ids = new Set<string>(checkCriteria.map((c) => c.id));
  const parsed: CheckResult[] = [];
  for (const item of results) {
    const { id, passed } = (item ?? {}) as { id?: unknown; passed?: unknown };
    if (typeof id !== 'string' || !ids.has(id) || typeof passed !== 'boolean')
      return null;
    parsed.push({ id: id as CheckCriterionId, passed });
  }
  return parsed;
}

export type CheckView =
  'idle' | 'running' | 'passed' | 'failed' | 'pending' | 'needs_review';

// What the learner sees for a job status. An error is pending and will be
// retried; it never shows as failed (AC-10).
export function checkView(status: CheckJobStatus): CheckView {
  switch (status) {
    case 'queued':
    case 'running':
      return 'running';
    case 'passed':
    case 'failed':
    case 'pending':
    case 'needs_review':
      return status;
  }
}

// Runs a server action and turns a rejection (offline, network error) into
// the given result, so a run always settles and never stays "Checking…".
export async function settleAction<T>(
  call: () => Promise<T>,
  offline: T,
): Promise<T> {
  try {
    return await call();
  } catch {
    return offline;
  }
}
