'use client';
import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { RoadmapResponse } from '@elzero/shared';
import type { ApiResult } from '../../api-preferences';
import type { Locale } from '../../preferences';
import { localizedTitle } from '../../lesson-player';
import {
  countLabel,
  formatDay,
  roadmapErrorMessage,
  roadmapText,
} from '../roadmap-copy';
import {
  BackIcon,
  BookIcon,
  ChecklistIcon,
  ExternalIcon,
  FolderIcon,
  PlayIcon,
  StageTile,
} from '../roadmap-icons';
import {
  orderStages,
  stageDescription,
  stageTitle,
  type StageDetail,
  type StageGroup,
  type StageSummary,
} from '../stage-model';

type Stage = RoadmapResponse['stages'][number];
type Quiz = Stage['quiz'];

const text = {
  en: {
    stage: 'Roadmap stage',
    back: 'Back to roadmap',
    content: 'Content',
    locked: 'Locked (preview only)',
    lockedNote:
      'This stage is preview only. Nothing in it can be completed yet.',
    choose: 'Choose a stage',
    go: 'Go',
    groups: 'Lesson groups and grouped assignments',
    groupsNote:
      "Assignments are grouped by the lesson ranges published on Elzero Web School's course page.",
    source: 'Elzero Web School',
    retrieved: 'retrieved',
    noGroups: 'Lesson groups for this stage are not available yet.',
    range: 'Lessons',
    ungrouped: 'Lessons without grouped assignments',
    openLessons: 'Lessons',
    openAssignments: 'Open on Elzero Web School',
    groupAssignments: 'Assignments in this group',
    opensElzero: '(opens Elzero Web School)',
    opensNewTab: '(opens in a new tab)',
    requirements: 'Stage completion requirements',
    requiredLessons: 'Lessons (source: Elzero)',
    requiredAssignments: 'Assignments (source: Elzero)',
    notAvailable: 'Not available yet',
    progress: "Your progress in this stage isn't available yet.",
    officialTest: 'Official Elzero test',
    quizUnknown: 'Not established yet',
    quizAbsent: 'Unavailable',
    quizAvailable: 'Open the official test',
    quizWarning: 'External results are not automatically verified.',
    quizSource: 'Source',
    quizDetails: 'Test details',
    placementTest: 'Placement test',
    placementOpen: 'Go to the test',
    placementNote:
      'If you already know this stage, show it with a theory and practical test written by this platform (unofficial).',
  },
  ar: {
    stage: 'مرحلة المسار',
    back: 'العودة للخارطة',
    content: 'إصدار المحتوى',
    locked: 'مقفول (معاينة فقط)',
    lockedNote: 'هذه المرحلة للمعاينة فقط، ولا يمكن إكمال أي شيء فيها بعد.',
    choose: 'اختر مرحلة',
    go: 'انتقال',
    groups: 'مجموعات الدروس والتكليفات المرتبطة',
    groupsNote:
      'التكليفات مجمّعة حسب نطاقات الدروس كما هي منشورة في صفحة الكورس على موقع أكاديمية الزيرو.',
    source: 'أكاديمية الزيرو',
    retrieved: 'تاريخ الجلب',
    noGroups: 'مجموعات الدروس لهذه المرحلة غير متاحة بعد.',
    range: 'الدروس',
    ungrouped: 'دروس بلا تكليفات مجمّعة',
    openLessons: 'الدروس',
    openAssignments: 'افتحها على موقع أكاديمية الزيرو',
    groupAssignments: 'تكليفات هذه المجموعة',
    opensElzero: '(يفتح موقع أكاديمية الزيرو)',
    opensNewTab: '(يفتح في تبويب جديد)',
    requirements: 'شروط إكمال المرحلة',
    requiredLessons: 'الدروس (المصدر: الزيرو)',
    requiredAssignments: 'التكليفات (المصدر: الزيرو)',
    notAvailable: 'غير متاح بعد',
    progress: 'تقدّمك في هذه المرحلة غير متاح بعد.',
    officialTest: 'اختبار الزيرو الرسمي',
    quizUnknown: 'لم يُحدَّد بعد',
    quizAbsent: 'غير متوفر',
    quizAvailable: 'افتح الاختبار الرسمي',
    quizWarning: 'لا نتحقق تلقائيًا من النتائج الخارجية.',
    quizSource: 'المصدر',
    quizDetails: 'تفاصيل الاختبار',
    placementTest: 'اختبار تحديد المستوى',
    placementOpen: 'اذهب إلى الاختبار',
    placementNote:
      'إن كنت تعرف محتوى هذه المرحلة، فأثبت ذلك باختبار نظري وعملي من إعداد المنصة (غير رسمي).',
  },
};
type Text = (typeof text)[Locale];

function External({
  href,
  className,
  children,
  hint,
  ltr = false,
  describedBy,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
  /** Visually hidden text that says where the new tab goes. */
  hint: string;
  ltr?: boolean;
  describedBy?: string;
}) {
  return (
    <a
      className={className}
      href={href}
      dir={ltr ? 'ltr' : undefined}
      target="_blank"
      rel="noopener noreferrer"
      aria-describedby={describedBy}
    >
      {children}
      <span className="visually-hidden"> {hint}</span>
    </a>
  );
}

function Day({ locale, day }: { locale: Locale; day: string }) {
  return <time dateTime={day}>{formatDay(locale, day)}</time>;
}

function GroupRow({
  t,
  locale,
  group,
  locked,
}: {
  t: Text;
  locale: Locale;
  group: StageGroup;
  locked: boolean;
}) {
  const arabic = locale === 'ar' && group.titleAr;
  const titleId = React.useId();
  return (
    <li className="stage-group" data-group={group.key}>
      <div className="stage-group-info">
        <div className="stage-group-name">
          <span className="stage-range">
            {t.range}{' '}
            <bdi dir="ltr">
              {group.firstLesson}–{group.lastLesson}
            </bdi>
          </span>
          <h3 id={titleId} className="stage-group-title">
            {arabic ? (
              group.titleAr
            ) : group.titleEn ? (
              <bdi>{group.titleEn}</bdi>
            ) : (
              t.ungrouped
            )}
          </h3>
        </div>
        <p className="stage-group-counts">
          <BookIcon />
          <span>
            {countLabel(locale, 'lesson', group.lessonCount)}
            {group.assignmentsUrl !== null && (
              <> • {countLabel(locale, 'assignment', group.assignmentCount)}</>
            )}
          </span>
        </p>
      </div>
      {!locked && (group.lessonKey || group.assignmentsUrl) && (
        <div className="stage-group-actions">
          {group.lessonKey && (
            <Link
              className="stage-button stage-button-outlined"
              href={`/learn/${encodeURIComponent(group.lessonKey)}`}
              aria-describedby={titleId}
            >
              <PlayIcon />
              {t.openLessons}
            </Link>
          )}
          {group.assignmentsUrl && (
            <External
              className="stage-button stage-button-outlined"
              href={group.assignmentsUrl}
              hint={t.opensElzero}
              describedBy={titleId}
            >
              <ExternalIcon />
              {t.openAssignments}
            </External>
          )}
        </div>
      )}
      {!locked && group.assignments.length > 0 && (
        <ul className="stage-group-assignments" aria-label={t.groupAssignments}>
          {group.assignments.map((assignment) => (
            <li key={assignment.key}>
              <Link
                href={`/assignments/${encodeURIComponent(assignment.key)}`}
                aria-describedby={titleId}
              >
                <bdi>{localizedTitle(assignment, locale)}</bdi>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function QuizRow({
  t,
  locale,
  quiz,
  stageKey,
}: {
  t: Text;
  locale: Locale;
  quiz: Quiz;
  stageKey: string;
}) {
  return (
    <div className="stage-quiz">
      <div className="stage-requirement">
        <span>{t.officialTest}</span>
        {quiz.state === 'unknown' ? (
          <span className="roadmap-badge">{t.quizUnknown}</span>
        ) : quiz.state === 'absent' ? (
          <span className="roadmap-badge roadmap-badge-info">
            {t.quizAbsent}
          </span>
        ) : (
          <External
            className="stage-quiz-link"
            href={quiz.quizUrl}
            hint={t.opensNewTab}
          >
            {t.quizAvailable}
            <ExternalIcon />
          </External>
        )}
      </div>
      {quiz.state === 'available' && (
        <p className="stage-quiz-warning">{t.quizWarning}</p>
      )}
      {quiz.state !== 'unknown' && (
        <p className="stage-quiz-source">
          {t.quizSource}:{' '}
          <External href={quiz.sourceUrl} hint={t.opensNewTab}>
            <bdi>{quiz.sourceName}</bdi>
          </External>{' '}
          · <Day locale={locale} day={quiz.retrievedOn} />
        </p>
      )}
      {quiz.state !== 'unknown' && (
        <Link
          className="stage-quiz-details"
          href={`/assessments/${encodeURIComponent(stageKey)}`}
        >
          {t.quizDetails}
        </Link>
      )}
    </div>
  );
}

function StageSwitcher({
  t,
  locale,
  stages,
  stageKey,
  summaries,
}: {
  t: Text;
  locale: Locale;
  stages: readonly Stage[];
  stageKey: string;
  summaries: Readonly<Record<string, StageSummary>>;
}) {
  const router = useRouter();
  const id = React.useId();
  // Navigation happens on submit only, so moving through the options with
  // the keyboard never leaves the page.
  return (
    <form
      className="stage-switcher"
      onSubmit={(event) => {
        event.preventDefault();
        const select = event.currentTarget.elements.namedItem('stage');
        if (select instanceof HTMLSelectElement && select.value)
          router.push(`/roadmap/${encodeURIComponent(select.value)}`);
      }}
    >
      <label className="visually-hidden" htmlFor={id}>
        {t.choose}
      </label>
      <select id={id} name="stage" defaultValue={stageKey}>
        {orderStages(stages, summaries).map((stage) => (
          <option key={stage.key} value={stage.key}>
            {`${stage.ordinal}. ${stageTitle(stage, locale)}`}
          </option>
        ))}
      </select>
      <button type="submit">{t.go}</button>
    </form>
  );
}

export function StageView({
  locale,
  result,
  stageKey,
  detail,
  placement = false,
  summaries = {},
}: {
  locale: Locale;
  result: ApiResult<RoadmapResponse>;
  /** The decoded stage key that the page found in the roadmap. */
  stageKey: string;
  /** Source and lesson groups from stageDetail on the server, or null. */
  detail: StageDetail | null;
  /** Whether the stage has a published placement test (hasPlacementTest). */
  placement?: boolean;
  /** Classifications from stageSummaries on the server, for the switcher. */
  summaries?: Readonly<Record<string, StageSummary>>;
}) {
  const t = text[locale];
  const stage = result.ok
    ? result.data.stages.find((entry) => entry.key === stageKey)
    : undefined;
  const back = (
    <Link className="stage-back" href="/roadmap">
      <BackIcon />
      {t.back}
    </Link>
  );
  if (!result.ok || !result.data.version || !stage)
    return (
      <section className="page-content stage-page">
        <header className="stage-header">
          <div className="stage-chips">{back}</div>
          <h1 className="stage-title">{t.stage}</h1>
        </header>
        <p className="roadmap-message" role="status">
          {!result.ok
            ? roadmapErrorMessage(locale, result.error)
            : roadmapText[locale].empty}
        </p>
      </section>
    );

  const locked = stage.access.state === 'locked';
  const description = stageDescription(stage.key, locale);
  const summary =
    detail ??
    (Object.hasOwn(summaries, stage.key) ? summaries[stage.key] : null);
  const count = (value: number | null | undefined) =>
    value === null || value === undefined ? t.notAvailable : value;
  return (
    <section className="page-content stage-page">
      <header className="stage-header">
        <div className="stage-chips">
          {back}
          <span className="roadmap-badge">
            {t.content} <bdi>{result.data.version.label}</bdi>
          </span>
          {locked && (
            <span className="roadmap-badge roadmap-badge-warning">
              {t.locked}
            </span>
          )}
        </div>
        <div className="stage-title-row">
          <h1 className="stage-title">
            <StageTile stageKey={stage.key} className="stage-tile" />
            <span>
              <bdi>{stageTitle(stage, locale)}</bdi>
              {description && <> — {description}</>}
            </span>
          </h1>
          <StageSwitcher
            t={t}
            locale={locale}
            stages={result.data.stages}
            stageKey={stage.key}
            summaries={summaries}
          />
        </div>
      </header>
      <div className="stage-layout">
        <section
          className="stage-card stage-main"
          aria-labelledby="stage-groups"
        >
          <div className="stage-card-header">
            <div>
              <h2 id="stage-groups" className="stage-card-title">
                <FolderIcon />
                {t.groups}
              </h2>
              <p className="stage-card-note">{t.groupsNote}</p>
            </div>
            {detail?.sourceUrl && (
              <p className="stage-source">
                <External
                  href={detail.sourceUrl}
                  ltr
                  className="stage-source-url"
                  hint={t.opensElzero}
                >
                  {detail.sourceUrl.replace(/^https:\/\//, '')}
                </External>
                <span>
                  {t.source}
                  {detail.retrievedOn && (
                    <>
                      {' '}
                      · {t.retrieved}{' '}
                      <Day locale={locale} day={detail.retrievedOn} />
                    </>
                  )}
                </span>
              </p>
            )}
          </div>
          {locked && stage.access.state === 'locked' && (
            <div className="stage-locked" role="note">
              <p dir="auto">{stage.access.preview}</p>
              <p>{t.lockedNote}</p>
            </div>
          )}
          {detail ? (
            <ol className="stage-groups">
              {detail.groups.map((group) => (
                <GroupRow
                  key={group.key}
                  t={t}
                  locale={locale}
                  group={group}
                  locked={locked}
                />
              ))}
            </ol>
          ) : (
            <p className="stage-empty">{t.noGroups}</p>
          )}
        </section>
        <aside
          className="stage-card stage-side"
          aria-labelledby="stage-requirements"
        >
          <h2 id="stage-requirements" className="stage-card-title">
            <ChecklistIcon />
            {t.requirements}
          </h2>
          <dl className="stage-requirements">
            <div className="stage-requirement">
              <dt>{t.requiredLessons}</dt>
              <dd>{count(summary?.lessonCount)}</dd>
            </div>
            <div className="stage-requirement">
              <dt>{t.requiredAssignments}</dt>
              <dd>{count(summary?.assignmentCount)}</dd>
            </div>
          </dl>
          <p className="stage-progress-note">{t.progress}</p>
          <hr />
          <QuizRow
            t={t}
            locale={locale}
            quiz={stage.quiz}
            stageKey={stage.key}
          />
          {/* Shown on a locked stage too: passing is a way to open it. */}
          {placement && (
            <>
              <hr />
              <div className="stage-quiz">
                <div className="stage-requirement">
                  <span>{t.placementTest}</span>
                  <Link
                    className="stage-quiz-link"
                    href={`/placement/${encodeURIComponent(stage.key)}`}
                  >
                    {t.placementOpen}
                  </Link>
                </div>
                <p>{t.placementNote}</p>
              </div>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
