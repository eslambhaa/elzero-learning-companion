import { assignmentKeySchema, gradingLimits } from '@elzero/shared';
import { contentBytes } from './check-runner';

// #35 (35a): the small HTML/CSS code editor in the assignment check runner.
// Pure logic only. Learner code runs only in this browser, in the sandboxed
// preview. A local copy of the draft is kept here until the learner's account
// has it (#126, code-draft-sync.ts); the server stores it as inert text.

export const indentUnit = '  ';

// The preview updates after typing pauses; the draft is saved a bit later.
export const previewDelayMs = 300;
export const draftSaveDelayMs = 500;

export type Edit = { value: string; start: number; end: number };

const lineStartOf = (value: string, index: number) =>
  value.lastIndexOf('\n', index - 1) + 1;

// The start of every line the caret or selection touches. A selection that
// ends right after a line break does not touch the line after it.
function touchedLineStarts(value: string, start: number, end: number) {
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const starts = [lineStartOf(value, start)];
  for (let i = value.indexOf('\n', starts[0]); i >= 0 && i < last;) {
    starts.push(i + 1);
    i = value.indexOf('\n', i + 1);
  }
  return starts;
}

// Tab. A caret, or a selection inside one line, is replaced by the indent
// unit. A selection across lines indents every line it touches and keeps
// the same text selected.
export function applyIndent(value: string, start: number, end: number): Edit {
  if (start === end || !value.slice(start, end).includes('\n')) {
    const at = start + indentUnit.length;
    return {
      value: value.slice(0, start) + indentUnit + value.slice(end),
      start: at,
      end: at,
    };
  }
  const starts = touchedLineStarts(value, start, end);
  let next = value;
  for (const at of [...starts].reverse())
    next = next.slice(0, at) + indentUnit + next.slice(at);
  return {
    value: next,
    start: start + indentUnit.length,
    end: end + indentUnit.length * starts.length,
  };
}

// Shift+Tab. Removes up to one indent unit of leading spaces from every
// touched line. The selection keeps the same text and never moves before the
// start of its line.
export function applyOutdent(value: string, start: number, end: number): Edit {
  const starts = touchedLineStarts(value, start, end);
  let next = value;
  let newStart = start;
  let newEnd = end;
  for (const at of [...starts].reverse()) {
    let removed = 0;
    while (removed < indentUnit.length && value[at + removed] === ' ')
      removed += 1;
    if (!removed) continue;
    next = next.slice(0, at) + next.slice(at + removed);
    if (at <= start) newStart -= Math.min(removed, start - at);
    if (at <= end) newEnd -= Math.min(removed, end - at);
  }
  return { value: next, start: newStart, end: newEnd };
}

export type TabKey = {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  isComposing: boolean;
  readOnly: boolean;
  escaped: boolean;
};

// What a key press does in the field. 'leave' keeps the browser's Tab, so
// focus moves on (WCAG 2.1.2 No Keyboard Trap).
export function tabAction(
  event: TabKey,
): 'indent' | 'outdent' | 'leave' | 'none' {
  if (event.key !== 'Tab') return 'none';
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.isComposing ||
    event.readOnly ||
    event.escaped
  )
    return 'leave';
  return event.shiftKey ? 'outdent' : 'indent';
}

// Esc switches Tab off until another key is typed (or the field loses
// focus). Tab and Shift keep the current state, so Esc, Shift+Tab works.
export function nextEscaped(escaped: boolean, key: string) {
  if (key === 'Escape') return true;
  if (key === 'Tab' || key === 'Shift') return escaped;
  return false;
}

export const lineCount = (value: string) => value.split('\n').length;

export const gutterText = (lines: number) =>
  Array.from({ length: Math.max(1, lines) }, (_, i) => String(i + 1)).join(
    '\n',
  );

export type PreviewState = 'empty' | 'tooLarge' | 'ready';

export function previewState(html: string, css: string): PreviewState {
  if (!/\S/.test(html) && !/\S/.test(css)) return 'empty';
  if (contentBytes(html, css) > gradingLimits.maxSubmissionBytes)
    return 'tooLarge';
  return 'ready';
}

// The local copy of the draft, kept per learner and assignment until the
// server accepts it (#126). baseVersion is the last version the server
// confirmed; a draft written before #126 has none and reads as null.
// writeId names one local write (#126 round 3), so a tab can tell its own
// record from another tab's with the same text; an older record has none.
// script is the JavaScript of a JS exercise (#125); an HTML/CSS draft has
// none.
export type CodeDraft = {
  html: string;
  css: string;
  script?: string;
  savedAt: string;
  baseVersion: number | null;
  writeId: string | null;
};
export type DraftStatus = 'restored' | 'saved' | 'unsaved' | 'off';
type DraftStorage = Pick<Storage, 'getItem' | 'setItem'>;
type DraftContent = {
  html: string;
  css: string;
  script?: string;
  baseVersion?: number | null;
  writeId?: string;
};

const maxWriteIdLength = 100;

// A random id for one local write. randomUUID where the browser has it,
// otherwise random base-36 text (unique enough to tell two tabs apart).
export function newDraftWriteId(
  random: { randomUUID?: () => string } | undefined = globalThis.crypto,
) {
  try {
    if (typeof random?.randomUUID === 'function') return random.randomUUID();
  } catch {
    // Fall through to the fallback below.
  }
  const part = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${part()}${part()}${part()}`;
}

export function codeDraftKey(scope: string | null, assignmentKey: string) {
  if (!scope || !assignmentKeySchema.safeParse(assignmentKey).success)
    return null;
  return `elzero-code-draft:${scope}:${assignmentKey}`;
}

// The draft status shown before any read or write. "Sign in" is shown only
// when no one is signed in; a signed-in learner on a route whose id is not a
// valid assignment key sees no status at all.
export function initialDraftStatus(scope: string | null): DraftStatus | null {
  return scope ? null : 'off';
}

// A debounced draft write that can also be flushed at once, so the last
// edits survive pagehide, unmount and client navigation.
export function createDraftWriter(
  write: (key: string, draft: DraftContent) => boolean,
  report: (saved: boolean) => void,
  delayMs: number,
) {
  let pending: { key: string; draft: DraftContent } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const flush = (notify = true) => {
    stop();
    const next = pending;
    pending = null;
    if (!next) return;
    const saved = write(next.key, next.draft);
    if (notify) report(saved);
  };
  return {
    schedule(key: string, draft: DraftContent) {
      stop();
      pending = { key, draft };
      timer = setTimeout(() => flush(), delayMs);
    },
    // Moves a pending write to a newer confirmed version (#126) without
    // restarting its delay, only while it holds `expected` (the content the
    // version is confirmed for). False when nothing such is pending.
    rebase(baseVersion: number, expected: Content) {
      if (!pending || !sameText(pending.draft, expected)) return false;
      pending = { key: pending.key, draft: { ...pending.draft, baseVersion } };
      return true;
    },
    cancel() {
      stop();
      pending = null;
    },
    flush,
  };
}

// Anything that is not a well-formed draft is ignored.
export function parseCodeDraft(raw: string | null): CodeDraft | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return null;
    const { html, css, script, savedAt, baseVersion, writeId } =
      value as Record<string, unknown>;
    if (
      typeof html !== 'string' ||
      typeof css !== 'string' ||
      typeof savedAt !== 'string' ||
      (script !== undefined && typeof script !== 'string')
    )
      return null;
    const code = typeof script === 'string' ? { script } : {};
    // A missing or malformed write id reads as none: the record stays
    // readable, but no tab owns it unless it read it on load.
    const id =
      typeof writeId === 'string' &&
      writeId.length > 0 &&
      writeId.length <= maxWriteIdLength
        ? writeId
        : null;
    if (baseVersion === undefined || baseVersion === null)
      return { html, css, ...code, savedAt, baseVersion: null, writeId: id };
    if (
      typeof baseVersion !== 'number' ||
      !Number.isInteger(baseVersion) ||
      baseVersion < 0
    )
      return null;
    return { html, css, ...code, savedAt, baseVersion, writeId: id };
  } catch {
    return null;
  }
}

// Storage that throws (blocked or full) reads as no draft.
export function readCodeDraft(
  storage: Pick<Storage, 'getItem'>,
  key: string | null,
) {
  if (!key) return null;
  try {
    return parseCodeDraft(storage.getItem(key));
  } catch {
    return null;
  }
}

// True when the draft was stored. A failed write never throws.
export function writeCodeDraft(
  storage: DraftStorage,
  key: string | null,
  draft: DraftContent,
) {
  if (!key) return false;
  try {
    const value = {
      html: draft.html,
      css: draft.css,
      ...(typeof draft.script === 'string' && { script: draft.script }),
      savedAt: new Date().toISOString(),
      ...(typeof draft.baseVersion === 'number' && {
        baseVersion: draft.baseVersion,
      }),
      ...(typeof draft.writeId === 'string' && { writeId: draft.writeId }),
    };
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// Removes the local copy once the server has its content. Never throws.
export function removeCodeDraft(
  storage: Pick<Storage, 'removeItem'>,
  key: string | null,
) {
  if (!key) return;
  try {
    storage.removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}

// A missing script (an HTML/CSS draft) equals an empty one.
type Content = { html: string; css: string; script?: string | null };
const sameText = (a: Content, b: Content) =>
  a.html === b.html && a.css === b.css && (a.script ?? '') === (b.script ?? '');
const withScript = (content: Content) =>
  typeof content.script === 'string' ? { script: content.script } : {};

// One local record, by its write id and content.
export type DraftRecordRef = Content & { writeId: string | null };
// The local records this tab may change (#126 round 3): the one it read when
// it loaded and its own last write. Two tabs of one assignment share the key;
// each write gets a new random id, so equal text is not enough to own a
// record. An older record with no id is owned only by a tab that read it.
export type DraftOwner = {
  loaded: DraftRecordRef | null;
  last: DraftRecordRef | null;
};
export const newDraftOwner = (): DraftOwner => ({ loaded: null, last: null });

const isRecord = (stored: CodeDraft, ref: DraftRecordRef | null) =>
  ref !== null && stored.writeId === ref.writeId && sameText(stored, ref);
// The reference to a record read from storage, its script included (a JS
// record whose script is left out never matches its own reference).
export const codeDraftLoadedRef = (stored: CodeDraft): DraftRecordRef => ({
  html: stored.html,
  css: stored.css,
  ...withScript(stored),
  writeId: stored.writeId,
});
export const ownsCodeDraft = (stored: CodeDraft, owner: DraftOwner) =>
  isRecord(stored, owner.loaded) || isRecord(stored, owner.last);

// Writes the local copy under a new write id; on success it becomes this
// tab's last write. A failed write never throws.
export function writeOwnCodeDraft(
  storage: DraftStorage,
  key: string | null,
  owner: DraftOwner,
  draft: DraftContent,
  writeId = newDraftWriteId(),
) {
  const written = writeCodeDraft(storage, key, { ...draft, writeId });
  if (written)
    owner.last = {
      html: draft.html,
      css: draft.css,
      ...withScript(draft),
      writeId,
    };
  return written;
}

export type RemoveDraftResult = 'removed' | 'notMine' | 'failed';

// Removes the local copy when this tab is done with `done` (the content the
// server accepted, or the content dropped for the other device's). Only a
// record this tab owns goes, and only while it holds `done` or is this tab's
// own last write (nothing newer was written since). A copy another tab wrote
// stays: 'notMine'. 'removed' also covers no copy at all. 'failed' when the
// storage could not be read or changed. A tab that never read or wrote a
// record (or removed its own already) owns nothing here: 'notMine' without
// touching the storage, so blocked storage cannot fail it (#126 round 4).
// Never throws.
export function removeOwnCodeDraft(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null,
  key: string | null,
  owner: DraftOwner,
  done: Content,
): RemoveDraftResult {
  if (!key) return 'removed';
  if (owner.loaded === null && owner.last === null) return 'notMine';
  if (!storage) return 'failed';
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return 'failed';
  }
  if (raw === null) return 'removed';
  const stored = parseCodeDraft(raw);
  if (
    !stored ||
    !ownsCodeDraft(stored, owner) ||
    !(sameText(stored, done) || isRecord(stored, owner.last))
  )
    return 'notMine';
  try {
    storage.removeItem(key);
  } catch {
    return 'failed';
  }
  if (isRecord(stored, owner.loaded)) owner.loaded = null;
  if (isRecord(stored, owner.last)) owner.last = null;
  return 'removed';
}

// Moves a kept local copy this tab owns to the version the server confirmed
// since it was written (as a new write of this tab), only while it holds
// `expected`, the content that is still unsent on that version. A copy
// another tab wrote is left, and so is an older copy of this tab's (the
// latest local write failed): moving that one would let its older text
// autosave over the account on the next load without a conflict (#126
// round 5). True when the copy holds the new version.
export function rebaseOwnCodeDraft(
  storage: DraftStorage,
  key: string | null,
  owner: DraftOwner,
  baseVersion: number,
  expected: Content,
) {
  const stored = readCodeDraft(storage, key);
  if (!stored || !ownsCodeDraft(stored, owner)) return false;
  if (!sameText(stored, expected)) return false;
  if (stored.baseVersion === baseVersion) return true;
  const wasLoaded = isRecord(stored, owner.loaded);
  const written = writeOwnCodeDraft(storage, key, owner, {
    html: stored.html,
    css: stored.css,
    ...withScript(stored),
    baseVersion,
  });
  if (written && wasLoaded) owner.loaded = null;
  return written;
}

// The page's localStorage, or null where reading it throws (blocked).
export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const codeEditorText = {
  en: {
    tabHint: 'Tab adds spaces. To leave the editor, press Esc, then Tab.',
    previewTitle: 'Live preview',
    previewNote: 'Preview shows your HTML and CSS only. Scripts do not run.',
    previewEmpty: 'Your preview appears here as you type.',
    previewTooLarge: 'Your code is over the 1 MB preview limit.',
    draftRestored: 'Draft restored from this device',
    draftSaved: 'Draft saved on this device',
    draftUnsaved: 'Could not save the draft on this device',
    draftOff: 'Sign in to keep a draft on this device',
  },
  ar: {
    tabHint: 'يضيف Tab مسافات. للخروج من المحرر اضغط Esc ثم Tab.',
    previewTitle: 'معاينة مباشرة',
    previewNote: 'تعرض المعاينة HTML وCSS فقط. الـ scripts لا تعمل هنا.',
    previewEmpty: 'تظهر المعاينة هنا أثناء الكتابة.',
    previewTooLarge: 'حجم الكود أكبر من حد المعاينة (1 ميجابايت).',
    draftRestored: 'استُعيدت المسودة من هذا الجهاز',
    draftSaved: 'حُفظت المسودة على هذا الجهاز',
    draftUnsaved: 'تعذّر حفظ المسودة على هذا الجهاز',
    draftOff: 'سجّل الدخول للاحتفاظ بمسودة على هذا الجهاز',
  },
} as const;

export const draftStatusText = {
  restored: 'draftRestored',
  saved: 'draftSaved',
  unsaved: 'draftUnsaved',
  off: 'draftOff',
} as const satisfies Record<DraftStatus, keyof (typeof codeEditorText)['en']>;
