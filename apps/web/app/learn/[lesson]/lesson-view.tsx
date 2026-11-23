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
import { LessonNotes, useLessonNote, type NoteActions } from './lesson-notes';

const text = {
  en: {
    roadmap: 'Roadmap',
    breadcrumb: 'Breadcrumb',
    lesson: 'Lesson',
    outline: 'Course lessons',
    focus: 'Focus Mode',
    exitFocus: 'Exit Focus Mode',
    player: 'Official YouTube player',
    playerTitle: 'Official YouTube lesson video',
    actions: 'Lesson actions',
    previous: 'Previous',
    next: 'Next',
    watch: 'Watch on YouTube',
    source: 'Open the lesson on elzero.org',
    xp: 'Watching a video earns 0 XP and does not count as progress.',
    reviewLater: 'Review later',
    unavailableTitle: 'Video unavailable here',
    unavailableBody:
      'The video cannot be shown on this page right now. Use the official links to watch or read the lesson, then come back.',
    external: '(opens in a new tab)',
    login: 'Sign in to view this lesson.',
    signIn: 'Sign in',
    notFound: 'This lesson was not found.',
    locked: 'Complete the earlier stages first to open this lesson.',
    unavailable: 'The lesson service is unavailable.',
    error: 'The lesson could not be loaded.',
    toRoadmap: 'Back to the roadmap',
  },
  ar: {
    roadmap: 'المسار',
    breadcrumb: 'مسار التنقل',
    lesson: 'الدرس',
    outline: 'دروس الكورس',
    focus: 'وضع التركيز',
    exitFocus: 'إنهاء وضع التركيز',
    player: 'مشغل YouTube الرسمي',
    playerTitle: 'فيديو الدرس الرسمي على YouTube',
    actions: 'إجراءات الدرس',
    previous: 'السابق',
    next: 'التالي',
    watch: 'شاهد على YouTube',
    source: 'افتح الدرس على elzero.org',
    xp: 'مشاهدة الفيديو لا تمنحك أي نقاط XP ولا تُحتسب كتقدّم.',
    reviewLater: 'مراجعة لاحقًا',
    unavailableTitle: 'الفيديو غير متاح هنا',
    unavailableBody:
      'تعذّر عرض الفيديو في هذه الصفحة الآن. استخدم الروابط الرسمية لمشاهدة الدرس أو قراءته ثم عد إلى هنا.',
    external: '(يفتح في تبويب جديد)',
    login: 'سجّل الدخول لعرض هذا الدرس.',
    signIn: 'تسجيل الدخول',
    notFound: 'لم يتم العثور على هذا الدرس.',
    locked: 'أكمل المراحل السابقة أولًا لفتح هذا الدرس.',
    unavailable: 'خدمة الدروس غير متاحة.',
    error: 'تعذّر تحميل الدرس.',
    toRoadmap: 'العودة إلى المسار',
  },
};
type Text = (typeof text)['en'];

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
  name: 'focus' | 'close' | 'chevron' | 'tv' | 'out' | 'bookmark';
  filled?: boolean;
}) {
  const paths = {
    focus:
      'M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4',
    close: 'M6 6l12 12M18 6L6 18',
    chevron: 'M14 6l-6 6 6 6',
    tv: 'M5 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 3l3 4 3-4',
    out: 'M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4',
    bookmark:
      'M8 4h8a2 2 0 0 1 2 2v13.2a.8.8 0 0 1-1.3.6L12 16.5l-4.7 3.3a.8.8 0 0 1-1.3-.6V6a2 2 0 0 1 2-2z',
  };
  return (
    <svg
      className={`lesson-icon lesson-icon-${name}`}
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function ExternalLink({
  href,
  label,
  t,
  primary,
}: {
  href: string;
  label: string;
  t: Text;
  primary?: boolean;
}) {
  return (
    <a
      className={`lesson-button${primary ? ' lesson-button-primary' : ''}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
      <span className="visually-hidden"> {t.external}</span>
      <Icon name="out" />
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
  const content = (
    <>
      <Icon name="chevron" />
      {label}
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

function LessonWorkspace({
  locale,
  lesson,
  note: initialNote,
  scope,
  actions,
}: {
  locale: Locale;
  lesson: LessonResponse;
  note: NoteResult;
  scope: string | null;
  actions: NoteActions;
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

  // Focus Mode is a document attribute that the stylesheet uses to hide the
  // shell. It is always cleared when the page unmounts.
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
  const courseTitle = localizedTitle(lesson.course, locale);
  const lessonTitle = localizedTitle(lesson.lesson, locale);
  const youtubeUrl = video && watchUrl(video.playlistId, video.index);

  return (
    <section className="lesson-page">
      <div className="lesson-header">
        <div>
          <nav aria-label={t.breadcrumb} className="lesson-breadcrumb">
            <Link href="/roadmap">{t.roadmap}</Link>
            <span aria-hidden="true"> / </span>
            <span>{courseTitle}</span>
          </nav>
          <h1 className="lesson-title">
            {t.lesson} {lesson.lesson.number}: {lessonTitle}
          </h1>
        </div>
        <button
          ref={toggle}
          className="lesson-button"
          type="button"
          aria-pressed={focus}
          onClick={() => setFocus(!focus)}
        >
          <Icon name="focus" />
          {t.focus}
        </button>
      </div>
      {focus && (
        <button
          ref={exit}
          className="lesson-button lesson-button-primary lesson-exit-focus"
          type="button"
          onClick={() => {
            setFocus(false);
            toggle.current?.focus();
          }}
        >
          <Icon name="close" />
          {t.exitFocus}
        </button>
      )}
      <div className="lesson-grid">
        <nav className="lesson-outline" aria-label={t.outline}>
          <strong>{courseTitle}</strong>
          <ol>
            {lesson.outline.map((item) => {
              const current = item.key === lesson.lesson.key;
              return (
                <li key={item.key}>
                  <Link
                    href={lessonHref(item.key)}
                    aria-current={current ? 'page' : undefined}
                    className={current ? 'is-current' : undefined}
                  >
                    <span className="lesson-outline-number">{item.number}</span>
                    <span>{localizedTitle(item, locale)}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="lesson-main">
          {video && view === 'player' ? (
            <div className="lesson-player" role="region" aria-label={t.player}>
              <YouTubeEmbed
                video={video}
                title={t.playerTitle}
                onFailure={onFailure}
              />
            </div>
          ) : (
            <div className="lesson-player lesson-unavailable">
              <Icon name="tv" />
              <h2>{t.unavailableTitle}</h2>
              <p>{t.unavailableBody}</p>
              <div className="lesson-links">
                {youtubeUrl && (
                  <ExternalLink
                    href={youtubeUrl}
                    label={t.watch}
                    t={t}
                    primary
                  />
                )}
                {lesson.lesson.sourceUrl && (
                  <ExternalLink
                    href={lesson.lesson.sourceUrl}
                    label={t.source}
                    t={t}
                  />
                )}
              </div>
            </div>
          )}
          <div className="lesson-actions" role="group" aria-label={t.actions}>
            <div className="lesson-links">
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
            </div>
            <div className="lesson-links">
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
            <div className="lesson-links">
              {youtubeUrl && (
                <ExternalLink href={youtubeUrl} label={t.watch} t={t} />
              )}
              {lesson.lesson.sourceUrl && (
                <ExternalLink
                  href={lesson.lesson.sourceUrl}
                  label={t.source}
                  t={t}
                />
              )}
            </div>
            <p className="lesson-xp">{t.xp}</p>
          </div>
        </div>
        <LessonNotes note={note} />
      </div>
    </section>
  );
}

export function LessonView({
  locale,
  result,
  note,
  scope,
  actions,
}: {
  locale: Locale;
  result: LessonResult;
  note: NoteResult;
  scope: string | null;
  actions: NoteActions;
}) {
  const t = text[locale];
  if (result.ok)
    return (
      <LessonWorkspace
        locale={locale}
        lesson={result.data}
        note={note}
        scope={scope}
        actions={actions}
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
    <section className="page-content">
      <h1>{t.lesson}</h1>
      <p role="status">{message}</p>
      {result.error === 'unauthenticated' ? (
        <p>
          <Link href="/login">{t.signIn}</Link>
        </p>
      ) : (
        (result.error === 'notFound' || result.error === 'locked') && (
          <p>
            <Link href="/roadmap">{t.toRoadmap}</Link>
          </p>
        )
      )}
    </section>
  );
}
