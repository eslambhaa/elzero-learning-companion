import { CODE_DRAFT_MAX_LENGTH, type CodeDraft } from '@elzero/shared';

// #126: the code editor draft kept in the learner's account. Pure logic only
// (no React, no network): the check runner passes the server actions in.
// Drafts are inert text on the server; learner code runs only in the
// sandboxed preview in this browser.

// The result of loading or saving a draft through the API client.
export type CodeDraftError =
  | 'unauthenticated'
  | 'notFound'
  | 'locked'
  | 'invalid'
  | 'unavailable'
  | 'failed';
export type CodeDraftResult =
  | { status: 'ok'; draft: CodeDraft }
  | { status: 'conflict'; draft: CodeDraft }
  | { status: 'rateLimited'; retryAfterSeconds: number }
  | { status: CodeDraftError };
export type CodeDraftSaveResult = CodeDraftResult;

export type CodeDraftContent = { html: string; css: string };
export type CodeDraftBody = CodeDraftContent & { baseVersion: number };
export type CodeDraftSyncStatus =
  'synced' | 'syncing' | 'restored' | 'local' | 'tooLarge' | 'conflict';

// Saves wait about two seconds after typing stops.
export const draftSyncDelayMs = 2000;

const sameContent = (a: CodeDraftContent, b: CodeDraftContent) =>
  a.html === b.html && a.css === b.css;

const fieldFits = (value: string) =>
  value.length <= CODE_DRAFT_MAX_LENGTH && !value.includes('\u0000');

// Whether the server would take this content. Anything else stays local.
export const codeDraftSendable = ({ html, css }: CodeDraftContent) =>
  fieldFits(html) && fieldFits(css);

// What to do with the local copy once the server draft is known: fill the
// fields from the server, nothing, remove the local copy (the server already
// has its content), fill from the local copy and save it (it was based on
// the server's version, or it is a 35a draft and the server has none), or
// open the conflict view.
export function codeDraftRestore(
  local: (CodeDraftContent & { baseVersion: number | null }) | null,
  server: CodeDraftContent & { version: number },
): 'none' | 'server' | 'clear' | 'sync' | 'conflict' {
  if (!local) return server.version > 0 ? 'server' : 'none';
  if (sameContent(local, server)) return 'clear';
  if (
    local.baseVersion === server.version ||
    (local.baseVersion === null && server.version === 0)
  )
    return 'sync';
  return 'conflict';
}

// The visible status: a conflict, then a save in flight, then content the
// server would refuse, then content not yet confirmed.
export function codeDraftSyncStatus({
  conflict,
  syncing,
  unsynced,
  html,
  css,
}: {
  conflict: boolean;
  syncing: boolean;
  unsynced: boolean;
  html: string;
  css: string;
}): Exclude<CodeDraftSyncStatus, 'restored'> {
  if (conflict) return 'conflict';
  if (syncing) return 'syncing';
  if (!codeDraftSendable({ html, css })) return 'tooLarge';
  return unsynced ? 'local' : 'synced';
}

export type CodeDraftSyncState = {
  // The last version the server confirmed.
  baseVersion: number;
  saving: boolean;
  // The server's draft while the conflict view is open.
  conflict: CodeDraft | null;
  // The latest content differs from what the server confirmed.
  unsynced: boolean;
};

// Autosave: one save in flight at a time, based on the last confirmed
// version; edits made during a save go with the next one. A conflict stops
// autosave until the learner chooses. The local copy is removed only once
// the server accepts the latest content.
export function createCodeDraftSync({
  baseVersion,
  confirmed = null,
  content = null,
  save,
  removeLocal,
  onChange,
  delayMs = draftSyncDelayMs,
  now = () => Date.now(),
}: {
  baseVersion: number;
  // The content of that version, when known.
  confirmed?: CodeDraftContent | null;
  // Content not yet confirmed (a local copy), sent with the next save.
  content?: CodeDraftContent | null;
  save: (body: CodeDraftBody) => Promise<CodeDraftResult>;
  removeLocal: () => void;
  onChange?: () => void;
  delayMs?: number;
  now?: () => number;
}) {
  let base = baseVersion;
  let known = confirmed;
  let latest = content;
  let saving = false;
  let conflict: CodeDraft | null = null;
  let retryAt = 0;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const unsynced = () =>
    latest !== null && (known === null || !sameContent(latest, known));
  const notify = () => {
    if (!disposed) onChange?.();
  };
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (delay = delayMs) => {
    stop();
    if (disposed || saving || conflict) return;
    timer = setTimeout(() => void flush(), delay);
  };

  async function flush() {
    stop();
    if (disposed || saving || conflict || !latest || !unsynced()) return;
    if (!codeDraftSendable(latest)) return;
    const wait = retryAt - now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    const sent = latest;
    saving = true;
    notify();
    let result: CodeDraftResult;
    try {
      result = await save({
        html: sent.html,
        css: sent.css,
        baseVersion: base,
      });
    } catch {
      result = { status: 'unavailable' };
    }
    saving = false;
    if (disposed) return;
    if (result.status === 'ok') {
      base = result.draft.version;
      known = { html: result.draft.html, css: result.draft.css };
      if (unsynced()) schedule();
      else removeLocal();
    } else if (result.status === 'conflict') {
      conflict = result.draft;
    } else if (result.status === 'rateLimited') {
      retryAt = now() + result.retryAfterSeconds * 1000;
    }
    // Any other failure keeps the local copy; the next edit or retry() sends
    // it again.
    notify();
  }

  return {
    edit(next: CodeDraftContent) {
      latest = { html: next.html, css: next.css };
      schedule();
    },
    // Sends now (the online event, or a draft to sync on load).
    retry() {
      void flush();
    },
    // Opens the conflict view for a stale local copy found on load.
    openConflict(server: CodeDraft) {
      stop();
      conflict = server;
      notify();
    },
    // 'mine' saves the latest content on the server's version; 'theirs'
    // takes the server's draft, removes the local copy and returns it.
    resolve(choice: 'mine' | 'theirs'): CodeDraft | null {
      const server = conflict;
      if (!server) return null;
      conflict = null;
      base = server.version;
      known = { html: server.html, css: server.css };
      if (choice === 'theirs') {
        latest = { ...known };
        removeLocal();
        notify();
        return server;
      }
      notify();
      void flush();
      return null;
    },
    state(): CodeDraftSyncState {
      return { baseVersion: base, saving, conflict, unsynced: unsynced() };
    },
    dispose() {
      disposed = true;
      stop();
    },
  };
}
export type CodeDraftSync = ReturnType<typeof createCodeDraftSync>;

// The status line, the privacy hint and the conflict view.
export const codeDraftSyncText = {
  en: {
    synced: 'Saved to your account',
    syncing: 'Saving…',
    restored: 'Draft restored from your account',
    local: 'Not saved to your account yet. Kept on this device.',
    tooLarge: 'Too large to save to your account. Kept on this device.',
    conflict: 'This draft was changed on another device.',
    hint: 'Only you can see your draft.',
    conflictTitle: 'Two versions of this draft',
    conflictBody:
      'Choose which draft to keep. Nothing is overwritten until you choose.',
    thisDevice: 'This device',
    otherDevice: 'Other device',
    empty: '(empty)',
    keepMine: 'Keep mine',
    keepTheirs: "Keep the other device's",
  },
  ar: {
    synced: 'حُفظت في حسابك',
    syncing: 'جارٍ الحفظ…',
    restored: 'استُعيدت المسودة من حسابك',
    local: 'لم تُحفظ في حسابك بعد. محفوظة على هذا الجهاز.',
    tooLarge: 'أكبر من أن تُحفظ في حسابك. محفوظة على هذا الجهاز.',
    conflict: 'تم تعديل هذه المسودة على جهاز آخر.',
    hint: 'لا يرى مسودتك أحد غيرك.',
    conflictTitle: 'نسختان من هذه المسودة',
    conflictBody:
      'اختر المسودة التي تريد الاحتفاظ بها. لن يُستبدل شيء حتى تختار.',
    thisDevice: 'هذا الجهاز',
    otherDevice: 'الجهاز الآخر',
    empty: '(فارغة)',
    keepMine: 'الاحتفاظ بنسختي',
    keepTheirs: 'الاحتفاظ بنسخة الجهاز الآخر',
  },
} as const;
