'use client';
import React from 'react';
import Link from 'next/link';
import type { LessonResponse } from '@elzero/shared';
import type { LessonResult } from '../../api-client';
import type { NoteResult } from '../../note-sync';
import {
  lessonHref,
  localizedTitle,
  playerView,
  watchUrl,
} from '../../lesson-player';
import type { Locale } from '../../preferences';
import { countLabel } from '../../roadmap/roadmap-copy';
import {
  BackIcon,
  ExternalIcon,
  ForwardIcon,
  InfoIcon,
  PlayIcon,
} from '../../roadmap/roadmap-icons';
import type { StageGroup } from '../../roadmap/stage-model';
import { ServerWaking } from '../../server-waking';
import { wakingText } from '../../waking-copy';
import { LessonNotes, useLessonNote, type NoteActions } from './lesson-notes';

const text = {
  en: {
    roadmap: 'Roadmap',
    breadcrumb: 'Breadcrumb',
    lesson: 'Lesson',
    groupOutline: 'Group outline',
    courseOutline: 'Course lessons',
    lessons: 'Lessons',
    position: (k: number, n: number) => `Lesson ${k} of ${n}`,
    assignments: 'Assignments',
    opensElzero: '(opens Elzero Web School)',
    onElzero: 'on Elzero Web School',
    lessonGroups: (course: React.ReactNode) => <>{course} lesson groups</>,
    focus: 'Focus mode',
    exitFocus: 'Exit focus mode',
    player: 'Official YouTube player',
    playerTitle: 'Official YouTube lesson video',
    actions: 'Lesson actions',
    previous: 'Previous',
    next: 'Next',
    watch: 'Watch on YouTube',
    source: 'Open the lesson on elzero.org',
    xp: "Watching the video doesn't count as progress and earns 0 XP. Marking the lesson complete is a self-report: it counts in your progress, earns 0 XP, isn't verification and can't be undone for now. XP and verification come from assignments.",
    reviewLater: 'Review later',
    markComplete: 'Mark lesson complete',
    recording: 'Recording…',
    markedComplete: 'Marked complete',
    selfReported: '(self-reported)',
    completeAnnounce: 'Marked complete (self-reported)',
    markedSuffix: '(marked complete)',
    reloadPage: 'Reload the page',
    completeErrors: {
      unauthenticated:
        'Your session ended. Sign in and try again. Nothing was recorded.',
      locked: 'Complete the earlier stages first. Nothing was recorded.',
      notFound: 'This lesson was not found. Nothing was recorded.',
      rateLimited: 'Too many requests right now. Try again shortly.',
      conflict: "It couldn't be recorded. Try again.",
      failed: "Completion couldn't be recorded right now. Try again.",
      accountChanged:
        'This page was opened under a different account. Reload it and try again. Nothing was recorded.',
      lessonChanged:
        'This lesson was updated since you opened it. Reload the page, then mark it again. Nothing was recorded.',
    },
    unavailableTitle: 'Video unavailable here',
    unavailableFault: 'The video cannot be shown on this page right now.',
    unavailableNone: 'This lesson has no video to show on this page.',
    useBothLinks:
      'Use the official links to watch or read the lesson, then come back.',
    useWatchLink: 'Use the official link to watch the lesson, then come back.',
    useReadLink: 'Use the official link to read the lesson, then come back.',
    offline:
      'Your connection is lost. The video will return once you are back online.',
    offlineNoVideo: 'Your connection is lost.',
    noLink: 'No official link is available for this lesson yet',
    external: '(opens in a new tab)',
    login: 'Sign in to view this lesson.',
    signIn: 'Sign in',
    notFound: 'This lesson was not found.',
    locked: 'Complete the earlier stages first to open this lesson.',
    unavailable: 'The lesson service is unavailable.',
    error: 'The lesson could not be loaded.',
    toRoadmap: 'Back to the roadmap',
    loadFailedTitle: "This lesson couldn't load",
    loadFailedBody:
      'The server answered, but this lesson could not be loaded. Try again in a moment.',
  },
  ar: {
    roadmap: 'المسار',
    breadcrumb: 'مسار التنقل',
    lesson: 'الدرس',
    groupOutline: 'محتوى المجموعة',
    courseOutline: 'دروس الكورس',
    lessons: 'الدروس',
    position: (k: number, n: number) => `الدرس ${k} من ${n}`,
    assignments: 'تكليفات الدروس',
    opensElzero: '(يفتح موقع أكاديمية الزيرو)',
    onElzero: 'على موقع أكاديمية الزيرو',
    lessonGroups: (course: React.ReactNode) => <>مجموعات دروس {course}</>,
    focus: 'وضع التركيز',
    exitFocus: 'إنهاء وضع التركيز',
    player: 'مشغل YouTube الرسمي',
    playerTitle: 'فيديو الدرس الرسمي على YouTube',
    actions: 'إجراءات الدرس',
    previous: 'السابق',
    next: 'التالي',
    watch: 'شاهد على YouTube',
    source: 'افتح الدرس على elzero.org',
    xp: 'مشاهدة الفيديو لا تُحتسب كتقدّم ولا تمنح XP. إعلان إكمال الدرس إقرار ذاتي: يُحتسب في تقدّمك، يمنح 0 XP، ولا يُعد تحققًا، ولا يمكن التراجع عنه حاليًا. النقاط والتحقق يأتيان من التكليفات.',
    reviewLater: 'مراجعة لاحقًا',
    markComplete: 'إعلان إكمال الدرس',
    recording: 'جارٍ التسجيل…',
    markedComplete: 'مُعلن كمكتمل',
    selfReported: '(إقرار ذاتي)',
    completeAnnounce: 'تم تسجيل الإكمال (إقرار ذاتي)',
    markedSuffix: '(مُعلن كمكتمل)',
    reloadPage: 'أعد تحميل الصفحة',
    completeErrors: {
      unauthenticated: 'انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى. لم يُسجَّل شيء.',
      locked: 'أكمل المراحل السابقة أولًا. لم يُسجَّل شيء.',
      notFound: 'لم يُعثر على هذا الدرس. لم يُسجَّل شيء.',
      rateLimited: 'طلبات كثيرة الآن. حاول بعد قليل.',
      conflict: 'تعذّر التسجيل. حاول مرة أخرى.',
      failed: 'تعذّر تسجيل الإكمال الآن. حاول مرة أخرى.',
      accountChanged:
        'فُتحت هذه الصفحة بحساب مختلف. أعد تحميلها ثم حاول مرة أخرى. لم يُسجَّل شيء.',
      lessonChanged:
        'تم تحديث هذا الدرس بعد فتحه. أعد تحميل الصفحة ثم علّمه مرة أخرى. لم يُسجَّل شيء.',
    },
    unavailableTitle: 'الفيديو غير متاح هنا',
    unavailableFault: 'تعذّر عرض الفيديو في هذه الصفحة الآن.',
    unavailableNone: 'لا يوجد فيديو لهذا الدرس لعرضه في هذه الصفحة.',
    useBothLinks:
      'استخدم الروابط الرسمية لمشاهدة الدرس أو قراءته ثم عد إلى هنا.',
    useWatchLink: 'استخدم الرابط الرسمي لمشاهدة الدرس ثم عد إلى هنا.',
    useReadLink: 'استخدم الرابط الرسمي لقراءة الدرس ثم عد إلى هنا.',
    offline: 'انقطع الاتصال بالإنترنت. سيعود الفيديو عند عودة الاتصال.',
    offlineNoVideo: 'انقطع الاتصال بالإنترنت.',
    noLink: 'لا يوجد رابط رسمي لهذا الدرس بعد',
    external: '(يفتح في تبويب جديد)',
    login: 'سجّل الدخول لعرض هذا الدرس.',
    signIn: 'تسجيل الدخول',
    notFound: 'لم يتم العثور على هذا الدرس.',
    locked: 'أكمل المراحل السابقة أولًا لفتح هذا الدرس.',
    unavailable: 'خدمة الدروس غير متاحة.',
    error: 'تعذّر تحميل الدرس.',
    toRoadmap: 'العودة إلى المسار',
    loadFailedTitle: 'تعذّر تحميل هذا الدرس',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل هذا الدرس. حاول مرة أخرى بعد قليل.',
  },
};
type Text = (typeof text)['en'];

/** The notes actions, plus the completion action that page.tsx passes. */
type LessonActions = NoteActions & { complete?: CompleteAction };

const playerApi = 'https://www.youtube.com/iframe_api';
const readyTimeoutMs = 10000;

// The small part of the IFrame Player API used here.
type YouTubePlayer = {
  cuePlaylist(options: {
    list: string;
    listType: 'playlist';
    index: number;
  }): void;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
};
type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      playerVars: Record<string, string | number>;
      events: { onReady: () => void; onError: () => void };
    },
  ) => YouTubePlayer;
};
declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

function loadPlayerApi(): Promise<YouTubeApi> {
  return new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
    };
    if (document.querySelector(`script[src="${playerApi}"]`)) return;
    const script = document.createElement('script');
    script.src = playerApi;
    script.async = true;
    script.onerror = () => {
      // Allow a later attempt to add the script again.
      script.remove();
      reject(new Error('The YouTube player script failed to load.'));
    };
    document.head.append(script);
  });
}

type Video = NonNullable<LessonResponse['video']>;

// Playback is never reported anywhere: events only choose what to show.
function YouTubeEmbed({
  video,
  title,
  onFailure,
}: {
  video: Video;
  title: string;
  onFailure: (reason: 'script' | 'timeout' | 'error') => void;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const host = container.current;
    if (!host) return;
    let player: YouTubePlayer | undefined;
    let active = true;
    const timer = setTimeout(
      () => active && onFailure('timeout'),
      readyTimeoutMs,
    );
    const mount = document.createElement('div');
    host.append(mount);
    loadPlayerApi().then(
      (api) => {
        if (!active) return;
        try {
          player = new api.Player(mount, {
            playerVars: { origin: window.location.origin, playsinline: 1 },
            events: {
              onReady: () => {
                if (!active || !player) return;
                clearTimeout(timer);
                player.getIframe().title = title;
                player.cuePlaylist({
                  list: video.playlistId,
                  listType: 'playlist',
                  index: video.index - 1,
                });
              },
              onError: () => active && onFailure('error'),
            },
          });
          player.getIframe().title = title;
        } catch {
          onFailure('error');
        }
      },
      () => active && onFailure('script'),
    );
    return () => {
      active = false;
      clearTimeout(timer);
      try {
        player?.destroy();
      } catch {
        // The player may already be gone.
      }
      host.replaceChildren();
    };
  }, [video.playlistId, video.index, title, onFailure]);
  return <div className="lesson-embed" ref={container} />;
}

function Icon({
  name,
  filled,
}: {
  name: 'focus' | 'close' | 'chevron' | 'tv' | 'bookmark' | 'code';
  filled?: boolean;
}) {
  const paths = {
    focus:
      'M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    close: 'M6 6l12 12M18 6L6 18',
    chevron: 'M6 9l6 6 6-6',
    tv: 'M5 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 3l3 4 3-4',
    bookmark:
      'M8 4h8a2 2 0 0 1 2 2v13.2a.8.8 0 0 1-1.3.6L12 16.5l-4.7 3.3a.8.8 0 0 1-1.3-.6V6a2 2 0 0 1 2-2z',
    code: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  };
  return (
    <svg
      className={`lesson-icon lesson-icon-${name}`}
      aria-hidden="true"
      focusable="false"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

/** A check in a circle: outlined before the lesson is marked, filled after. */
function CheckIcon({ filled }: { filled?: boolean }) {
  return (
    <svg
      className={`lesson-icon lesson-icon-check${filled ? ' lesson-icon-done' : ''}`}
      aria-hidden="true"
      focusable="false"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {filled ? (
        <path
          fillRule="evenodd"
          d="M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM7.3 12.6l1.4-1.4 1.9 1.9 4.7-4.7 1.4 1.4-6.1 6.1z"
        />
      ) : (
        <path d="M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM8.5 12.3l2.2 2.2 4.8-4.8" />
      )}
    </svg>
  );
}

// --- Mark lesson complete (#81b) ---------------------------------------------

/**
 * What the completion action answers; the server action sends no user id.
 * `account` is the opaque mark of the account the page was rendered for, so
 * the action can refuse once the browser is signed in as someone else.
 * `instance` is the lesson read's opaque mark of the published item, so the
 * API can refuse once the key names a new publication (#187 item 3).
 */
export type CompletionOutcome =
  { ok: true; completedAt: string } | { ok: false; error: string };
export type CompleteAction = (
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
  instance?: unknown,
) => Promise<CompletionOutcome>;
export type CompletionState = {
  status: 'idle' | 'saving' | 'done';
  /** The last try's error, shown under the action row until the next try. */
  error: string | null;
  /** True only right after this page recorded the lesson. */
  announce: boolean;
  /**
   * While saving, the button's width when it was pressed, so the shorter
   * "Recording…" label moves nothing under the pointer.
   */
  holdWidth?: number;
};

const initialCompletion = (done: boolean): CompletionState => ({
  status: done ? 'done' : 'idle',
  error: null,
  announce: false,
});

/**
 * A new idempotency key. `crypto.randomUUID` exists only on secure origins;
 * elsewhere (a dev server opened by LAN address) 16 random bytes in hex.
 */
function newAttemptKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function')
    return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/**
 * The press logic of the completion button, kept outside React. A press while
 * saving or done does nothing, so a double click records once. One page mount
 * keeps one idempotency key for every retry, so a write that timed out but
 * landed is not stored twice; only a conflict makes a new key. The key is made
 * on the first press, never during render: `crypto.randomUUID` exists only on
 * secure origins. Nothing is shown as done until the server answers.
 *
 * `sync` applies a refreshed server read (#187): it never records and never
 * announces. With the same account it only moves idle to done, because a
 * stale read must not undo a mark this tab just made. Another account resets
 * the state to its read and drops the key. A sync while saving is kept (the
 * last one) and applied once the press settles.
 *
 * `instance` (#187 item 3) goes with every press when the read had one; a
 * read without it (an older API) sends the three arguments as before. A new
 * publication remounts the page (page.tsx keys it by the instance), so one
 * controller keeps one instance.
 */
export function createCompletion({
  lessonKey,
  done,
  complete,
  onChange,
  account: initialAccount = null,
  instance = null,
}: {
  lessonKey: string;
  done: boolean;
  complete: CompleteAction;
  onChange?: (state: CompletionState) => void;
  account?: string | null;
  instance?: string | null;
}) {
  let attempt: string | null = null;
  let account: string | null = initialAccount;
  let state = initialCompletion(done);
  let kept: { done: boolean; account?: string | null } | null = null;
  const set = (next: CompletionState) => {
    state = next;
    onChange?.(next);
  };
  /** Sets the state only when it changes, so a no-op sync renders nothing. */
  const change = (next: CompletionState) => {
    if (
      next.status === state.status &&
      next.error === state.error &&
      next.announce === state.announce &&
      next.holdWidth === state.holdWidth
    )
      return;
    set(next);
  };
  const apply = (read: { done: boolean; account?: string | null }) => {
    const next = read.account === undefined ? account : read.account;
    if (next !== account) {
      // Another account: its read replaces this tab's state and key.
      account = next;
      attempt = null;
      change(initialCompletion(read.done));
      return;
    }
    if (read.done && state.status === 'idle')
      change({ status: 'done', error: null, announce: false });
  };
  return {
    get: () => state,
    /** `width`: the button's width when pressed, held while saving. */
    async press(width?: number) {
      if (state.status !== 'idle') return;
      set({
        status: 'saving',
        error: null,
        announce: false,
        ...(width && width > 0 ? { holdWidth: width } : {}),
      });
      let outcome: CompletionOutcome;
      try {
        attempt ??= newAttemptKey();
        outcome = instance
          ? await complete(lessonKey, attempt, account, instance)
          : await complete(lessonKey, attempt, account);
      } catch {
        outcome = { ok: false, error: 'failed' };
      }
      if (outcome.ok) set({ status: 'done', error: null, announce: true });
      else {
        // The next press makes a new key.
        if (outcome.error === 'conflict') attempt = null;
        set({ status: 'idle', error: outcome.error, announce: false });
      }
      const pending = kept;
      kept = null;
      if (pending) apply(pending);
    },
    /** Applies a refreshed server read; see above. */
    sync(read: { done: boolean; account?: string | null }) {
      if (state.status === 'saving') {
        kept = read;
        return;
      }
      apply(read);
    },
  };
}

/**
 * The one completion button, in every state, and its hidden announcement.
 * It is never `disabled`, so focus stays on it while it saves and once done.
 */
export function CompletionButton({
  locale,
  state,
  onPress,
  describedBy,
}: {
  locale: Locale;
  state: CompletionState;
  /** Called with the button's width, so saving can keep it. */
  onPress: (width?: number) => void;
  describedBy?: string;
}) {
  const t = text[locale];
  const { status } = state;
  const hold =
    status === 'saving' && state.holdWidth
      ? { minInlineSize: `${Math.ceil(state.holdWidth)}px` }
      : undefined;
  return (
    <>
      <button
        className="lesson-button lesson-complete"
        type="button"
        data-status={status}
        aria-busy={status === 'saving' || undefined}
        aria-disabled={status === 'idle' ? undefined : true}
        aria-describedby={describedBy}
        style={hold}
        onClick={(event) =>
          onPress(event.currentTarget.getBoundingClientRect().width)
        }
      >
        <CheckIcon filled={status === 'done'} />
        {status === 'done' ? (
          <span>
            {t.markedComplete}{' '}
            <span className="lesson-complete-note">{t.selfReported}</span>
          </span>
        ) : status === 'saving' ? (
          t.recording
        ) : (
          <span>
            {t.markComplete}{' '}
            <span className="lesson-complete-xp">
              (<bdi dir="ltr">0 XP</bdi>)
            </span>
          </span>
        )}
      </button>
      <span className="visually-hidden" role="status">
        {state.announce ? t.completeAnnounce : ''}
      </span>
    </>
  );
}

/**
 * The error under the action row; empty until a try fails. When the lesson
 * was republished (#187 item 3) it offers a reload: a fresh load reads the new
 * publication, and page.tsx keys the view by it, so the view starts over.
 */
export function CompletionMessage({
  locale,
  state,
}: {
  locale: Locale;
  state: CompletionState;
}) {
  const t = text[locale];
  const { error } = state;
  const errors: Record<string, string> = t.completeErrors;
  const message = error ? (errors[error] ?? t.completeErrors.failed) : null;
  return (
    <div className="lesson-complete-message" role="status">
      {message && (
        <p>
          <InfoIcon />
          <span>
            {message}
            {error === 'unauthenticated' && (
              <>
                {' '}
                <Link href="/login">{t.signIn}</Link>
              </>
            )}
          </span>
          {error === 'lessonChanged' && (
            <button
              className="lesson-button"
              type="button"
              onClick={() => window.location.reload()}
            >
              {t.reloadPage}
            </button>
          )}
        </p>
      )}
    </div>
  );
}

const noCompletion: CompleteAction = async () => ({
  ok: false,
  error: 'unavailable',
});

function ExternalLink({
  href,
  label,
  t,
  className,
}: {
  href: string;
  label: string;
  t: Text;
  className: string;
}) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
      <span className="visually-hidden"> {t.external}</span>
      <ExternalIcon />
    </a>
  );
}

function NeighbourLink({
  href,
  label,
  direction,
}: {
  href: string | null;
  label: string;
  direction: 'previous' | 'next';
}) {
  const content =
    direction === 'previous' ? (
      <>
        <BackIcon />
        {label}
      </>
    ) : (
      <>
        {label}
        <ForwardIcon />
      </>
    );
  const className = `lesson-button lesson-neighbour lesson-neighbour-${direction}`;
  return href ? (
    <Link className={className} href={href}>
      {content}
    </Link>
  ) : (
    <span
      className={`${className} lesson-button-disabled`}
      role="link"
      aria-disabled="true"
    >
      {content}
    </span>
  );
}

const rangeText = (a: number, b: number) => `${a}–${b}`;

/** The group's title in the locale, or "Lessons a–b" when it has none. */
function GroupName({
  group,
  locale,
  t,
}: {
  group: StageGroup;
  locale: Locale;
  t: Text;
}) {
  const range = rangeText(group.firstLesson, group.lastLesson);
  const title =
    (locale === 'ar' ? (group.titleAr ?? group.titleEn) : group.titleEn) ??
    null;
  return title ? (
    <>
      <bdi>{title}</bdi> <bdi dir="ltr">{`(${range})`}</bdi>
    </>
  ) : (
    <>
      {t.lessons} <bdi dir="ltr">{range}</bdi>
    </>
  );
}

function Breadcrumb({
  t,
  course,
  children,
}: {
  t: Text;
  course?: { key: string; title: string };
  children?: React.ReactNode;
}) {
  const separator = (
    <span className="lesson-breadcrumb-separator" aria-hidden="true">
      /
    </span>
  );
  return (
    <nav aria-label={t.breadcrumb} className="lesson-breadcrumb">
      <ol>
        <li>
          <Link href="/roadmap">{t.roadmap}</Link>
        </li>
        {course && (
          <li>
            {separator}
            <Link href={`/roadmap/${encodeURIComponent(course.key)}`}>
              <bdi>{course.title}</bdi>
            </Link>
          </li>
        )}
        {children && (
          <li>
            {separator}
            <span>{children}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}

/**
 * The fallback body. It names only the links that are really shown, and
 * tells a lesson with no video apart from a player that failed.
 */
function unavailableBody(
  t: Text,
  hasVideo: boolean,
  youtubeUrl: string | null | undefined,
  sourceUrl: string | null | undefined,
): string {
  const first = hasVideo ? t.unavailableFault : t.unavailableNone;
  const links =
    youtubeUrl && sourceUrl
      ? t.useBothLinks
      : youtubeUrl
        ? t.useWatchLink
        : sourceUrl
          ? t.useReadLink
          : null;
  return links ? `${first} ${links}` : first;
}

/**
 * The offline line under the fallback body. Only a lesson that has a video
 * is promised that the video will return.
 */
export function offlineLine(locale: Locale, hasVideo: boolean): string {
  const t = text[locale];
  return hasVideo ? t.offline : t.offlineNoVideo;
}

type OutlineItem = LessonResponse['outline'][number];

/**
 * The rows the outline shows: the group's lessons when the API outline holds
 * the whole range and the current lesson, else the whole course.
 */
function outlineRows(
  outline: readonly OutlineItem[],
  group: StageGroup | null,
  currentKey: string,
): { rows: readonly OutlineItem[]; grouped: boolean } {
  if (group) {
    const rows = outline.filter(
      (item) =>
        item.number >= group.firstLesson && item.number <= group.lastLesson,
    );
    const numbers = new Set(rows.map((item) => item.number));
    let complete = rows.some((item) => item.key === currentKey);
    for (let n = group.firstLesson; complete && n <= group.lastLesson; n += 1)
      complete = numbers.has(n);
    if (complete) return { rows, grouped: true };
  }
  return { rows: outline, grouped: false };
}

function Outline({
  locale,
  t,
  lesson,
  group,
  courseTitle,
  completion,
}: {
  locale: Locale;
  t: Text;
  lesson: LessonResponse;
  group: StageGroup | null;
  courseTitle: string;
  completion: CompletionState;
}) {
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const current = React.useRef<HTMLAnchorElement>(null);
  const list = React.useRef<HTMLOListElement>(null);
  const { rows, grouped } = outlineRows(
    lesson.outline,
    group,
    lesson.lesson.key,
  );
  const place = rows.findIndex((item) => item.key === lesson.lesson.key) + 1;

  // Bring the current row into view, but only when the list is shown and
  // scrolls by itself, that is when it is taller than its 60vh cap (a long
  // group or the full-course list). A list that fits is left alone, so the
  // page is not moved on load.
  React.useEffect(() => {
    const box = list.current;
    const row = current.current;
    if (!box || !row || box.getClientRects().length === 0) return;
    if (box.scrollHeight > box.clientHeight)
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open]);

  const title =
    grouped && group ? (
      <>
        {t.groupOutline}{' '}
        <bdi dir="ltr">{`(${rangeText(group.firstLesson, group.lastLesson)})`}</bdi>
      </>
    ) : (
      t.courseOutline
    );
  const chip = place > 0 && (
    <span className="lesson-outline-chip">
      <span aria-hidden="true" dir="ltr">{`${place}/${rows.length}`}</span>
      <span className="visually-hidden">{t.position(place, rows.length)}</span>
    </span>
  );
  const assignments = group && group.assignments.length > 0 ? group : null;

  return (
    <nav className="lesson-outline" aria-labelledby={`${id}-title`}>
      <div className="lesson-outline-head">
        <button
          className="lesson-outline-toggle"
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => setOpen(!open)}
        >
          <span className="lesson-outline-title">{title}</span>
          {chip}
          <Icon name="chevron" />
        </button>
        <h2 className="lesson-outline-heading" id={`${id}-title`}>
          <span className="lesson-outline-title">{title}</span>
          {chip}
        </h2>
      </div>
      <ol
        ref={list}
        className="lesson-outline-list"
        id={`${id}-list`}
        hidden={!open}
      >
        {rows.map((item) => {
          const isCurrent = item.key === lesson.lesson.key;
          // The current row follows the button, so a mark made on this page
          // shows at once; the others are the server's read.
          const done = isCurrent
            ? completion.status === 'done'
            : Boolean(item.completed);
          return (
            <li key={item.key}>
              <Link
                ref={isCurrent ? current : undefined}
                className="lesson-outline-row"
                href={lessonHref(item.key)}
                aria-current={isCurrent ? 'page' : undefined}
              >
                <span className="lesson-outline-text">
                  <bdi className="lesson-outline-number" dir="ltr">
                    {`#${item.number}`}
                  </bdi>{' '}
                  <bdi className="lesson-outline-name">
                    {localizedTitle(item, locale)}
                  </bdi>
                </span>
                {done && (
                  <span className="visually-hidden">{` ${t.markedSuffix}`}</span>
                )}
                {done ? <CheckIcon filled /> : isCurrent && <PlayIcon />}
              </Link>
            </li>
          );
        })}
      </ol>
      <div className="lesson-outline-links">
        {assignments && (
          <Link
            className="lesson-outline-assignments"
            href={`/assignments/${encodeURIComponent(assignments.assignments[0]!.key)}`}
          >
            <Icon name="code" />
            <span>
              {t.assignments}{' '}
              <bdi dir="ltr">
                {rangeText(assignments.firstLesson, assignments.lastLesson)}
              </bdi>{' '}
              {`(${countLabel(locale, 'assignment', assignments.assignmentCount)})`}
            </span>
          </Link>
        )}
        {assignments && assignments.assignmentsUrl && (
          <a
            className="lesson-outline-elzero"
            href={assignments.assignmentsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.onElzero}
            <span className="visually-hidden"> {t.opensElzero}</span>
            <ExternalIcon />
          </a>
        )}
        <Link
          className="lesson-outline-groups"
          href={`/roadmap/${encodeURIComponent(lesson.course.key)}`}
        >
          {t.lessonGroups(<bdi>{courseTitle}</bdi>)}
        </Link>
      </div>
    </nav>
  );
}

function LessonWorkspace({
  locale,
  lesson,
  note: initialNote,
  scope,
  account = null,
  actions,
  group,
}: {
  locale: Locale;
  lesson: LessonResponse;
  note: NoteResult;
  scope: string | null;
  account?: string | null;
  actions: LessonActions;
  group: StageGroup | null;
}) {
  const t = text[locale];
  const note = useLessonNote({
    lessonKey: lesson.lesson.key,
    scope,
    initial: initialNote,
    locale,
    actions,
  });
  const { video } = lesson;
  const [focus, setFocus] = React.useState(false);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const exit = React.useRef<HTMLButtonElement>(null);
  const [failure, setFailure] = React.useState<
    'script' | 'timeout' | 'error' | null
  >(null);
  const [offline, setOffline] = React.useState(false);

  React.useEffect(() => {
    setOffline(navigator.onLine === false);
    const off = () => setOffline(true);
    const on = () => setOffline(false);
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  // Focus mode is a document attribute that the stylesheet uses to hide the
  // shell and the outline. It is always cleared when the page unmounts.
  React.useEffect(() => {
    if (!focus) return;
    document.documentElement.setAttribute('data-focus-mode', '');
    exit.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFocus(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.removeAttribute('data-focus-mode');
    };
  }, [focus]);

  const view = playerView({
    hasVideo: video !== null,
    scriptFailed: failure === 'script',
    timedOut: failure === 'timeout',
    playerError: failure === 'error',
    offline,
  });
  const onFailure = React.useCallback(
    (reason: 'script' | 'timeout' | 'error') => setFailure(reason),
    [],
  );
  // The completion state starts from the server's read (so a done lesson is
  // done on first paint) and changes through the button. A same-lesson
  // refresh keeps this tree, so the effect below hands each new read (and the
  // account it was rendered for) to the controller, which never announces it.
  const lessonDone = Boolean(lesson.lesson.completion);
  const [completion, setCompletion] = React.useState(() =>
    initialCompletion(lessonDone),
  );
  const [controller] = React.useState(() =>
    createCompletion({
      lessonKey: lesson.lesson.key,
      done: lessonDone,
      complete: actions.complete ?? noCompletion,
      onChange: setCompletion,
      account,
      instance: lesson.lesson.instance ?? null,
    }),
  );
  React.useEffect(() => {
    controller.sync({ done: lessonDone, account });
  }, [controller, lessonDone, account]);
  const infoId = `${React.useId()}-info`;
  const endFocus = () => {
    setFocus(false);
    toggle.current?.focus();
  };
  const courseTitle = localizedTitle(lesson.course, locale);
  const lessonTitle = localizedTitle(lesson.lesson, locale);
  const youtubeUrl = video && watchUrl(video.playlistId, video.index);
  const { sourceUrl } = lesson.lesson;

  return (
    <section className="lesson-page">
      <div className="lesson-header">
        <div className="lesson-heading">
          <Breadcrumb
            t={t}
            course={{ key: lesson.course.key, title: courseTitle }}
          >
            {group && <GroupName group={group} locale={locale} t={t} />}
          </Breadcrumb>
          <h1 className="lesson-title">
            {t.lesson} <bdi dir="ltr">{`#${lesson.lesson.number}`}</bdi>
            {' — '}
            <bdi>{lessonTitle}</bdi>
          </h1>
        </div>
        <button
          ref={toggle}
          className={`lesson-button lesson-focus-toggle${focus ? ' lesson-button-primary' : ''}`}
          type="button"
          aria-pressed={focus}
          onClick={() => (focus ? endFocus() : setFocus(true))}
        >
          <Icon name={focus ? 'close' : 'focus'} />
          {focus ? t.exitFocus : t.focus}
        </button>
      </div>
      {focus && (
        <button
          ref={exit}
          className="lesson-button lesson-button-primary lesson-exit-focus"
          type="button"
          onClick={endFocus}
        >
          <Icon name="close" />
          {t.exitFocus}
        </button>
      )}
      <div className="lesson-grid">
        <Outline
          locale={locale}
          t={t}
          lesson={lesson}
          group={group}
          courseTitle={courseTitle}
          completion={completion}
        />
        <div className="lesson-main">
          <div className="lesson-player">
            {video && view === 'player' ? (
              <>
                <div className="lesson-player-head">
                  <span className="lesson-player-chip">{t.player}</span>
                  <bdi className="lesson-player-channel">Elzero Web School</bdi>
                </div>
                <div
                  className="lesson-player-frame"
                  role="region"
                  aria-label={t.player}
                >
                  <YouTubeEmbed
                    video={video}
                    title={t.playerTitle}
                    onFailure={onFailure}
                  />
                </div>
                {(youtubeUrl || sourceUrl) && (
                  <div className="lesson-player-foot">
                    {youtubeUrl && (
                      <ExternalLink
                        className="lesson-player-link"
                        href={youtubeUrl}
                        label={t.watch}
                        t={t}
                      />
                    )}
                    {sourceUrl && (
                      <ExternalLink
                        className="lesson-player-link"
                        href={sourceUrl}
                        label={t.source}
                        t={t}
                      />
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="lesson-unavailable">
                <Icon name="tv" />
                <h2>{t.unavailableTitle}</h2>
                <p>
                  {unavailableBody(t, video !== null, youtubeUrl, sourceUrl)}
                </p>
                {offline && <p>{offlineLine(locale, video !== null)}</p>}
                {youtubeUrl || sourceUrl ? (
                  <div className="lesson-unavailable-links">
                    {youtubeUrl && (
                      <ExternalLink
                        className="lesson-button lesson-button-primary"
                        href={youtubeUrl}
                        label={t.watch}
                        t={t}
                      />
                    )}
                    {sourceUrl && (
                      <ExternalLink
                        className="lesson-button lesson-button-on-stage"
                        href={sourceUrl}
                        label={t.source}
                        t={t}
                      />
                    )}
                  </div>
                ) : (
                  <p className="lesson-unavailable-none">{t.noLink}</p>
                )}
              </div>
            )}
          </div>
          <div className="lesson-actions" role="group" aria-label={t.actions}>
            <div className="lesson-actions-row">
              <CompletionButton
                locale={locale}
                state={completion}
                onPress={(width) => void controller.press(width)}
                describedBy={infoId}
              />
              <button
                className="lesson-button lesson-review-later"
                type="button"
                aria-pressed={note.reviewLater}
                aria-busy={note.flagBusy || undefined}
                disabled={note.flagDisabled}
                onClick={note.toggleReviewLater}
              >
                <Icon name="bookmark" filled={note.reviewLater} />
                {t.reviewLater}
              </button>
              <div className="lesson-actions-nav">
                <NeighbourLink
                  direction="previous"
                  label={t.previous}
                  href={lesson.previousKey && lessonHref(lesson.previousKey)}
                />
                <NeighbourLink
                  direction="next"
                  label={t.next}
                  href={lesson.nextKey && lessonHref(lesson.nextKey)}
                />
              </div>
            </div>
            <CompletionMessage locale={locale} state={completion} />
            <p className="lesson-xp" id={infoId}>
              <InfoIcon />
              <span>{t.xp}</span>
            </p>
          </div>
        </div>
        <LessonNotes note={note} />
      </div>
    </section>
  );
}

// The page header that the error messages and the waking panel share.
function LessonPageHeader({ t }: { t: Text }) {
  return (
    <div className="lesson-header">
      <div className="lesson-heading">
        <Breadcrumb t={t} />
        <h1 className="lesson-title">{t.lesson}</h1>
      </div>
    </div>
  );
}

// The shared waking panel (#183) for a signed-in learner whose lesson read
// found the API asleep (#183b). It lives here because the lesson copy is in
// this client module; the page renders it only after its sign-in check.
export function LessonWaking({ locale }: { locale: Locale }) {
  return (
    <ServerWaking
      pageClassName="lesson-page"
      header={<LessonPageHeader t={text[locale]} />}
      text={{
        wakingTitle: wakingText[locale].wakingTitle,
        wakingBody: wakingText[locale].wakingBody,
        wakingAction: wakingText[locale].wakingAction,
        gaveUpTitle: wakingText[locale].gaveUpTitle,
        gaveUpBody: wakingText[locale].gaveUpBody,
        gaveUpAction: wakingText[locale].gaveUpAction,
        loadFailedTitle: text[locale].loadFailedTitle,
        loadFailedBody: text[locale].loadFailedBody,
      }}
      layout={{}}
    />
  );
}

export function LessonView({
  locale,
  result,
  note,
  scope,
  account = null,
  actions,
  group,
}: {
  locale: Locale;
  result: LessonResult;
  note: NoteResult;
  scope: string | null;
  account?: string | null;
  actions: LessonActions;
  group: StageGroup | null;
}) {
  const t = text[locale];
  if (result.ok)
    return (
      <LessonWorkspace
        locale={locale}
        lesson={result.data}
        note={note}
        scope={scope}
        account={account}
        actions={actions}
        group={group}
      />
    );
  const message = {
    unauthenticated: t.login,
    notFound: t.notFound,
    locked: t.locked,
    unavailable: t.unavailable,
    failed: t.error,
  }[result.error];
  return (
    <section className="lesson-page">
      <LessonPageHeader t={t} />
      <div className="lesson-message">
        <InfoIcon />
        <div className="lesson-message-body">
          <p role="status">{message}</p>
          {result.error === 'unauthenticated' ? (
            <p>
              <Link className="lesson-button" href="/login">
                {t.signIn}
              </Link>
            </p>
          ) : (
            (result.error === 'notFound' || result.error === 'locked') && (
              <p>
                <Link className="lesson-button" href="/roadmap">
                  {t.toRoadmap}
                </Link>
              </p>
            )
          )}
        </div>
      </div>
    </section>
  );
}
