'use client';
import React from 'react';
import Link from 'next/link';
import {
  initialRoadmapState,
  roadmapReducer,
  type RoadmapState,
} from '../roadmap-state';
import type { RoadmapResponse } from '@elzero/shared';
import type { ApiResult } from '../api-preferences';
import type { Locale } from '../preferences';

const text = {
  en: {
    quizUnknown: 'Official quiz availability has not been established.',
    quizAbsent: 'Official quiz unavailable.',
    quizAvailable: 'Open external official quiz',
    quizWarning: 'External results are not automatically verified.',
    source: 'Source',
    preview: 'Preview locked stage',
    close: 'Close',
    startLesson: 'Start first lesson',
    title: 'Roadmap',
    login: 'Sign in to view the roadmap.',
    unavailable: 'Roadmap service is unavailable.',
    error: 'The roadmap could not be loaded.',
    empty: 'No published roadmap is available yet.',
    noStages: 'This published version has no stages.',
    list: 'List',
    graph: 'Skill tree',
    all: 'All',
    main: 'Main',
    extra: 'Extra',
    filter: 'Filter',
    version: 'Version',
    classification:
      'Classification is not available yet; unknown stages remain visible in every filter.',
    edges:
      'Prerequisites are not available yet; the arrangement does not show dependencies.',
    access:
      'Access status is not available yet. Stage details and completion are unavailable.',
  },
  ar: {
    quizUnknown: 'لم يتم تحديد توفر الاختبار الرسمي بعد.',
    quizAbsent: 'الاختبار الرسمي غير متاح.',
    quizAvailable: 'افتح الاختبار الرسمي الخارجي',
    quizWarning: 'النتائج الخارجية لا يتم التحقق منها تلقائيًا.',
    source: 'المصدر',
    preview: 'معاينة المرحلة المقفولة',
    close: 'إغلاق',
    startLesson: 'ابدأ أول درس',
    title: 'المسار',
    login: 'سجّل الدخول لعرض المسار.',
    unavailable: 'خدمة المسار غير متاحة.',
    error: 'تعذّر تحميل المسار.',
    empty: 'لا يوجد مسار منشور بعد.',
    noStages: 'لا يحتوي هذا الإصدار المنشور على مراحل.',
    list: 'قائمة',
    graph: 'شجرة المهارات',
    all: 'الكل',
    main: 'الأساسي',
    extra: 'الإضافي',
    filter: 'تصفية',
    version: 'الإصدار',
    classification:
      'تصنيف المراحل غير متاح بعد؛ تظهر المراحل غير المعروفة في كل التصفيات.',
    edges: 'المتطلبات السابقة غير متاحة بعد؛ هذا الترتيب لا يوضح الاعتماديات.',
    access: 'حالة الوصول غير متاحة بعد. تفاصيل المراحل وإكمالها غير متاحين.',
  },
};
function StartLesson({
  lessonKey,
  label,
}: {
  lessonKey: string | undefined;
  label: string;
}) {
  if (lessonKey === undefined) return null;
  return (
    <Link
      className="roadmap-start-lesson"
      href={`/learn/${encodeURIComponent(lessonKey)}`}
    >
      {label}
    </Link>
  );
}
export function RoadmapView({
  locale,
  result,
  firstLessons = {},
}: {
  locale: Locale;
  result: ApiResult<RoadmapResponse>;
  /** Stage key to its first lesson key, from firstLessonKeys on the server. */
  firstLessons?: Readonly<Record<string, string>>;
}) {
  const [{ view, filter }, dispatch] = React.useReducer(
    roadmapReducer,
    initialRoadmapState,
  );
  const t = text[locale];
  const [preview, setPreview] = React.useState('');
  const dialog = React.useRef<HTMLDialogElement>(null);
  return (
    <section className="page-content">
      <h1>{t.title}</h1>
      {!result.ok ? (
        <p role="status">
          {result.error === 'unauthenticated'
            ? t.login
            : result.error === 'unavailable'
              ? t.unavailable
              : t.error}
        </p>
      ) : !result.data.version ? (
        <p>{t.empty}</p>
      ) : (
        <>
          <p>
            {t.version}: {result.data.version.label}
          </p>
          <div className="roadmap-controls">
            <div className="roadmap-segments" role="group" aria-label={t.title}>
              <button
                type="button"
                aria-pressed={view === 'list'}
                onClick={() => dispatch({ type: 'view', value: 'list' })}
              >
                {t.list}
              </button>{' '}
              <button
                type="button"
                aria-pressed={view === 'graph'}
                onClick={() => dispatch({ type: 'view', value: 'graph' })}
              >
                {t.graph}
              </button>
            </div>
            <label>
              {t.filter}{' '}
              <select
                value={filter}
                onChange={(event) =>
                  dispatch({
                    type: 'filter',
                    value: event.target.value as RoadmapState['filter'],
                  })
                }
              >
                <option value="all">{t.all}</option>
                <option value="main">{t.main}</option>
                <option value="extra">{t.extra}</option>
              </select>
            </label>
          </div>
          <p>{t.classification}</p>
          <p>{t.access}</p>
          {view === 'graph' && <p>{t.edges}</p>}
          {result.data.stages.length === 0 && <p>{t.noStages}</p>}
          <ol className={view === 'graph' ? 'roadmap-graph' : 'roadmap-list'}>
            {result.data.stages.map((stage) => (
              <li key={stage.key} value={stage.position}>
                <span>
                  {locale === 'ar'
                    ? (stage.titleAr ?? stage.titleEn)
                    : (stage.titleEn ?? stage.titleAr)}
                </span>
                <div>
                  {stage.quiz.state === 'unknown' ? (
                    t.quizUnknown
                  ) : (
                    <>
                      {stage.quiz.state === 'absent' ? (
                        t.quizAbsent
                      ) : (
                        <>
                          <a
                            href={stage.quiz.quizUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t.quizAvailable}
                          </a>
                          <p>{t.quizWarning}</p>
                        </>
                      )}
                      <p>
                        {t.source}:{' '}
                        <a
                          href={stage.quiz.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {stage.quiz.sourceName}
                        </a>{' '}
                        ·{' '}
                        <time dateTime={stage.quiz.retrievedOn}>
                          {stage.quiz.retrievedOn}
                        </time>
                      </p>
                    </>
                  )}
                </div>
                {stage.access.state !== 'locked' && (
                  <StartLesson
                    lessonKey={
                      Object.hasOwn(firstLessons, stage.key)
                        ? firstLessons[stage.key]
                        : undefined
                    }
                    label={t.startLesson}
                  />
                )}
                {stage.access.state === 'locked' && (
                  <button
                    className="roadmap-preview-button"
                    type="button"
                    onClick={() => {
                      if (stage.access.state === 'locked') {
                        setPreview(stage.access.preview);
                        dialog.current?.showModal();
                      }
                    }}
                  >
                    {t.preview}
                  </button>
                )}
              </li>
            ))}
          </ol>
          <dialog
            className="roadmap-dialog"
            ref={dialog}
            aria-label={t.preview}
          >
            <p>{preview}</p>
            <button type="button" onClick={() => dialog.current?.close()}>
              {t.close}
            </button>
          </dialog>
        </>
      )}
    </section>
  );
}
