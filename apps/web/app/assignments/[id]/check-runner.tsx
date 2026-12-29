'use client';
import React from 'react';
import { Banner, Button, Card, StatusBadge } from '@elzero/ui';
import {
  checksFor,
  formatFor,
  hasPage,
  gradingLimits,
  wroteCode,
  type CodeDraft as ServerDraft,
  type StoredCheckCriterion,
} from '@elzero/shared';
import type {
  CheckError,
  CheckResult as ApiCheckResult,
} from '../../api-client';
import {
  checkDocument,
  checkRows,
  checkSandbox,
  checkTimeoutMs,
  checkView,
  contentBytes,
  newNonce,
  previewDocument,
  readCheckMessage,
  settleAction,
  type CheckResult,
  type CheckView,
} from '../../check-runner';
import {
  browserStorage,
  codeDraftKey,
  codeDraftLoadedRef,
  codeEditorText,
  createDraftWriter,
  draftSaveDelayMs,
  draftStatusText,
  initialDraftStatus,
  newDraftOwner,
  previewDelayMs,
  previewState,
  readCodeDraft,
  rebaseOwnCodeDraft,
  removeOwnCodeDraft,
  writeOwnCodeDraft,
  type DraftStatus,
} from '../../code-editor';
import {
  codeDraftHasContent,
  codeDraftKeepLocal,
  codeDraftRestore,
  codeDraftClearLocal,
  codeDraftStartBase,
  codeDraftStartCopy,
  codeDraftSyncStatus,
  codeDraftSyncText,
  codeDraftUnsynced,
  createCodeDraftSync,
  sameCodeDraftSyncState,
  type CodeDraftContent,
  type CodeDraftResult,
  type CodeDraftSync,
  type CodeDraftSyncState,
  type CodeDraftSyncStatus,
} from '../../code-draft-sync';
import {
  createJsRunGate,
  jsCaseRows,
  jsCheckDocument,
  jsCheckText,
  jsOutcome,
  jsRunMessage,
  type JsCaseResult,
  type JsCheckMessage,
} from '../../js-check';
import {
  prepareReactRun,
  reactCheckDocument,
  reactCheckText,
  reactPreviewSource,
  reactSyntaxMessage,
} from '../../react-check';
import { jsPageText, loadPageRuntime } from '../../js-page';
import { JsCaseReason } from '../../js-case-reason';
import { caretAt, type CodeLanguage } from '../../code-highlight';
import { CourseIcon } from '../../course-icon';
import type { Locale } from '../../preferences';
import { keepSubmissionKey, type CodeSubmitResult } from './assignment-copy';
import { CodeEditorField } from './code-editor';

// The server actions in ./actions, passed down by the page. The draft
// actions (#126) keep the learner's draft in their account; each gets the
// account the editor opened with (the page's server-side user) and sends
// nothing when the session is now another account.
export type CheckActions = {
  start: (input: unknown) => Promise<ApiCheckResult>;
  report: (id: unknown, report: unknown) => Promise<ApiCheckResult>;
  loadDraft?: (
    assignmentKey: unknown,
    expectedUserId: unknown,
  ) => Promise<CodeDraftResult>;
  saveDraft?: (
    assignmentKey: unknown,
    expectedUserId: unknown,
    body: unknown,
  ) => Promise<CodeDraftResult>;
  // An on-platform task (0044): submits the editor's code (already bound to
  // the assignment) with an idempotency key.
  submitCode?: (code: unknown, key: unknown) => Promise<CodeSubmitResult>;
};

// The starter code an on-platform task opens with (0044).
export type CheckStarter = { html: string; css: string; script: string };

const text = {
  en: {
    title: 'Automated check',
    editor: 'Code editor',
    files: 'Files',
    preview: 'Preview',
    caret: (line: number, column: number) => `Ln ${line}, Col ${column}`,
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
    pendingResubmit:
      'The check of your submitted code did not finish. This is not a fail. Submit the code again to check it.',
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
    localNote: 'Run checks your code here, in your browser, and saves nothing.',
    submitNote: 'Submit code saves it as your submission.',
    localTimeout: 'The check could not finish. Run it again.',
    submitCode: 'Submit code',
    submitting: 'Submitting…',
    submitted: 'Your code was saved as an unverified submission.',
    submitErrors: {
      nothingWritten:
        'Write your solution in the editor first. Nothing was submitted.',
      unauthenticated: 'Your session ended. Sign in, then try again.',
      invalid:
        'This code could not be submitted. Check its size, then try again.',
      locked: 'Complete the earlier stages first. Your code was not saved.',
      accessUnknown:
        'This stage cannot take your code right now. Your code was not saved.',
      notFound: 'This assignment was not found. Your code was not saved.',
      conflict:
        'The code could not be saved. Submit it again. If it fails again, your submitted code has reached its storage limit; you can still send a GitHub link.',
      rateLimited: 'Too many submissions for now. Try again later.',
      unavailable:
        'Could not reach the service. Check your connection, then try again. Your code is not saved yet.',
      failed: 'Something went wrong. Your code is not saved yet. Try again.',
    },
  },
  ar: {
    title: 'الفحص التلقائي',
    editor: 'محرر الكود',
    files: 'الملفات',
    preview: 'المعاينة',
    caret: (line: number, column: number) => `سطر ${line}، عمود ${column}`,
    notice:
      'يعمل الفحص في متصفحك فقط ليساعدك أثناء الحل. نتيجته غير موثّقة، ولا تعني النجاح في التكليف، ولا تفتح أي مرحلة.',
    html: 'HTML',
    css: 'CSS',
    run: 'تشغيل الفحص',
    retry: 'إعادة الفحص',
    results: 'نتائج الفحص',
    met: 'متحقق',
    notMet: 'غير متحقق',
    unverified: 'غير موثّق، ولا يعني النجاح',
    view: {
      idle: 'لم يُفحص بعد',
      running: 'جارٍ الفحص…',
      passed: 'تحققت كل الشروط',
      failed: 'بعض الشروط لم تتحقق',
      pending: 'معلّق، ستُعاد المحاولة',
      needs_review: 'أُرسل للمراجعة اليدوية',
    },
    pendingHelp:
      'لم يكتمل الفحص. لا يعني هذا أن حلك خطأ. شغّله مرة أخرى عندما تكون جاهزًا.',
    pendingResubmit:
      'لم يكتمل فحص الكود الذي سلّمته. لا يعني هذا أن حلك خطأ. سلّم الكود مرة أخرى لفحصه.',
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
    localNote: 'زر تشغيل الفحص يختبر كودك في متصفحك فقط، ولا يحفظ شيئًا.',
    submitNote: 'زر تسليم الكود يحفظ الكود كتسليم لك.',
    localTimeout: 'تعذّر إكمال الفحص. شغّله مرة أخرى.',
    submitCode: 'تسليم الكود',
    submitting: 'جارٍ التسليم…',
    submitted: 'حُفظ كودك كتسليم غير موثّق.',
    submitErrors: {
      nothingWritten: 'اكتب حلك في المحرر أولًا. لم يُسلَّم شيء.',
      unauthenticated: 'انتهت جلستك. سجّل الدخول ثم أعد المحاولة.',
      invalid: 'تعذّر تسليم هذا الكود. تحقّق من حجمه ثم أعد المحاولة.',
      locked: 'أكمل المراحل السابقة أولًا. لم يُحفظ كودك.',
      accessUnknown: 'لا تستقبل هذه المرحلة كودك الآن. لم يُحفظ كودك.',
      notFound: 'لم يُعثر على هذا التكليف. لم يُحفظ كودك.',
      conflict:
        'تعذّر حفظ الكود. سلّمه مرة أخرى. إن تكرر ذلك فقد بلغ كودك المُسلَّم حد التخزين، ويمكنك إرسال رابط GitHub.',
      rateLimited: 'عدد التسليمات كبير الآن. حاول لاحقًا.',
      unavailable:
        'تعذّر الوصول إلى الخدمة. تحقّق من اتصالك ثم حاول مرة أخرى. لم يُحفظ كودك بعد.',
      failed: 'حدث خطأ ما. لم يُحفظ كودك بعد. حاول مرة أخرى.',
    },
  },
};

// The submit outcome before any submit, and after an edit (0044).
const idleSubmit = { status: 'idle' } as const;

// A run with no check job (0044): its id is made here, never by the server.
const isLocalRun = (id: string) => id.startsWith('local-');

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

type FileKey = 'html' | 'css' | 'script';

type SyncText = (typeof codeDraftSyncText)[Locale];

// Two drafts side by side, read-only, until the learner keeps one of them.
// Nothing is overwritten before that choice.
function CodeDraftConflict({
  t,
  fields,
  mine,
  theirs,
  heading,
  busy,
  failed,
  onResolve,
}: {
  t: SyncText;
  // The fields the editor has: html and css, and script for a JS exercise.
  fields: { html: string; css: string; script?: string };
  mine: CodeDraftContent;
  theirs: CodeDraftContent;
  heading: React.Ref<HTMLHeadingElement>;
  // A choice is being checked with the account.
  busy: boolean;
  // "Keep the other device's" could not finish; the learner can try again.
  failed: boolean;
  onResolve: (choice: 'mine' | 'theirs') => void;
}) {
  const id = React.useId();
  const versions = [
    { key: 'mine', title: t.thisDevice, draft: mine },
    { key: 'other', title: t.otherDevice, draft: theirs },
  ];
  return (
    <div
      className="code-draft-conflict"
      role="group"
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>
        {t.conflictTitle}
      </h3>
      <p>{t.conflictBody}</p>
      <div className="code-draft-versions">
        {versions.map(({ key, title, draft }) => (
          <div key={key} className="code-draft-version">
            <h4 id={`${id}-${key}`}>{title}</h4>
            {(['html', 'css', 'script'] as const)
              .filter((field) => fields[field] !== undefined)
              .map((field) => (
                <div key={field} className="code-draft-part">
                  <p id={`${id}-${key}-${field}`} className="code-draft-label">
                    {fields[field]}
                  </p>
                  <div
                    className="code-draft-text"
                    role="region"
                    aria-labelledby={`${id}-${key} ${id}-${key}-${field}`}
                    tabIndex={0}
                    dir="ltr"
                  >
                    {draft[field] || t.empty}
                  </div>
                </div>
              ))}
          </div>
        ))}
      </div>
      <div className="code-draft-choices">
        <button
          className="code-draft-choice code-draft-choice-primary"
          type="button"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onResolve('mine');
          }}
        >
          {t.keepMine}
        </button>
        <button
          className="code-draft-choice"
          type="button"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onResolve('theirs');
          }}
        >
          {t.keepTheirs}
        </button>
      </div>
      <p className="code-draft-error" role="alert">
        {failed ? t.resolveFailed : null}
      </p>
    </div>
  );
}

export function CheckRunner({
  locale,
  submissionId,
  assignmentKey,
  scope,
  draft: loadedDraft,
  starter,
  actions,
}: {
  locale: Locale;
  submissionId: string | null;
  assignmentKey: string;
  scope: string | null;
  // The learner's draft in their account, as the page loaded it (#126).
  draft?: CodeDraftResult;
  // An on-platform task's starter (0044): the fields open with it until a
  // draft is restored or the learner edits.
  starter?: CheckStarter;
  actions: CheckActions;
}) {
  const t = text[locale];
  const e = codeEditorText[locale];
  const s = codeDraftSyncText[locale];
  // The assignment's own criteria (#109), else the generic set. They drive
  // the run, the frame message check and the labels.
  const criteria = React.useMemo(
    () => checksFor(assignmentKey),
    [assignmentKey],
  );
  // A JavaScript exercise (#125) adds a script field and runs its check in
  // a worker inside the sandboxed frame (../../js-check.ts). A React
  // exercise (#125 125b) does the same with JSX: the page turns it into JS
  // and the worker renders it, first render only (../../react-check.ts).
  const format = formatFor(assignmentKey);
  const isReact = format === 'react';
  const isJs = format === 'js' || isReact;
  // A JS exercise about the page gets one in its worker (../../js-page.ts).
  const withPage = hasPage(assignmentKey);
  const j = jsCheckText[locale];
  const r = reactCheckText[locale];
  const scriptLabel = isReact ? r.script : j.script;
  const hintId = React.useId();
  // The open file, and on a narrow editor whether the preview covers it. A
  // task opens on the file its course is about.
  const [file, setFile] = React.useState<FileKey>(
    isJs ? 'script' : assignmentKey.startsWith('css.') ? 'css' : 'html',
  );
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [caret, setCaret] = React.useState(0);
  const [html, setHtml] = React.useState(starter?.html ?? '');
  const [css, setCss] = React.useState(starter?.css ?? '');
  // Empty for an HTML/CSS assignment.
  const [script, setScript] = React.useState(starter?.script ?? '');
  // The preview follows the fields once typing pauses.
  const [shown, setShown] = React.useState({
    html: starter?.html ?? '',
    css: starter?.css ?? '',
  });
  // An on-platform task (0044): Run checks locally only (no submission, no
  // job), and Submit code saves the code, then records its check job.
  const onPlatform = actions.submitCode !== undefined;
  const [submitState, setSubmitState] = React.useState<
    | { status: 'idle' | 'saving' | 'saved' }
    | {
        status: 'error';
        error:
          Exclude<CodeSubmitResult, { ok: true }>['error'] | 'nothingWritten';
      }
  >({ status: 'idle' });
  // The idempotency key of the last submit and the code it sent: a retry of
  // a try that may have reached the API, with the same code, reuses it.
  const submitKey = React.useRef<{ key: string; code: string } | null>(null);
  // The submitted code whose check has not finished: while the fields still
  // hold it, Run retries that check instead of a local run.
  const [unchecked, setUnchecked] = React.useState<{
    submissionId: string;
    code: string;
  } | null>(null);
  const content = { html, css, script: isJs ? script : '' };
  const retryId =
    unchecked?.code === JSON.stringify(content) ? unchecked.submissionId : null;
  const [localNotice, setLocalNotice] = React.useState(false);
  // The draft (#126) is kept in the learner's account. Until the server has
  // the latest content, a local copy is kept per learner and assignment.
  // The editor keeps the account it opened with (#126 round 4): the key,
  // the loads and the saves use it, and a page render for another account
  // stops the sync instead of starting one (the page also remounts the
  // editor per account).
  const [editorScope] = React.useState(scope);
  const scopeMoved = scope !== editorScope;
  const scopeChanged = React.useRef(false);
  const draftKey = codeDraftKey(editorScope, assignmentKey);
  const [draft, setDraft] = React.useState<DraftStatus | null>(() =>
    initialDraftStatus(editorScope),
  );
  const edited = React.useRef(false);
  // The fields as of the last edit, for a sync that starts after it.
  const fields = React.useRef<CodeDraftContent>({ html: '', css: '' });
  const sync = React.useRef<CodeDraftSync | null>(null);
  const [synced, setSynced] = React.useState<CodeDraftSyncState | null>(null);
  // The fields were filled from the account; shown until the next edit.
  const [restored, setRestored] = React.useState(false);
  const [touched, setTouched] = React.useState(false);
  // The local records this tab owns: the one it read on load and its own
  // last write, each by its random write id. Two tabs of one assignment
  // share the key, so this tab removes or rebases the copy only while it
  // holds a record of this tab's, even when another tab wrote equal text.
  const owner = React.useRef(newDraftOwner());
  // The HTML field, focused again after a conflict choice closes the view.
  const htmlField = React.useRef<HTMLTextAreaElement>(null);
  const focusEditor = React.useRef(false);
  // Renders again only when something visible in the sync state changed.
  const showSync = React.useCallback((next: CodeDraftSyncState | null) => {
    setSynced((prev) => (sameCodeDraftSyncState(prev, next) ? prev : next));
  }, []);
  const conflictHeading = React.useRef<HTMLHeadingElement>(null);
  const [view, setView] = React.useState<CheckView>('idle');
  const [results, setResults] = React.useState<CheckResult[] | null>(null);
  // The criteria the server stored for the finished job, with its labels.
  const [stored, setStored] = React.useState<StoredCheckCriterion[]>([]);
  const [error, setError] = React.useState<CheckError | null>(null);
  // The last JS run: each case's result, the console output and why it
  // could not finish (a timeout, or a browser that could not run it).
  const [jsResults, setJsResults] = React.useState<JsCaseResult[] | null>(null);
  const [jsOutput, setJsOutput] = React.useState<string[] | null>(null);
  const [jsNotice, setJsNotice] = React.useState<
    'timeout' | 'unsupported' | null
  >(null);
  // The markup the last React run rendered, shown in the preview.
  const [jsPreview, setJsPreview] = React.useState<string | null>(null);
  // The script the current JS run checks, taken when the run starts (for a
  // React run, the JS the page made from the JSX), and the React runtime.
  const runCode = React.useRef('');
  const runRuntime = React.useRef<string | undefined>(undefined);
  const runPage = React.useRef<string | undefined>(undefined);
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
    setStored(result.ok ? result.data.job.criteria : []);
    if (!result.ok) {
      setError(result.error);
      setView(jobId.current ? 'pending' : 'idle');
      return;
    }
    const next = checkView(result.data.job.status);
    // A final job is done; the next run creates a new one.
    jobId.current = next === 'pending' ? result.data.job.id : null;
    if (next !== 'pending') setUnchecked(null);
    setView(next);
  }, []);

  // Reports a finished run: the results, or an error (pending) without
  // them. The server replaces each label with its own catalog text. A local
  // run (no job) only shows them.
  const finish = React.useCallback(
    (id: string, found: CheckResult[] | null) => {
      if (found) setResults(found);
      if (isLocalRun(id)) {
        setDoc(null);
        runningJob.current = null;
        setStored([]);
        setLocalNotice(found === null);
        setView(
          found === null
            ? 'idle'
            : found.every((r) => r.passed)
              ? 'passed'
              : 'failed',
        );
        return;
      }
      const reported = found?.map(({ id: key, passed }) => ({
        id: key,
        label: key,
        passed,
      }));
      void safe
        .report(
          id,
          reported
            ? {
                outcome: reported.every((r) => r.passed) ? 'passed' : 'failed',
                criteria: reported,
              }
            : { outcome: 'error' },
        )
        .then(settle);
    },
    [safe, settle],
  );
  // A JS or React run's answer: its cases, console output and preview, or
  // a timeout / a browser that could not run it (an error, which the server
  // keeps pending, never failed).
  const finishJs = React.useCallback(
    (id: string, message: JsCheckMessage) => {
      setJsNotice(jsOutcome(message).notice);
      if (message.status !== 'done') return finish(id, null);
      setJsResults(message.results);
      setJsOutput(message.output);
      setJsPreview(message.preview ?? null);
      finish(
        id,
        message.results.map(({ id: key, passed }) => ({ id: key, passed })),
      );
    },
    [finish],
  );

  // The run ends with the checker's message or the local timeout. A timeout
  // is reported as an error, which the server keeps retryable. A layout
  // effect listens before the frame can load and post.
  React.useLayoutEffect(() => {
    if (!doc) return;
    const id = runningJob.current;
    if (!id) return;
    // A JS run: the harness says it is ready, gets the code, and answers
    // once, only from this run's frame.
    const gate = isJs
      ? createJsRunGate(() => frame.current?.contentWindow, criteria)
      : null;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (gate) {
        const read = gate.read(event);
        if (!read || runningJob.current !== id) return;
        if (read.kind === 'ready') {
          // The code (for React, the JS made from the JSX) and, for React,
          // the runtime, as data.
          frame.current?.contentWindow?.postMessage(
            jsRunMessage(
              runCode.current,
              criteria,
              runRuntime.current,
              runPage.current,
            ),
            '*',
          );
          return;
        }
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        finishJs(id, read.message);
        return;
      }
      const found = readCheckMessage(event.data, criteria);
      if (!found || runningJob.current !== id) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      finish(id, found);
    };
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      if (runningJob.current !== id) return;
      if (isLocalRun(id)) return finish(id, null);
      void safe.report(id, { outcome: 'error' }).then(settle);
    }, checkTimeoutMs);
    window.addEventListener('message', onMessage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [doc, safe, settle, criteria, isJs, finish, finishJs]);

  // Runs the check. With no submission to report on, or for an on-platform
  // task, it runs locally only: nothing is sent or stored (0044). Otherwise,
  // and for a just submitted on-platform task (forSubmission) or its
  // unfinished check (retryId), it records a check job as before.
  const run = async (forSubmission?: string) => {
    const target = forSubmission ?? (onPlatform ? retryId : submissionId);
    if (view === 'running') return;
    if (!forSubmission && target && view === 'needs_review') return;
    setError(null);
    setLocalNotice(false);
    setResults(null);
    setStored([]);
    setJsResults(null);
    setJsOutput(null);
    setJsPreview(null);
    setJsNotice(null);
    if (contentBytes(html, css, script) > gradingLimits.maxSubmissionBytes) {
      setError('tooLarge');
      return;
    }
    setView('running');
    if (!target) {
      runningJob.current = `local-${newNonce()}`;
      return startFrame(runningJob.current);
    }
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
        submissionId: target,
        contentBytes: contentBytes(html, css, script),
      });
      if (!created.ok) return settle(created);
      id = jobId.current = created.data.job.id;
      started = await safe.report(id, { outcome: 'running' });
    }
    if (!started) return settle({ ok: false, error: 'failed' });
    if (!started.ok) return settle(started);
    runningJob.current = id;
    return startFrame(id);
  };

  // Puts the run's check document in the frame (the code goes by
  // postMessage for JS and React); the frame's answer settles it.
  const startFrame = async (id: string) => {
    if (isReact) {
      // JSX to JS here, string to string; the frame gets only the harness,
      // the code and the runtime go by postMessage.
      const prepared = await prepareReactRun(script);
      if (runningJob.current !== id) return;
      if (prepared.status !== 'ready') {
        runningJob.current = null;
        return finishJs(
          id,
          prepared.status === 'syntax'
            ? reactSyntaxMessage(criteria, prepared.message)
            : { status: 'unsupported' },
        );
      }
      runCode.current = prepared.code;
      runRuntime.current = prepared.runtime;
      setDoc(reactCheckDocument(newNonce()));
    } else if (isJs) {
      // The frame gets only the harness; the code goes by postMessage.
      const runtime = withPage ? await loadPageRuntime() : undefined;
      if (runningJob.current !== id) return;
      if (runtime === null) {
        runningJob.current = null;
        return finishJs(id, { status: 'unsupported' });
      }
      runCode.current = script;
      runRuntime.current = runtime;
      runPage.current = withPage ? html : undefined;
      setDoc(jsCheckDocument(newNonce()));
    } else setDoc(checkDocument(html, css, newNonce(), criteria));
  };

  // Saves the code as the submission of an on-platform task (0044), then
  // records its check job (the same run, reported for the new submission).
  const submit = async () => {
    const send = actions.submitCode;
    if (!send || view === 'running' || submitState.status === 'saving') return;
    if (contentBytes(html, css, script) > gradingLimits.maxSubmissionBytes) {
      setError('tooLarge');
      return;
    }
    // The starter alone, or nothing, is not a submission (the API agrees).
    if (starter && !wroteCode(starter, content)) {
      setSubmitState({ status: 'error', error: 'nothingWritten' });
      return;
    }
    const sent = JSON.stringify(content);
    const last = submitKey.current;
    const lastError =
      submitState.status === 'error' && submitState.error !== 'nothingWritten'
        ? submitState.error
        : null;
    if (!last || !keepSubmissionKey(lastError, last.code === sent))
      submitKey.current = { key: crypto.randomUUID(), code: sent };
    setSubmitState({ status: 'saving' });
    const result = await settleAction<CodeSubmitResult>(
      () => send(content, submitKey.current!.key),
      { ok: false, error: 'unavailable' },
    );
    if (!result.ok) {
      setSubmitState({ status: 'error', error: result.error });
      return;
    }
    setSubmitState({ status: 'saved' });
    // A new submission gets its own job.
    jobId.current = null;
    setUnchecked({ submissionId: result.submissionId, code: sent });
    await run(result.submissionId);
  };

  React.useEffect(() => {
    const timer = setTimeout(() => setShown({ html, css }), previewDelayMs);
    return () => clearTimeout(timer);
  }, [html, css]);

  // Writes wait for a pause in typing, but a pending write is flushed on
  // pagehide and on unmount, so the last edits are not lost.
  const writer = React.useMemo(
    () =>
      createDraftWriter(
        (key, value) => {
          const storage = browserStorage();
          return storage
            ? writeOwnCodeDraft(storage, key, owner.current, value)
            : false;
        },
        (saved) => setDraft(saved ? 'saved' : 'unsaved'),
        draftSaveDelayMs,
      ),
    [],
  );

  // Restores the draft once the editor shows: from the account, from the
  // local copy (then saved), or the conflict view when both changed. When
  // the account could not be read, the local copy fills the fields and saves
  // use its base version (fields typed first: version 0); the server's
  // version check keeps that safe.
  // It runs once per editor: the editor shows without a submission (0044),
  // and a later submission (a new id after revalidation) keeps the same sync
  // and its unsent content.
  // A page render for another account than the editor opened with stops the
  // sync for good (it runs before the restore below, which then starts
  // stopped).
  React.useEffect(() => {
    if (!scopeMoved) return;
    scopeChanged.current = true;
    sync.current?.stopForOtherAccount();
  }, [scopeMoved]);
  React.useEffect(() => {
    if (!draftKey) return;
    let live = true;
    // This tab is done with `done` (accepted by the server, or dropped for
    // the other device's): the local copy goes if it is this tab's record.
    // A copy another tab wrote since stays. 'failed' when storage is blocked;
    // then the pending write stays too, so the newest edits are still kept.
    // With no record of this tab's, nothing in storage is touched.
    const removeLocal = (done: CodeDraftContent) => {
      const removal = removeOwnCodeDraft(
        browserStorage(),
        draftKey,
        owner.current,
        done,
      );
      if (removal !== 'failed') writer.cancel();
      return removal;
    };
    // The confirmed version moved on while `expected` is still unsent: the
    // pending write, or else this tab's kept copy, takes the new base, only
    // while it holds that content. An older copy (the latest local write
    // failed) keeps its old base, so a later load shows a conflict for it.
    const rebaseLocal = (baseVersion: number, expected: CodeDraftContent) => {
      if (writer.rebase(baseVersion, expected)) return;
      const storage = browserStorage();
      if (storage)
        rebaseOwnCodeDraft(
          storage,
          draftKey,
          owner.current,
          baseVersion,
          expected,
        );
    };
    // Every load and save names the account this editor opened with.
    const load = () =>
      actions.loadDraft
        ? actions.loadDraft(assignmentKey, editorScope)
        : Promise.resolve<CodeDraftResult>({ status: 'unavailable' });
    const fill = (content: CodeDraftContent) => {
      if (edited.current) return;
      setJsPreview(null);
      setHtml(content.html);
      setCss(content.css);
      if (isJs) setScript(content.script ?? '');
    };
    const start = (server: ServerDraft | null, otherAccount = false) => {
      if (!live) return;
      const storage = browserStorage();
      const local = storage ? readCodeDraft(storage, draftKey) : null;
      // The record read on load is this tab's too (an older one with no
      // write id included), with its script: a JS record is matched by it.
      if (local) owner.current.loaded = codeDraftLoadedRef(local);
      // Edits made before this start are what the sync reconciles, never
      // left out of it: the stored copy may not hold them yet (#125).
      const copy = codeDraftStartCopy(
        local,
        edited.current ? fields.current : null,
      );
      const save = actions.saveDraft;
      const created = createCodeDraftSync({
        // Typed fields start on 0, never on an older stored copy's base.
        baseVersion: codeDraftStartBase(server, copy),
        confirmed: server,
        content: !server && copy ? copy : null,
        save: (body) =>
          save
            ? save(assignmentKey, editorScope, body)
            : Promise.resolve<CodeDraftResult>({ status: 'unavailable' }),
        load,
        removeLocal,
        rebaseLocal,
        onChange: () => showSync(created.state()),
      });
      sync.current = created;
      if (!server) {
        if (copy) fill(copy);
        // Another account signed in before the load: stop now and keep
        // the local copy. Otherwise, with a local copy in the fields, read
        // the account again a few times, then reconcile as on a load.
        if (otherAccount) created.stopForOtherAccount();
        else if (copy) created.recover();
        showSync(created.state());
        return;
      }
      switch (codeDraftRestore(copy, server)) {
        case 'server':
          fill(server);
          setRestored(true);
          break;
        case 'clear':
          codeDraftClearLocal(local, copy!, removeLocal);
          fill(server);
          if (codeDraftHasContent(server)) setRestored(true);
          break;
        case 'sync':
          // Saved after the usual pause; a remount before then (React's
          // development double effects) cancels it, so it is sent once.
          fill(copy!);
          created.edit(copy!);
          break;
        case 'conflict':
          // The sync keeps the local copy as "This device" beside the view.
          fill(copy!);
          created.edit(copy!);
          created.openConflict(server);
          break;
      }
      showSync(created.state());
    };
    // The page rendered for another account (before this ran, or while the
    // draft loaded): that draft is not this editor's, so the sync starts
    // stopped, with this account's local copy in the fields.
    const settled = (result: CodeDraftResult | undefined) =>
      scopeChanged.current
        ? start(null, true)
        : start(
            result?.status === 'ok' ? result.draft : null,
            result?.status === 'accountChanged',
          );
    if (loadedDraft) settled(loadedDraft);
    else if (actions.loadDraft)
      void load()
        .catch(() => undefined)
        .then(settled);
    else settled(undefined);
    return () => {
      live = false;
      sync.current?.dispose();
      sync.current = null;
    };
    // Once per editor (see above); later loads would override the learner's
    // edits.
  }, [draftKey]);

  React.useEffect(() => {
    if (!draftKey || !edited.current) {
      writer.cancel();
      return;
    }
    // A JS exercise keeps its script with the HTML and CSS (#125).
    const content = isJs ? { html, css, script } : { html, css };
    fields.current = content;
    const current = sync.current;
    if (!current) {
      writer.schedule(draftKey, content);
      return;
    }
    current.edit(content);
    const state = current.state();
    showSync(state);
    // The copy goes only when the content equals the confirmed one and no
    // save is in flight: a save in flight may still replace what the server
    // holds, so until it settles the current fields are kept here too.
    if (!codeDraftKeepLocal(state)) {
      writer.cancel();
      removeOwnCodeDraft(browserStorage(), draftKey, owner.current, content);
      return;
    }
    writer.schedule(draftKey, { ...content, baseVersion: state.baseVersion });
  }, [html, css, script, isJs, draftKey, writer, showSync]);

  // Back online: send what is kept locally.
  React.useEffect(() => {
    const onOnline = () => sync.current?.retry();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const conflict = synced?.conflict ?? null;
  // Focus goes to the view's heading when it opens, and back to the HTML
  // field once a choice closes it.
  React.useEffect(() => {
    if (conflict) conflictHeading.current?.focus();
    else if (focusEditor.current) {
      focusEditor.current = false;
      htmlField.current?.focus();
    }
  }, [conflict]);

  const openFile = (key: FileKey) => {
    setFile(key);
    setPreviewOpen(false);
    setCaret(0);
  };

  const resolve = async (choice: 'mine' | 'theirs') => {
    const current = sync.current;
    if (!current) return;
    // The focus goes to the HTML field; a hidden field cannot take it.
    openFile('html');
    // Set before the choice: "Keep mine" closes the view at once, so the
    // focus effect may run before the choice returns.
    focusEditor.current = true;
    const taken = await current.resolve(choice);
    if (sync.current !== current) return;
    if (taken) {
      setJsPreview(null);
      setHtml(taken.html);
      setCss(taken.css);
      if (isJs) setScript(taken.script ?? '');
      setShown({ html: taken.html, css: taken.css });
    }
    const state = current.state();
    // The view stayed open (a newer draft, or an error): focus stays there.
    if (state.conflict !== null || state.accountChanged)
      focusEditor.current = false;
    showSync(state);
  };

  React.useEffect(() => {
    const onPageHide = () => writer.flush();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      writer.flush(false);
    };
  }, [writer]);

  const edit = (set: (value: string) => void) => (value: string) => {
    edited.current = true;
    setTouched(true);
    setRestored(false);
    // An edit makes the last submit outcome stale (a save in flight stays).
    setSubmitState((prev) => (prev.status === 'saving' ? prev : idleSubmit));
    // The last run's rendered markup is no longer what the fields hold.
    setJsPreview(null);
    set(value);
  };

  // The account status replaces the device-only one for a signed-in
  // learner. Nothing shows before the first edit while the editor is empty
  // (no draft, or an emptied one).
  // "Kept on this device" shows only while the last device write worked;
  // after a failed one, unsent content gets the unsaved warning instead.
  // Another account: "Reload", or "copy your changes first" when the latest
  // content has neither a local copy nor an account save.
  // "Saved" needs the server to have confirmed exactly what the fields hold,
  // not only a sync with nothing left to send (#125).
  const typed = isJs ? { html, css, script } : { html, css };
  // The untouched starter of an on-platform task is not a draft: no status.
  const atStarter =
    !touched &&
    starter !== undefined &&
    html === starter.html &&
    css === starter.css &&
    (!isJs || script === starter.script);
  const unsynced = synced ? codeDraftUnsynced(synced, typed) : touched;
  const syncStatus: CodeDraftSyncStatus | null =
    scopeMoved || synced?.accountChanged
      ? codeDraftSyncStatus({
          accountChanged: true,
          conflict: false,
          syncing: false,
          unsynced,
          localFailed: draft === 'unsaved',
          html,
          css,
          script,
        })
      : !synced || (atStarter && !conflict)
        ? null
        : restored && !unsynced && !conflict
          ? 'restored'
          : !touched && !unsynced && !conflict && !html && !css && !script
            ? null
            : codeDraftSyncStatus({
                conflict: conflict !== null,
                syncing: synced.saving,
                unsynced,
                localFailed: draft === 'unsaved',
                html,
                css,
                script,
              });

  // After a React run, until the next edit, the preview shows the markup the
  // component rendered (still the script-less preview document); otherwise
  // the HTML field.
  const previewSource = reactPreviewSource(
    isReact || withPage ? jsPreview : null,
    shown.html,
  );
  const previewHtml = previewSource.html;
  const preview = previewState(previewHtml, shown.css);
  const previewDoc = React.useMemo(
    () =>
      preview === 'ready' ? previewDocument(previewHtml, shown.css) : null,
    [preview, previewHtml, shown.css],
  );
  // During a run the same frame shows the check document; it goes back to
  // the preview when the run settles.
  const frameDoc = doc ?? previewDoc;

  // Why each JS case was not met, by id (text only): the sentence, and the
  // run's detail apart.
  const jsMessages = new Map(
    jsResults
      ? jsCaseRows(jsResults, criteria, locale).map((row) => [row.id, row])
      : [],
  );

  const running = view === 'running';
  // The fields are read-only during a run and while the conflict view is
  // open, so nothing is overwritten before the learner chooses.
  const locked = running || conflict !== null;
  // The files, each a tab over its field. Every field stays mounted, so a
  // draft or an undo history is never lost by switching.
  const files: {
    key: FileKey;
    name: string;
    icon: string;
    label: string;
    language: CodeLanguage;
    value: string;
    set: (value: string) => void;
  }[] = [
    {
      key: 'html',
      name: 'index.html',
      icon: 'HTML',
      label: t.html,
      language: 'html',
      value: html,
      set: setHtml,
    },
    {
      key: 'css',
      name: 'style.css',
      icon: 'CSS',
      label: t.css,
      language: 'css',
      value: css,
      set: setCss,
    },
  ];
  if (isJs)
    files.push({
      key: 'script',
      name: isReact ? 'App.jsx' : 'script.js',
      icon: isReact ? 'Reactjs' : 'JavaScript',
      label: scriptLabel,
      language: 'js',
      value: script,
      set: setScript,
    });
  const open = files.find(({ key }) => key === file)!;
  const at = caretAt(open.value, Math.min(caret, open.value.length));
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  // Arrow keys, Home and End move between the file tabs.
  const onTabKey = (event: React.KeyboardEvent<HTMLElement>) => {
    const from = files.indexOf(open);
    const moves: Record<string, number | undefined> = {
      ArrowRight: (from + 1) % files.length,
      ArrowLeft: (from + files.length - 1) % files.length,
      Home: 0,
      End: files.length - 1,
    };
    const to = moves[event.key];
    if (to === undefined) return;
    event.preventDefault();
    openFile(files[to]!.key);
    document.getElementById(`${hintId}-tab-${files[to]!.key}`)?.focus();
  };
  // The frame reads left to right in both languages, like the code in it;
  // the text inside it keeps the page's direction.
  return (
    <Card className="check-runner" aria-busy={running} dir="ltr">
      <div className="workbench-title">
        <h2 dir={dir}>{t.editor}</h2>
        <div className="check-runner-controls">
          <Button
            type="button"
            variant={onPlatform ? 'tonal' : undefined}
            onClick={() => void run()}
            aria-disabled={
              running ||
              (!onPlatform && submissionId !== null && view === 'needs_review')
            }
          >
            {(onPlatform ? retryId && !running : view === 'pending')
              ? t.retry
              : t.run}
          </Button>
          {onPlatform && (
            <Button
              type="button"
              onClick={() => void submit()}
              aria-disabled={running || submitState.status === 'saving'}
              aria-busy={submitState.status === 'saving' || undefined}
            >
              {submitState.status === 'saving' ? t.submitting : t.submitCode}
            </Button>
          )}
        </div>
      </div>
      <div className="workbench-tabs">
        <div role="tablist" aria-label={t.files} onKeyDown={onTabKey}>
          {files.map(({ key, name, icon }) => (
            <button
              key={key}
              id={`${hintId}-tab-${key}`}
              className="workbench-tab"
              type="button"
              role="tab"
              data-file={key}
              aria-selected={key === file}
              aria-controls={`${hintId}-file-${key}`}
              tabIndex={key === file ? 0 : -1}
              data-covered={previewOpen || undefined}
              onClick={() => openFile(key)}
            >
              <CourseIcon name={icon} />
              {name}
            </button>
          ))}
        </div>
        <button
          className="workbench-tab workbench-preview-toggle"
          type="button"
          aria-pressed={previewOpen}
          onClick={() => setPreviewOpen(!previewOpen)}
        >
          {t.preview}
        </button>
      </div>
      <div className="workbench-body">
        <div
          className="workbench-files"
          data-covered={previewOpen || undefined}
        >
          {files.map(({ key, label, language, value, set }) => (
            <div
              key={key}
              id={`${hintId}-file-${key}`}
              role="tabpanel"
              aria-labelledby={`${hintId}-tab-${key}`}
              hidden={key !== file}
            >
              <CodeEditorField
                label={label}
                language={language}
                active={key === file}
                value={value}
                fieldRef={key === 'html' ? htmlField : undefined}
                onChange={edit(set)}
                onCaret={setCaret}
                readOnly={locked}
                describedBy={hintId}
              />
            </div>
          ))}
        </div>
        <section
          className="code-editor-preview"
          data-open={previewOpen || undefined}
          dir={dir}
          aria-labelledby={`${hintId}-preview`}
        >
          <h3 id={`${hintId}-preview`}>{e.previewTitle}</h3>
          {frameDoc ? (
            <iframe
              // A run always gets a fresh browsing context, and the preview
              // starts over after it.
              key={doc ? 'check' : 'preview'}
              ref={frame}
              className="code-editor-preview-frame"
              title={e.previewTitle}
              sandbox={checkSandbox}
              srcDoc={frameDoc}
              referrerPolicy="no-referrer"
            />
          ) : (
            <p className="code-editor-preview-empty">
              {preview === 'tooLarge' ? e.previewTooLarge : e.previewEmpty}
            </p>
          )}
          <p className="code-editor-preview-note">
            {!previewSource.rendered
              ? e.previewNote
              : withPage
                ? jsPageText[locale].preview
                : r.renderedPreviewNote}
          </p>
        </section>
      </div>
      <div className="workbench-panel" dir={dir}>
        {/* Any conflict opens the view: a stale copy on load, a 409 from an
          autosave, or a 409 after "Keep mine". */}
        {conflict && (
          <CodeDraftConflict
            t={s}
            fields={
              isJs
                ? { html: t.html, css: t.css, script: scriptLabel }
                : { html: t.html, css: t.css }
            }
            // While the view is open the sync holds this device's content (script
            // included); the fallback is never shown.
            mine={synced?.mine ?? { html, css }}
            theirs={conflict}
            heading={conflictHeading}
            busy={synced?.resolving ?? false}
            failed={synced?.resolveFailed ?? false}
            onResolve={(choice) => void resolve(choice)}
          />
        )}
        <div className="check-runner-head">
          <h3>{t.title}</h3>
          <div role="status" aria-live="polite" aria-atomic="true">
            <StatusBadge tone={tones[view]}>
              {view === 'passed' || view === 'failed'
                ? `${t.view[view]} · ${t.unverified}`
                : t.view[view]}
            </StatusBadge>
          </div>
        </div>
        <Banner tone="info">{t.notice}</Banner>
        <div aria-live="polite">
          {submitState.status === 'saved' && (
            <p className="check-runner-saved">{t.submitted}</p>
          )}
          {submitState.status === 'error' && (
            <p className="check-runner-error">
              {t.submitErrors[submitState.error]}
            </p>
          )}
          {localNotice && <p>{t.localTimeout}</p>}
          {error && <p className="check-runner-error">{t.errors[error]}</p>}
          {jsNotice && <p>{j[jsNotice]}</p>}
          {view === 'pending' && (
            <p>{onPlatform && !retryId ? t.pendingResubmit : t.pendingHelp}</p>
          )}
          {view === 'needs_review' && <p>{t.reviewHelp}</p>}
          {results && (view === 'passed' || view === 'failed') && (
            <section aria-label={t.results}>
              <ul className="check-runner-results">
                {checkRows(
                  stored.length > 0 ? stored : results,
                  criteria,
                  locale,
                ).map(({ id, label, passed }) => (
                  <li key={id}>
                    <span>
                      {label}
                      {/* Why a JS case was not met, as text. */}
                      {jsMessages.get(id)?.message && (
                        <>
                          <br />
                          <JsCaseReason
                            message={jsMessages.get(id)!.message!}
                            detail={jsMessages.get(id)!.detail}
                          />
                        </>
                      )}
                    </span>
                    <StatusBadge tone={passed ? 'success' : 'warning'}>
                      {passed ? t.met : t.notMet}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {isJs && jsOutput && (
          // The program's console output from the last run, as text only.
          <section
            className="code-editor-preview"
            aria-labelledby={`${hintId}-console`}
          >
            <h3 id={`${hintId}-console`}>{j.consoleTitle}</h3>
            {jsOutput.length > 0 ? (
              <div
                className="code-draft-text"
                role="region"
                aria-labelledby={`${hintId}-console`}
                tabIndex={0}
                dir="ltr"
              >
                <pre className="js-console-output">{jsOutput.join('\n')}</pre>
              </div>
            ) : (
              <p className="code-editor-preview-empty">{j.consoleEmpty}</p>
            )}
          </section>
        )}
        {(onPlatform || !submissionId) && (
          <p className="code-editor-hint">
            {onPlatform ? `${t.localNote} ${t.submitNote}` : t.localNote}
          </p>
        )}
        <div className="code-editor-notes">
          <p id={hintId} className="code-editor-hint">
            {e.tabHint}
          </p>
          {isJs && <p className="code-editor-hint">{j.workerNote}</p>}
          {withPage && (
            <p className="code-editor-hint">{jsPageText[locale].note}</p>
          )}
          {isReact && <p className="code-editor-hint">{r.firstRenderNote}</p>}
          {draftKey && <p className="code-draft-hint">{s.hint}</p>}
        </div>
      </div>
      <div className="workbench-status">
        <p
          className="code-editor-status"
          dir={dir}
          data-state={syncStatus ?? draft ?? undefined}
          role="status"
          aria-live="polite"
        >
          {syncStatus
            ? s[syncStatus]
            : draft && !synced
              ? e[draftStatusText[draft]]
              : null}
        </p>
        <p className="workbench-caret" aria-hidden="true">
          <span dir={dir}>{t.caret(at.line, at.column)}</span>
          <span>{open.label}</span>
        </p>
      </div>
    </Card>
  );
}
