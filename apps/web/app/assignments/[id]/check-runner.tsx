'use client';
import React from 'react';
import { Banner, Button, Card, StatusBadge } from '@elzero/ui';
import { gradingLimits } from '@elzero/shared';
import type {
  CheckError,
  CheckResult as ApiCheckResult,
} from '../../api-client';
import {
  checkCriteria,
  checkDocument,
  checkSandbox,
  checkTimeoutMs,
  checkView,
  contentBytes,
  newNonce,
  readCheckMessage,
  settleAction,
  type CheckResult,
  type CheckView,
} from '../../check-runner';
import type { Locale } from '../../preferences';

// The server actions in ./actions, passed down by the page.
export type CheckActions = {
  start: (input: unknown) => Promise<ApiCheckResult>;
  report: (id: unknown, report: unknown) => Promise<ApiCheckResult>;
};

const text = {
  en: {
    title: 'Automated check',
    notice:
      'The check runs only in your browser. Its result is unverified feedback, not a pass, and it never unlocks a stage.',
    html: 'HTML',
    css: 'CSS',
    run: 'Run check',
    retry: 'Retry check',
    results: 'Check results',
    met: 'Met',
    notMet: 'Not met',
    unverified: 'Unverified, not a pass',
    view: {
      idle: 'Not checked yet',
      running: 'Checking…',
      passed: 'All checks met',
      failed: 'Some checks not met',
      pending: 'Pending, will retry',
      needs_review: 'Sent for manual review',
    },
    pendingHelp:
      'The check could not finish. This is not a fail. Run it again when you are ready.',
    reviewHelp:
      'The check could not finish after several tries. A reviewer will look at your submission.',
    errors: {
      conflict: `A check is already running for this assignment. Try again in ${gradingLimits.job.wallSeconds} seconds.`,
      rateLimited: 'Too many checks for now. Try again later.',
      tooLarge: 'Your code is over the 1 MB check limit.',
      notFound: 'This submission was not found.',
      unauthenticated: 'Sign in to run checks.',
      invalid: 'The check request was not valid.',
      unavailable:
        'Could not reach the check service. Check your connection, then try again.',
      failed: 'Something went wrong. Try again.',
    },
    noSubmission: 'Submit this assignment first, then open its check.',
    frame: 'Check sandbox',
  },
  ar: {
    title: 'الفحص التلقائي',
    notice:
      'يعمل الفحص في متصفحك فقط. نتيجته ملاحظات غير موثّقة وليست نجاحًا، ولا تفتح أي مرحلة.',
    html: 'HTML',
    css: 'CSS',
    run: 'تشغيل الفحص',
    retry: 'إعادة الفحص',
    results: 'نتائج الفحص',
    met: 'متحقق',
    notMet: 'غير متحقق',
    unverified: 'غير موثّق، وليس نجاحًا',
    view: {
      idle: 'لم يُفحص بعد',
      running: 'جارٍ الفحص…',
      passed: 'تحققت كل الشروط',
      failed: 'بعض الشروط لم تتحقق',
      pending: 'معلّق، ستُعاد المحاولة',
      needs_review: 'أُرسل للمراجعة اليدوية',
    },
    pendingHelp:
      'تعذّر إكمال الفحص. هذا ليس رسوبًا. أعد تشغيله عندما تكون جاهزًا.',
    reviewHelp:
      'تعذّر إكمال الفحص بعد عدة محاولات. سيراجع أحد المراجعين تسليمك.',
    errors: {
      conflict: `يوجد فحص قيد التشغيل لهذا التكليف بالفعل. حاول مرة أخرى بعد ${gradingLimits.job.wallSeconds} ثانية.`,
      rateLimited: 'عدد الفحوص كبير الآن. حاول لاحقًا.',
      tooLarge: 'حجم الكود أكبر من حد الفحص (1 ميجابايت).',
      notFound: 'لم يُعثر على هذا التسليم.',
      unauthenticated: 'سجّل الدخول لتشغيل الفحص.',
      invalid: 'طلب الفحص غير صالح.',
      unavailable:
        'تعذّر الوصول إلى خدمة الفحص. تحقّق من اتصالك ثم حاول مرة أخرى.',
      failed: 'حدث خطأ ما. حاول مرة أخرى.',
    },
    noSubmission: 'سلّم هذا التكليف أولًا، ثم افتح الفحص الخاص به.',
    frame: 'بيئة الفحص المعزولة',
  },
};

// A finished check is never shown in a pass (success) style: it is
// unverified feedback.
const tones: Record<CheckView, 'neutral' | 'info'> = {
  idle: 'neutral',
  running: 'info',
  passed: 'neutral',
  failed: 'neutral',
  pending: 'info',
  needs_review: 'info',
};

export function CheckRunner({
  locale,
  submissionId,
  actions,
}: {
  locale: Locale;
  submissionId: string | null;
  actions: CheckActions;
}) {
  const t = text[locale];
  const [html, setHtml] = React.useState('');
  const [css, setCss] = React.useState('');
  const [view, setView] = React.useState<CheckView>('idle');
  const [results, setResults] = React.useState<CheckResult[] | null>(null);
  const [error, setError] = React.useState<CheckError | null>(null);
  const [doc, setDoc] = React.useState<string | null>(null);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const runningJob = React.useRef<string | null>(null);
  // The job of the current run, once created. A request that fails after
  // creation leaves the run pending, so Retry reuses this job instead of
  // hitting the one-active-job rule.
  const jobId = React.useRef<string | null>(null);
  // A rejected action (offline, network error) settles like an unavailable
  // API: pending with Retry once a job exists, never stuck on Checking.
  const safe = React.useMemo(() => {
    const offline: ApiCheckResult = { ok: false, error: 'unavailable' };
    return {
      start: (input: unknown) =>
        settleAction(() => actions.start(input), offline),
      report: (id: string, report: unknown) =>
        settleAction(() => actions.report(id, report), offline),
    };
  }, [actions]);

  const settle = React.useCallback((result: ApiCheckResult) => {
    setDoc(null);
    runningJob.current = null;
    if (!result.ok) {
      setError(result.error);
      setView(jobId.current ? 'pending' : 'idle');
      return;
    }
    const next = checkView(result.data.job.status);
    // A final job is done; the next run creates a new one.
    jobId.current = next === 'pending' ? result.data.job.id : null;
    setView(next);
  }, []);

  // The run ends with the checker's message or the local timeout. A timeout
  // is reported as an error, which the server keeps retryable. A layout
  // effect listens before the frame can load and post.
  React.useLayoutEffect(() => {
    if (!doc) return;
    const id = runningJob.current;
    if (!id) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const found = readCheckMessage(event.data);
      if (!found || runningJob.current !== id) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      setResults(found);
      // The server replaces each label with its own catalog text.
      const criteria = found.map(({ id: key, passed }) => ({
        id: key,
        label: key,
        passed,
      }));
      void safe
        .report(id, {
          outcome: found.every((r) => r.passed) ? 'passed' : 'failed',
          criteria,
        })
        .then(settle);
    };
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      if (runningJob.current !== id) return;
      void safe.report(id, { outcome: 'error' }).then(settle);
    }, checkTimeoutMs);
    window.addEventListener('message', onMessage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [doc, safe, settle]);

  const run = async () => {
    if (!submissionId || view === 'running' || view === 'needs_review') return;
    setError(null);
    setResults(null);
    if (contentBytes(html, css) > gradingLimits.maxSubmissionBytes) {
      setError('tooLarge');
      return;
    }
    setView('running');
    // A pending job is retried; otherwise a new job is created.
    let id = jobId.current;
    let started: ApiCheckResult | null = null;
    if (id) {
      started = await safe.report(id, { outcome: 'running' });
      // Still running on the server (an earlier report was lost): close that
      // run as an error first, which keeps it retryable.
      if (!started.ok && started.error === 'conflict') {
        const closed = await safe.report(id, { outcome: 'error' });
        if (closed.ok && checkView(closed.data.job.status) !== 'pending')
          return settle(closed);
        started = closed.ok
          ? await safe.report(id, { outcome: 'running' })
          : null;
        // A final job cannot run again; start a new one below.
        if (!closed.ok) id = jobId.current = null;
      }
    }
    if (!id) {
      const created = await safe.start({
        submissionId,
        contentBytes: contentBytes(html, css),
      });
      if (!created.ok) return settle(created);
      id = jobId.current = created.data.job.id;
      started = await safe.report(id, { outcome: 'running' });
    }
    if (!started) return settle({ ok: false, error: 'failed' });
    if (!started.ok) return settle(started);
    runningJob.current = id;
    setDoc(checkDocument(html, css, newNonce()));
  };

  if (!submissionId)
    return (
      <Card className="check-runner">
        <h2>{t.title}</h2>
        <p role="status">{t.noSubmission}</p>
      </Card>
    );

  const running = view === 'running';
  return (
    <Card className="check-runner" aria-busy={running}>
      <div className="check-runner-head">
        <h2>{t.title}</h2>
        <div role="status" aria-live="polite" aria-atomic="true">
          <StatusBadge tone={tones[view]}>
            {view === 'passed' || view === 'failed'
              ? `${t.view[view]} · ${t.unverified}`
              : t.view[view]}
          </StatusBadge>
        </div>
      </div>
      <Banner tone="info">{t.notice}</Banner>
      <div className="check-runner-inputs">
        <label>
          <span>{t.html}</span>
          <textarea
            dir="ltr"
            spellCheck={false}
            value={html}
            onChange={(e) => setHtml(e.target.value)}
            readOnly={running}
          />
        </label>
        <label>
          <span>{t.css}</span>
          <textarea
            dir="ltr"
            spellCheck={false}
            value={css}
            onChange={(e) => setCss(e.target.value)}
            readOnly={running}
          />
        </label>
      </div>
      <div className="check-runner-controls">
        <Button
          type="button"
          onClick={() => void run()}
          aria-disabled={running || view === 'needs_review'}
        >
          {view === 'pending' ? t.retry : t.run}
        </Button>
      </div>
      <div aria-live="polite">
        {error && <p className="check-runner-error">{t.errors[error]}</p>}
        {view === 'pending' && <p>{t.pendingHelp}</p>}
        {view === 'needs_review' && <p>{t.reviewHelp}</p>}
        {results && (view === 'passed' || view === 'failed') && (
          <section aria-label={t.results}>
            <ul className="check-runner-results">
              {results.map(({ id, passed }) => {
                const criterion = checkCriteria.find((c) => c.id === id);
                return (
                  <li key={id}>
                    <span>{criterion ? criterion[locale] : id}</span>
                    <StatusBadge tone={passed ? 'success' : 'warning'}>
                      {passed ? t.met : t.notMet}
                    </StatusBadge>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
      {doc && (
        <iframe
          ref={frame}
          className="check-runner-frame"
          title={t.frame}
          sandbox={checkSandbox}
          srcDoc={doc}
          referrerPolicy="no-referrer"
          hidden
        />
      )}
    </Card>
  );
}
