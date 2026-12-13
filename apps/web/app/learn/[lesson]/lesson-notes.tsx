'use client';
import React from 'react';
import type { LessonNote } from '@elzero/shared';
import {
  draftKey,
  mergeText,
  noteStatus,
  parseDraft,
  restoreDecision,
  type NoteDraft,
  type NoteResult,
  type NoteStatus,
} from '../../note-sync';
import type { Locale } from '../../preferences';

// The server actions in ./actions, passed down by the page.
export type NoteActions = {
  save: (key: string, body: unknown) => Promise<NoteResult>;
  reload: (key: string) => Promise<NoteResult>;
};

const text = {
  en: {
    title: 'Private notes',
    hint: 'Only you can see these notes.',
    label: 'Your notes for this lesson',
    status: {
      saved: 'Saved',
      unsaved: 'Unsaved changes',
      saving: 'Saving…',
      failed: 'Not saved.',
      offline: 'Offline. Your draft is kept on this device.',
      conflict: 'This note was changed on another device.',
    },
    retry: 'Retry',
    loadFailed: 'Your notes could not be loaded. Try again before editing.',
    localDraft: 'Draft kept on this device',
    conflictTitle: 'Two versions of this note',
    conflictBody:
      'Choose which text to keep. Nothing is overwritten until you choose.',
    thisDevice: 'This device',
    otherDevice: 'Other device',
    empty: '(empty)',
    keepMine: 'Keep mine',
    keepTheirs: "Keep the other device's",
    merge: 'Merge',
    leave:
      'Your note has changes that are not saved yet. Leave this lesson anyway?',
  },
  ar: {
    title: 'ملاحظاتك الخاصة',
    hint: 'لا يرى هذه الملاحظات أحد غيرك.',
    label: 'ملاحظاتك على هذا الدرس',
    status: {
      saved: 'تم الحفظ',
      unsaved: 'تغييرات غير محفوظة',
      saving: 'جارٍ الحفظ…',
      failed: 'لم يتم الحفظ.',
      offline: 'لا يوجد اتصال. مسودتك محفوظة على هذا الجهاز.',
      conflict: 'تم تعديل هذه الملاحظة على جهاز آخر.',
    },
    retry: 'إعادة المحاولة',
    loadFailed: 'تعذّر تحميل ملاحظاتك. أعد المحاولة قبل التعديل.',
    localDraft: 'مسودة محفوظة على هذا الجهاز',
    conflictTitle: 'نسختان من هذه الملاحظة',
    conflictBody: 'اختر النص الذي تريد الاحتفاظ به. لن يُستبدل شيء حتى تختار.',
    thisDevice: 'هذا الجهاز',
    otherDevice: 'الجهاز الآخر',
    empty: '(فارغة)',
    keepMine: 'الاحتفاظ بنسختي',
    keepTheirs: 'الاحتفاظ بنسخة الجهاز الآخر',
    merge: 'دمج النسختين',
    leave:
      'لديك تغييرات في الملاحظة لم تُحفظ بعد. هل تريد مغادرة الدرس على أي حال؟',
  },
};
type Text = (typeof text)['en'];

const autosaveMs = 1000;
const maxLength = 20000;

// Storage can be full or blocked (private mode); typing must keep working.
function readDraft(key: string | null): NoteDraft | null {
  if (!key) return null;
  try {
    return parseDraft(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}
function writeDraft(key: string | null, draft: Omit<NoteDraft, 'savedAt'>) {
  if (!key) return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...draft, savedAt: new Date().toISOString() }),
    );
  } catch {
    // The draft stays in the editor only.
  }
}
function removeDraft(key: string | null) {
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}

type Conflict = { mine: string; server: LessonNote };
type LoadError = Exclude<NoteResult['status'], 'ok' | 'conflict'>;

// The note state shared by the notes panel and the Review later toggle. Saves
// are serialized: one is in flight at a time, based on the last version the
// server confirmed.
export function useLessonNote({
  lessonKey,
  scope,
  initial,
  locale,
  actions,
}: {
  lessonKey: string;
  scope: string | null;
  initial: NoteResult;
  locale: Locale;
  actions: NoteActions;
}) {
  const t = text[locale];
  const storageKey = scope ? draftKey(scope, lessonKey) : null;
  const loaded = initial.status === 'ok' ? initial.note : null;
  const [confirmed, setConfirmedState] = React.useState(loaded);
  const confirmedRef = React.useRef(loaded);
  const [value, setValueState] = React.useState(loaded?.text ?? '');
  const valueRef = React.useRef(value);
  const [conflict, setConflictState] = React.useState<Conflict | null>(null);
  const conflictRef = React.useRef<Conflict | null>(null);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);
  const flagRef = React.useRef<boolean | null>(null);
  const [flagBusy, setFlagBusy] = React.useState(false);
  const [error, setError] = React.useState<NoteResult['status'] | null>(null);
  const [offline, setOffline] = React.useState(false);
  const [loadError, setLoadError] = React.useState<LoadError | null>(
    initial.status === 'ok' || initial.status === 'conflict'
      ? null
      : initial.status,
  );
  const [localDraft, setLocalDraft] = React.useState<string | null>(null);
  const [reloading, setReloading] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const editor = React.useRef<HTMLTextAreaElement>(null);
  const conflictHeading = React.useRef<HTMLHeadingElement>(null);
  const focusEditor = React.useRef(false);
  const focusConflict = React.useRef(false);

  // The refs mirror the state so that saves always use the latest values.
  const setConfirmed = (note: LessonNote) => {
    confirmedRef.current = note;
    setConfirmedState(note);
  };
  const setValue = (next: string) => {
    valueRef.current = next;
    setValueState(next);
  };
  const setConflict = (next: Conflict | null) => {
    conflictRef.current = next;
    setConflictState(next);
  };

  const sync = React.useCallback(async () => {
    clearTimeout(timer.current);
    const base = confirmedRef.current;
    if (savingRef.current || conflictRef.current || !base) return;
    const body = {
      text: valueRef.current,
      reviewLater: flagRef.current ?? base.reviewLater,
      baseVersion: base.version,
    };
    const done = () => {
      flagRef.current = null;
      setFlagBusy(false);
    };
    if (body.text === base.text && body.reviewLater === base.reviewLater) {
      done();
      setError(null);
      return;
    }
    if (navigator.onLine === false) {
      done();
      setOffline(true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    let result: NoteResult;
    try {
      result = await actions.save(lessonKey, body);
    } catch {
      result = { status: 'unavailable' };
    }
    savingRef.current = false;
    setSaving(false);
    done();
    if (result.status === 'ok') {
      confirmedRef.current = result.note;
      setConfirmedState(result.note);
      if (readDraft(storageKey)?.text === result.note.text)
        removeDraft(storageKey);
      // Edits made during this save go out with the next one.
      if (valueRef.current !== result.note.text)
        timer.current = setTimeout(() => void sync(), autosaveMs);
      return;
    }
    if (result.status === 'conflict') {
      const next = { mine: valueRef.current, server: result.note };
      conflictRef.current = next;
      setConflictState(next);
      if (document.activeElement === editor.current)
        focusConflict.current = true;
      return;
    }
    setError(result.status);
  }, [lessonKey, storageKey, actions]);

  const restore = React.useCallback(
    (server: LessonNote) => {
      const draft = readDraft(storageKey);
      switch (restoreDecision(draft, server)) {
        case 'clear':
          removeDraft(storageKey);
          break;
        case 'sync':
          valueRef.current = draft!.text;
          setValueState(draft!.text);
          void sync();
          break;
        case 'conflict': {
          const next = { mine: draft!.text, server };
          conflictRef.current = next;
          setConflictState(next);
          break;
        }
      }
    },
    [storageKey, sync],
  );

  // Restores a local draft once the server note is known. When the note did
  // not load, a stored draft is shown read-only so it is not lost.
  React.useEffect(() => {
    if (initial.status === 'ok') restore(initial.note);
    else setLocalDraft(readDraft(storageKey)?.text ?? null);
    return () => clearTimeout(timer.current);
    // Runs once per mounted lesson.
  }, []);

  React.useEffect(() => {
    setOffline(navigator.onLine === false);
    const off = () => setOffline(true);
    const on = () => {
      setOffline(false);
      void sync();
    };
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, [sync]);

  React.useEffect(() => {
    if (conflict && focusConflict.current) conflictHeading.current?.focus();
    if (!conflict && focusEditor.current) editor.current?.focus();
    focusConflict.current = false;
    focusEditor.current = false;
  }, [conflict]);

  const dirty = confirmed !== null && value !== confirmed.text;
  const pending = dirty || saving || conflict !== null;

  // Warns before leaving with work that the server has not accepted: closing
  // or reloading the tab, and same-origin links that leave this lesson.
  React.useEffect(() => {
    if (!pending) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const click = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest('a[href]')
          : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      if (
        (link.target && link.target !== '_self') ||
        link.hasAttribute('download')
      )
        return;
      const url = new URL(link.href, window.location.href);
      if (
        url.origin !== window.location.origin ||
        url.pathname === window.location.pathname
      )
        return;
      if (!window.confirm(t.leave)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', click, true);
    };
  }, [pending, t.leave]);

  const edit = (next: string) => {
    setValue(next);
    const base = confirmedRef.current;
    if (!base) return;
    setError(null);
    if (next === base.text) removeDraft(storageKey);
    else writeDraft(storageKey, { text: next, baseVersion: base.version });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void sync(), autosaveMs);
  };

  const reload = async () => {
    setReloading(true);
    let result: NoteResult;
    try {
      result = await actions.reload(lessonKey);
    } catch {
      result = { status: 'unavailable' };
    }
    setReloading(false);
    if (result.status !== 'ok') {
      setLoadError(result.status === 'conflict' ? 'failed' : result.status);
      return;
    }
    setLoadError(null);
    setLocalDraft(null);
    setConfirmed(result.note);
    setValue(result.note.text);
    restore(result.note);
  };

  const resolve = (choice: 'mine' | 'theirs' | 'merge') => {
    const current = conflictRef.current;
    if (!current) return;
    const { mine, server } = current;
    setConfirmed(server);
    setConflict(null);
    setError(null);
    focusEditor.current = true;
    if (choice === 'theirs') {
      setValue(server.text);
      removeDraft(storageKey);
      return;
    }
    const next = choice === 'mine' ? mine : mergeText(server.text, mine);
    setValue(next);
    writeDraft(storageKey, { text: next, baseVersion: server.version });
    if (choice === 'mine') void sync();
    else timer.current = setTimeout(() => void sync(), autosaveMs);
  };

  const toggleReviewLater = () => {
    const base = confirmedRef.current;
    if (!base || savingRef.current || conflictRef.current) return;
    flagRef.current = !base.reviewLater;
    setFlagBusy(true);
    void sync();
  };

  return {
    t,
    value,
    edit,
    status: noteStatus({
      conflict: conflict !== null,
      saving,
      offline,
      error,
      dirty,
    }),
    retry: () => void sync(),
    conflict,
    resolve,
    loadError,
    localDraft,
    reload,
    reloading,
    editor,
    conflictHeading,
    reviewLater: confirmed?.reviewLater ?? false,
    flagBusy,
    flagDisabled:
      confirmed === null ||
      loadError !== null ||
      conflict !== null ||
      offline ||
      saving,
    toggleReviewLater,
  };
}
export type LessonNoteState = ReturnType<typeof useLessonNote>;

function StatusIcon({ name }: { name: NoteStatus | 'retry' | 'note' }) {
  const paths = {
    note: 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5M9 13h6M9 17h4',
    saved: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12.5l2.5 2.5 4.5-5',
    unsaved: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4',
    saving:
      'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
    failed: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16.5v.01',
    offline:
      'M3 3l18 18M8.6 6.4A6 6 0 0 1 17.7 10H18a4 4 0 0 1 2.4 7.2M17 19H7a4.5 4.5 0 0 1-1.6-8.7',
    conflict:
      'M10.3 4.3a2 2 0 0 1 3.4 0l7.5 13a2 2 0 0 1-1.7 2.7h-15a2 2 0 0 1-1.7-2.7zM12 9v4M12 16.5v.01',
    retry: 'M20 12a8 8 0 1 1-2.3-5.7L20 8M20 4v4h-4',
  };
  return (
    <svg
      className={`lesson-icon lesson-icon-${name}`}
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function ConflictView({ note, t }: { note: LessonNoteState; t: Text }) {
  const id = React.useId();
  if (!note.conflict) return null;
  const versions = [
    [`${id}-mine`, t.thisDevice, note.conflict.mine],
    [`${id}-other`, t.otherDevice, note.conflict.server.text],
  ];
  return (
    <div
      className="lesson-notes-conflict"
      role="group"
      aria-labelledby={`${id}-title`}
    >
      <h3 id={`${id}-title`} ref={note.conflictHeading} tabIndex={-1}>
        {t.conflictTitle}
      </h3>
      <p>{t.conflictBody}</p>
      <div className="lesson-notes-versions">
        {versions.map(([key, label, body]) => (
          <div key={key} className="lesson-notes-version">
            <h4 id={key}>{label}</h4>
            <div
              className="lesson-notes-text"
              role="region"
              aria-labelledby={key}
              tabIndex={0}
            >
              {body || t.empty}
            </div>
          </div>
        ))}
      </div>
      <div className="lesson-notes-choices">
        <button
          className="lesson-button lesson-button-primary"
          type="button"
          onClick={() => note.resolve('mine')}
        >
          {t.keepMine}
        </button>
        <button
          className="lesson-button"
          type="button"
          onClick={() => note.resolve('theirs')}
        >
          {t.keepTheirs}
        </button>
        <button
          className="lesson-button"
          type="button"
          onClick={() => note.resolve('merge')}
        >
          {t.merge}
        </button>
      </div>
    </div>
  );
}

// The private notes card: a head row with the sync status chip, then the
// editor. It never shows an editor over a server state it
// could not load.
export function LessonNotes({ note }: { note: LessonNoteState }) {
  const { t } = note;
  const id = React.useId();
  const status = note.loadError ? 'failed' : note.status;
  const canRetry =
    !note.loadError && (status === 'failed' || status === 'offline');
  return (
    <section className="lesson-notes" aria-labelledby={`${id}-title`}>
      <div className="lesson-notes-head">
        <StatusIcon name="note" />
        <h2 id={`${id}-title`}>{t.title}</h2>
        <p className="lesson-notes-status" role="status" data-status={status}>
          <StatusIcon name={status} />
          <span>{note.loadError ? t.loadFailed : t.status[status]}</span>
        </p>
      </div>
      <p className="lesson-notes-hint">{t.hint}</p>
      {note.loadError ? (
        <div className="lesson-notes-load">
          <button
            className="lesson-button"
            type="button"
            onClick={() => void note.reload()}
            disabled={note.reloading}
          >
            <StatusIcon name="retry" />
            {t.retry}
          </button>
          {note.localDraft && (
            <div className="lesson-notes-version">
              <h3 id={`${id}-draft`}>{t.localDraft}</h3>
              <div
                className="lesson-notes-text"
                role="region"
                aria-labelledby={`${id}-draft`}
                tabIndex={0}
              >
                {note.localDraft}
              </div>
            </div>
          )}
        </div>
      ) : note.conflict ? (
        <ConflictView note={note} t={t} />
      ) : (
        <>
          <label htmlFor={`${id}-editor`}>{t.label}</label>
          <textarea
            id={`${id}-editor`}
            ref={note.editor}
            value={note.value}
            maxLength={maxLength}
            rows={8}
            dir="auto"
            onChange={(event) => note.edit(event.target.value)}
          />
        </>
      )}
      {canRetry && (
        <div className="lesson-notes-footer">
          <button className="lesson-button" type="button" onClick={note.retry}>
            <StatusIcon name="retry" />
            {t.retry}
          </button>
        </div>
      )}
    </section>
  );
}
