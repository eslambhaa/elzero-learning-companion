import { codeDraftFieldFits, type CodeDraft } from '@elzero/shared';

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
  | 'synced'
  | 'syncing'
  | 'restored'
  | 'local'
  | 'unsaved'
  | 'tooLarge'
  | 'conflict';

// Saves wait about two seconds after typing stops.
export const draftSyncDelayMs = 2000;

const sameContent = (a: CodeDraftContent, b: CodeDraftContent) =>
  a.html === b.html && a.css === b.css;

// Whether the server would store this content as sent: within the limit,
// with no NUL and no unpaired UTF-16 surrogate. Anything else stays local and
// is never sent, so it cannot be resent in a loop.
export const codeDraftSendable = ({ html, css }: CodeDraftContent) =>
  codeDraftFieldFits(html) && codeDraftFieldFits(css);

// An emptied account draft is kept at its version with empty text (#126
// round 2); for restoring it counts as no content.
export const codeDraftHasContent = ({ html, css }: CodeDraftContent) =>
  html !== '' || css !== '';

// What to do with the local copy once the server draft is known: fill the
// fields from the server, nothing, remove the local copy (the server already
// has its content), fill from the local copy and save it (it was based on
// the server's version, or it is a 35a draft and the server has none), or
// open the conflict view. An emptied server draft fills nothing.
export function codeDraftRestore(
  local: (CodeDraftContent & { baseVersion: number | null }) | null,
  server: CodeDraftContent & { version: number },
): 'none' | 'server' | 'clear' | 'sync' | 'conflict' {
  if (!local)
    return server.version > 0 && codeDraftHasContent(server)
      ? 'server'
      : 'none';
  if (sameContent(local, server)) return 'clear';
  if (
    local.baseVersion === server.version ||
    (local.baseVersion === null && server.version === 0)
  )
    return 'sync';
  return 'conflict';
}

// The visible status: a conflict, then a save in flight, then content kept
// nowhere (the account has not confirmed it and the device write failed),
// then content the server would refuse, then content not yet confirmed.
export function codeDraftSyncStatus({
  conflict,
  syncing,
  unsynced,
  localFailed = false,
  html,
  css,
}: {
  conflict: boolean;
  syncing: boolean;
  unsynced: boolean;
  // The last write of the local copy failed (storage blocked or full).
  localFailed?: boolean;
  html: string;
  css: string;
}): Exclude<CodeDraftSyncStatus, 'restored'> {
  if (conflict) return 'conflict';
  if (syncing) return 'syncing';
  if (localFailed && unsynced) return 'unsaved';
  if (!codeDraftSendable({ html, css })) return 'tooLarge';
  return unsynced ? 'local' : 'synced';
}

export type CodeDraftSyncState = {
  // The last version the server confirmed.
  baseVersion: number;
  saving: boolean;
  // The server's draft while the conflict view is open.
  conflict: CodeDraft | null;
  // This device's content, taken when the conflict view opened (from a 409
  // on any save or from a stale local copy on load).
  mine: CodeDraftContent | null;
  // The latest content differs from what the server confirmed.
  unsynced: boolean;
};

// Whether two states would show the same thing, so the page renders again
// only when something visible changed.
export function sameCodeDraftSyncState(
  a: CodeDraftSyncState | null,
  b: CodeDraftSyncState | null,
) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.baseVersion === b.baseVersion &&
    a.saving === b.saving &&
    a.conflict === b.conflict &&
    a.mine === b.mine &&
    a.unsynced === b.unsynced
  );
}

// Whether the local copy must stay: the content is not confirmed yet, or a
// save is in flight that may still replace what the server holds.
export const codeDraftKeepLocal = (
  state: Pick<CodeDraftSyncState, 'saving' | 'unsynced'>,
) => state.unsynced || state.saving;

// Autosave: one save in flight at a time, based on the last confirmed
// version; edits made during a save go with the next one. A conflict stops
// autosave until the learner chooses. The local copy is removed only once
// the server accepts the latest content (removeLocal gets that content, so
// the page can leave a copy another tab wrote since). When the confirmed
// version moves on while newer content is still unsent, rebaseLocal gets the
// new version for the local copy. A 429 schedules one retry at Retry-After.
export function createCodeDraftSync({
  baseVersion,
  confirmed = null,
  content = null,
  save,
  removeLocal,
  rebaseLocal,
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
  removeLocal: (accepted: CodeDraftContent) => void;
  rebaseLocal?: (baseVersion: number) => void;
  onChange?: () => void;
  delayMs?: number;
  now?: () => number;
}) {
  let base = baseVersion;
  let known = confirmed;
  let latest = content;
  let saving = false;
  let conflict: CodeDraft | null = null;
  let mine: CodeDraftContent | null = null;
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
  // The server holds `draft` at its version: confirm it, then remove the
  // local copy, or send what is still newer on that version.
  const accept = (draft: CodeDraft) => {
    const held = { html: draft.html, css: draft.css };
    base = draft.version;
    known = held;
    if (unsynced()) {
      rebaseLocal?.(base);
      schedule();
    } else removeLocal(latest ?? held);
  };
  // Opens the conflict view and keeps this device's content beside it.
  const open = (server: CodeDraft) => {
    stop();
    conflict = server;
    mine = latest ? { ...latest } : { html: '', css: '' };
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
      accept(result.draft);
    } else if (result.status === 'conflict') {
      // A conflict whose draft is the content sent, or the latest content
      // (the first-save race, or two tabs saving the same text), is not a
      // choice: that content is on the server already.
      if (
        sameContent(result.draft, sent) ||
        (latest !== null && sameContent(result.draft, latest))
      )
        accept(result.draft);
      else open(result.draft);
    } else if (result.status === 'rateLimited') {
      retryAt = now() + result.retryAfterSeconds * 1000;
      // One retry when the wait is over; dispose and a conflict cancel it.
      schedule(Math.max(0, retryAt - now()));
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
      open(server);
      notify();
    },
    // 'mine' saves the latest content on the server's version (a new 409
    // opens the view again); 'theirs' takes the server's draft, removes the
    // local copy and returns it.
    resolve(choice: 'mine' | 'theirs'): CodeDraft | null {
      const server = conflict;
      if (!server) return null;
      const kept = mine;
      const held = { html: server.html, css: server.css };
      conflict = null;
      mine = null;
      base = server.version;
      known = held;
      if (choice === 'theirs') {
        const dropped = latest ?? kept ?? held;
        latest = { ...held };
        removeLocal(dropped);
        notify();
        return server;
      }
      if (unsynced()) rebaseLocal?.(base);
      else removeLocal(latest ?? held);
      notify();
      void flush();
      return null;
    },
    state(): CodeDraftSyncState {
      return {
        baseVersion: base,
        saving,
        conflict,
        mine,
        unsynced: unsynced(),
      };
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
    unsaved:
      'Not saved yet. Could not keep a copy on this device either. Stay on this page until it is saved.',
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
    unsaved:
      'لم تُحفظ بعد، وتعذّر الاحتفاظ بنسخة على هذا الجهاز أيضًا. ابقَ في هذه الصفحة حتى تُحفظ.',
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
