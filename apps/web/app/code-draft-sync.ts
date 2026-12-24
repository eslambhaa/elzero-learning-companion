import { codeDraftFieldFits, type CodeDraft } from '@elzero/shared';

// #126: the code editor draft kept in the learner's account. Pure logic only
// (no React, no network): the check runner passes the server actions in.
// Drafts are inert text on the server; learner code runs only in the
// sandboxed preview in this browser.

// The result of loading or saving a draft through the API client.
// 'accountChanged': the session is no longer the account the editor opened
// with, so nothing was sent (#126 round 3).
export type CodeDraftError =
  | 'accountChanged'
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

// script is the JavaScript of a JS exercise (#125); an HTML/CSS draft has
// none, and a missing (or null) script equals an empty one.
export type CodeDraftContent = {
  html: string;
  css: string;
  script?: string | null;
};
export type CodeDraftBody = CodeDraftContent & { baseVersion: number };
export type CodeDraftSyncStatus =
  | 'accountChanged'
  | 'accountChangedUnsaved'
  | 'synced'
  | 'syncing'
  | 'restored'
  | 'local'
  | 'unsaved'
  | 'tooLarge'
  | 'conflict';

// Saves wait about two seconds after typing stops.
export const draftSyncDelayMs = 2000;
// When the account could not be read on load, it is read again this many
// times, after these waits, while a local copy fills the fields.
export const draftRecoverDelaysMs = [2000, 4000, 8000] as const;

// Runs a draft action only for the account the editor opened with (#126
// round 3). The page gives the editor its server-side user; each load and
// save reads the session user again first. Another account, or no expected
// account, gets 'accountChanged' and signed out gets 'unauthenticated', both
// without a request, so one learner's draft never goes to another's account.
export async function forEditorAccount(
  expectedUserId: unknown,
  currentUserId: () => Promise<string | null>,
  call: () => Promise<CodeDraftResult>,
): Promise<CodeDraftResult> {
  if (typeof expectedUserId !== 'string' || expectedUserId === '')
    return { status: 'accountChanged' };
  let current: string | null;
  try {
    current = await currentUserId();
  } catch {
    return { status: 'unavailable' };
  }
  if (current === null) return { status: 'unauthenticated' };
  if (current !== expectedUserId) return { status: 'accountChanged' };
  return call();
}

const sameContent = (a: CodeDraftContent, b: CodeDraftContent) =>
  a.html === b.html && a.css === b.css && (a.script ?? '') === (b.script ?? '');
// The content of a server draft: its script only when it has one.
const contentOf = (draft: {
  html: string;
  css: string;
  script?: string | null;
}): CodeDraftContent => ({
  html: draft.html,
  css: draft.css,
  ...(typeof draft.script === 'string' && { script: draft.script }),
});
const copyContent = (content: CodeDraftContent): CodeDraftContent => ({
  html: content.html,
  css: content.css,
  ...(typeof content.script === 'string' && { script: content.script }),
});

// Whether the server would store this content as sent: within the limit,
// with no NUL and no unpaired UTF-16 surrogate. Anything else stays local and
// is never sent, so it cannot be resent in a loop.
export const codeDraftSendable = ({ html, css, script }: CodeDraftContent) =>
  codeDraftFieldFits(html) &&
  codeDraftFieldFits(css) &&
  codeDraftFieldFits(script ?? '');

// An emptied account draft is kept at its version with empty text (#126
// round 2); for restoring it counts as no content.
export const codeDraftHasContent = ({ html, css, script }: CodeDraftContent) =>
  html !== '' || css !== '' || (script ?? '') !== '';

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

// The copy the sync starts from. Fields the learner edited before the sync
// started (the account draft still loading, or no submission yet) are that
// copy, based on no version: the stored local copy may not have caught up
// with them yet, and without them the sync would have nothing to send and
// count the fields as saved (#125). Otherwise the stored local copy.
export function codeDraftStartCopy<
  Local extends CodeDraftContent & { baseVersion: number | null },
>(
  local: Local | null,
  edited: CodeDraftContent | null,
): Local | (CodeDraftContent & { baseVersion: null }) | null {
  if (!edited) return local;
  return { ...copyContent(edited), baseVersion: null };
}

// The version the sync starts on: the account draft's when it loaded;
// otherwise the start copy's base, so typed fields (based on no version)
// start on 0. An older stored copy's base is never theirs: on that base a
// save would overwrite an account draft the learner never saw, where on 0
// it gets a conflict, and a later read opens the conflict view.
export function codeDraftStartBase(
  server: { version: number } | null,
  copy: { baseVersion: number | null } | null,
) {
  return server ? server.version : (copy?.baseVersion ?? 0);
}

// The server already holds the start copy's content ('clear'): the copy
// goes, and so does the record loaded from storage when typed fields
// replaced it (it is a different record, so removing the copy leaves it,
// and a later visit would show it as a conflict).
export function codeDraftClearLocal<Copy>(
  local: Copy | null,
  copy: Copy,
  removeLocal: (done: Copy) => unknown,
) {
  removeLocal(copy);
  if (local !== null && local !== copy) removeLocal(local);
}

// Whether the fields still need a save: the sync has unsent content, or the
// fields differ from the content the server confirmed (with no confirmed
// content, whenever they hold any). "Saved to your account" shows only
// when this is false, so it never shows for content no save sent (#125).
export function codeDraftUnsynced(
  state: Pick<CodeDraftSyncState, 'unsynced' | 'confirmed'>,
  fields: CodeDraftContent,
) {
  if (state.unsynced) return true;
  return state.confirmed
    ? !sameContent(fields, state.confirmed)
    : codeDraftHasContent(fields);
}

// The visible status: another account signed in (sync stopped; with a
// warning to copy the text first when the latest content is kept nowhere),
// then a conflict, then a save in flight, then content kept nowhere (the account
// has not confirmed it and the device write failed), then content the server
// would refuse, then content not yet confirmed.
export function codeDraftSyncStatus({
  accountChanged = false,
  conflict,
  syncing,
  unsynced,
  localFailed = false,
  html,
  css,
  script,
}: {
  accountChanged?: boolean;
  conflict: boolean;
  syncing: boolean;
  unsynced: boolean;
  // The last write of the local copy failed (storage blocked or full).
  localFailed?: boolean;
  html: string;
  css: string;
  script?: string;
}): Exclude<CodeDraftSyncStatus, 'restored'> {
  if (accountChanged)
    return localFailed && unsynced ? 'accountChangedUnsaved' : 'accountChanged';
  if (conflict) return 'conflict';
  if (syncing) return 'syncing';
  if (localFailed && unsynced) return 'unsaved';
  if (!codeDraftSendable({ html, css, script })) return 'tooLarge';
  return unsynced ? 'local' : 'synced';
}

export type CodeDraftSyncState = {
  // The last version the server confirmed, and its content when known.
  baseVersion: number;
  confirmed: CodeDraftContent | null;
  saving: boolean;
  // The server's draft while the conflict view is open.
  conflict: CodeDraft | null;
  // This device's content, taken when the conflict view opened (from a 409
  // on any save or from a stale local copy on load).
  mine: CodeDraftContent | null;
  // The latest content differs from what the server confirmed, or a save
  // of it got no answer.
  unsynced: boolean;
  // Another account signed in: the sync stopped for this editor.
  accountChanged: boolean;
  // "Keep the other device's" is checking the account.
  resolving: boolean;
  // That choice could not finish; the view stays open to try again.
  resolveFailed: boolean;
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
    a.confirmed === b.confirmed &&
    a.saving === b.saving &&
    a.conflict === b.conflict &&
    a.mine === b.mine &&
    a.unsynced === b.unsynced &&
    a.accountChanged === b.accountChanged &&
    a.resolving === b.resolving &&
    a.resolveFailed === b.resolveFailed
  );
}

// Whether the local copy must stay: the content is not confirmed yet, a save
// is in flight that may still replace what the server holds, or the sync
// stopped because another account signed in.
export const codeDraftKeepLocal = (
  state: Pick<CodeDraftSyncState, 'saving' | 'unsynced'> &
    Partial<Pick<CodeDraftSyncState, 'accountChanged'>>,
) => state.unsynced || state.saving || state.accountChanged === true;

// What removing the local copy did: removed (or there was none), left
// because another tab wrote it, or failed (storage blocked).
export type LocalDraftRemoval = 'removed' | 'notMine' | 'failed';

// Autosave: one save in flight at a time, based on the last confirmed
// version; edits made during a save go with the next one. A conflict stops
// autosave until the learner chooses. The local copy is removed only once
// the server accepts the latest content (removeLocal gets that content, so
// the page can leave a copy another tab wrote since). When the confirmed
// version moves on while newer content is still unsent, rebaseLocal gets the
// new version and that content, so only a local copy holding it moves. A 429 schedules one retry at Retry-After.
// A save with no answer (unavailable) may still have been stored, so its
// content stays unconfirmed until a later save settles it. 'accountChanged'
// stops the sync for good and keeps the local copy.
export function createCodeDraftSync({
  baseVersion,
  confirmed = null,
  content = null,
  save,
  load,
  removeLocal,
  rebaseLocal,
  onChange,
  delayMs = draftSyncDelayMs,
  recoverDelaysMs = draftRecoverDelaysMs,
  now = () => Date.now(),
}: {
  baseVersion: number;
  // The content of that version, when known.
  confirmed?: CodeDraftContent | null;
  // Content not yet confirmed (a local copy), sent with the next save.
  content?: CodeDraftContent | null;
  save: (body: CodeDraftBody) => Promise<CodeDraftResult>;
  // Reads the account draft again ("Keep the other device's", and a load
  // that failed).
  load?: () => Promise<CodeDraftResult>;
  removeLocal: (accepted: CodeDraftContent) => LocalDraftRemoval | void;
  // `expected` is the unsent content the new version is the base for.
  rebaseLocal?: (baseVersion: number, expected: CodeDraftContent) => void;
  onChange?: () => void;
  delayMs?: number;
  recoverDelaysMs?: readonly number[];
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
  let recoverTimer: ReturnType<typeof setTimeout> | undefined;
  // A save got no answer: the server may hold what it sent.
  let unconfirmed = false;
  // An edit arrived while the current save was in flight.
  let editedDuringSave = false;
  let accountChanged = false;
  let resolving = false;
  let resolveFailed = false;

  const unsynced = () =>
    latest !== null &&
    (unconfirmed || known === null || !sameContent(latest, known));
  const notify = () => {
    if (!disposed) onChange?.();
  };
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const stopRecover = () => {
    if (recoverTimer !== undefined) clearTimeout(recoverTimer);
    recoverTimer = undefined;
  };
  const schedule = (delay = delayMs) => {
    stop();
    if (disposed || saving || conflict || accountChanged) return;
    timer = setTimeout(() => void flush(), delay);
  };
  // Another account signed in: nothing more is sent or read for this
  // editor, the conflict view closes, and the local copy stays as it is.
  const halt = () => {
    accountChanged = true;
    stop();
    stopRecover();
    conflict = null;
    mine = null;
    resolving = false;
    resolveFailed = false;
  };
  // The server holds `draft` at its version: confirm it, then remove the
  // local copy, or send what is still newer on that version.
  const accept = (draft: CodeDraft) => {
    const held = contentOf(draft);
    base = draft.version;
    known = held;
    unconfirmed = false;
    if (latest && unsynced()) {
      rebaseLocal?.(base, latest);
      schedule();
    } else removeLocal(latest ?? held);
  };
  // Opens the conflict view and keeps this device's content beside it.
  const open = (server: CodeDraft) => {
    stop();
    stopRecover();
    conflict = server;
    mine = latest ? copyContent(latest) : { html: '', css: '' };
    resolveFailed = false;
  };
  // A load that worked after the first one failed: the same rule as on a
  // normal load, for the content the fields hold now.
  const reconcile = (server: CodeDraft) => {
    if (!latest) {
      base = server.version;
      known = contentOf(server);
      return;
    }
    const choice = codeDraftRestore({ ...latest, baseVersion: base }, server);
    // A save with no answer may still be stored after this read, so a read
    // that matches the fields does not settle it: the content stays
    // unconfirmed and is sent on the version read (#126 round 4).
    if (choice === 'clear' && !unconfirmed) accept(server);
    else if (choice === 'clear' || choice === 'sync') {
      const moved = base !== server.version;
      base = server.version;
      known = contentOf(server);
      if (moved) rebaseLocal?.(base, latest);
      schedule();
    } else open(server);
  };

  async function flush() {
    stop();
    if (disposed || saving || conflict || accountChanged) return;
    if (!latest || !unsynced()) return;
    if (!codeDraftSendable(latest)) return;
    const wait = retryAt - now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    const sent = latest;
    saving = true;
    editedDuringSave = false;
    notify();
    let result: CodeDraftResult;
    try {
      result = await save({ ...copyContent(sent), baseVersion: base });
    } catch {
      result = { status: 'unavailable' };
    }
    saving = false;
    const editedSince = editedDuringSave;
    editedDuringSave = false;
    if (disposed) return;
    // Another account signed in while this save was in flight (a recovery
    // read found it): the sync stays stopped, so a late answer, a 409
    // included, changes nothing (#126 round 4).
    if (accountChanged) {
      notify();
      return;
    }
    if (result.status === 'accountChanged') {
      halt();
    } else if (result.status === 'ok') {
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
    } else {
      // No answer: the save may have been stored. Its content stays
      // unconfirmed, so the next save goes out (on the confirmed version)
      // even if the fields go back to the confirmed content; if the lost
      // save was stored, that save gets a conflict.
      if (result.status === 'unavailable' || result.status === 'failed')
        unconfirmed = true;
      // An edit made during this save is sent once. Without a new edit, a
      // failure is not retried in a loop; the next edit, the online event
      // or retry() sends again.
      if (editedSince) schedule();
    }
    notify();
  }

  // Still waiting for the account to be read after a failed load.
  const recovering = () =>
    !disposed && !accountChanged && conflict === null && known === null;

  return {
    edit(next: CodeDraftContent) {
      latest = copyContent(next);
      if (saving) editedDuringSave = true;
      schedule();
    },
    // Sends now (the online event, or a draft to sync on load).
    retry() {
      void flush();
    },
    // The load found another account signed in: stop before any save.
    stopForOtherAccount() {
      halt();
      notify();
    },
    // Opens the conflict view for a stale local copy found on load.
    openConflict(server: CodeDraft) {
      open(server);
      notify();
    },
    // The first load failed and a local copy filled the fields: reads the
    // account again a few times with growing waits, then applies the load
    // rule. Stops once a save settles the version, a conflict opens,
    // another account signs in, or on dispose.
    recover() {
      if (!load) return;
      stopRecover();
      let attempt = 0;
      const next = () => {
        if (attempt >= recoverDelaysMs.length) return;
        const wait = recoverDelaysMs[attempt];
        attempt += 1;
        recoverTimer = setTimeout(() => {
          recoverTimer = undefined;
          if (!recovering()) return;
          void load()
            .catch((): CodeDraftResult => ({ status: 'unavailable' }))
            .then((result) => {
              if (!recovering()) return;
              if (result.status === 'accountChanged') {
                halt();
                notify();
              } else if (result.status === 'ok' && !saving) {
                reconcile(result.draft);
                notify();
              } else next();
            });
        }, wait);
      };
      next();
    },
    // 'mine' saves the latest content on the server's version (a new 409
    // opens the view again). 'theirs' first reads the account again: a
    // newer draft than the one shown reopens the view with it; otherwise
    // the local copy is removed and the server's draft is returned. When the
    // read or the removal fails, the view stays open with resolveFailed.
    async resolve(choice: 'mine' | 'theirs'): Promise<CodeDraft | null> {
      const server = conflict;
      if (!server || resolving || accountChanged) return null;
      if (choice === 'mine') {
        conflict = null;
        mine = null;
        resolveFailed = false;
        base = server.version;
        known = contentOf(server);
        unconfirmed = false;
        if (latest && unsynced()) rebaseLocal?.(base, latest);
        else removeLocal(latest ?? known);
        notify();
        void flush();
        return null;
      }
      resolving = true;
      resolveFailed = false;
      notify();
      let taken = server;
      if (load) {
        let result: CodeDraftResult;
        try {
          result = await load();
        } catch {
          result = { status: 'unavailable' };
        }
        resolving = false;
        if (disposed || conflict !== server) return null;
        if (result.status === 'accountChanged') {
          halt();
          notify();
          return null;
        }
        if (result.status !== 'ok') {
          resolveFailed = true;
          notify();
          return null;
        }
        if (result.draft.version !== server.version) {
          // Another device saved while the view was open. When it saved
          // this device's content, the view closes once the local copy is
          // removed; if the removal fails, the view stays open with the
          // error and the choice can be tried again (#126 round 4).
          if (latest !== null && sameContent(result.draft, latest)) {
            if (removeLocal(latest) === 'failed') {
              resolveFailed = true;
              notify();
              return null;
            }
            conflict = null;
            mine = null;
            resolveFailed = false;
            unconfirmed = false;
            base = result.draft.version;
            known = contentOf(result.draft);
          } else open(result.draft);
          notify();
          return null;
        }
        taken = result.draft;
      }
      resolving = false;
      const held = contentOf(taken);
      const dropped = latest ?? mine ?? held;
      if (removeLocal(dropped) === 'failed') {
        resolveFailed = true;
        notify();
        return null;
      }
      conflict = null;
      mine = null;
      resolveFailed = false;
      unconfirmed = false;
      base = taken.version;
      known = held;
      latest = copyContent(held);
      notify();
      return taken;
    },
    state(): CodeDraftSyncState {
      return {
        baseVersion: base,
        confirmed: known,
        saving,
        conflict,
        mine,
        unsynced: unsynced(),
        accountChanged,
        resolving,
        resolveFailed,
      };
    },
    dispose() {
      disposed = true;
      stop();
      stopRecover();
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
    accountChanged: 'You signed in to another account. Reload to continue.',
    accountChangedUnsaved:
      'You signed in to another account. Your latest changes are not saved; copy them before you reload.',
    hint: 'Only you can see your draft.',
    conflictTitle: 'Two versions of this draft',
    conflictBody:
      'Choose which draft to keep. Nothing is overwritten until you choose.',
    thisDevice: 'This device',
    otherDevice: 'Other device',
    empty: '(empty)',
    keepMine: 'Keep mine',
    keepTheirs: "Keep the other device's",
    resolveFailed:
      "Could not keep the other device's draft. This device's copy is kept. Try again.",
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
    accountChanged: 'سجّلت الدخول إلى حساب آخر. أعد تحميل الصفحة للمتابعة.',
    accountChangedUnsaved:
      'سجّلت الدخول إلى حساب آخر. آخر تغييراتك غير محفوظة؛ انسخها قبل أن تعيد تحميل الصفحة.',
    hint: 'لا يرى مسودتك أحد غيرك.',
    conflictTitle: 'نسختان من هذه المسودة',
    conflictBody:
      'اختر المسودة التي تريد الاحتفاظ بها. لن يُستبدل شيء حتى تختار.',
    thisDevice: 'هذا الجهاز',
    otherDevice: 'الجهاز الآخر',
    empty: '(فارغة)',
    keepMine: 'الاحتفاظ بنسختي',
    keepTheirs: 'الاحتفاظ بنسخة الجهاز الآخر',
    resolveFailed:
      'تعذّر الاحتفاظ بنسخة الجهاز الآخر. نسخة هذا الجهاز محفوظة. حاول مرة أخرى.',
  },
} as const;
