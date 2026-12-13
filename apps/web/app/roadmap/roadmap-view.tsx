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
import { countLabel, roadmapErrorMessage, roadmapText } from './roadmap-copy';
import {
  filterCounts,
  filterStages,
  orderStages,
  stageDescription,
  stageTitle,
  type StageClassification,
  type StageSummary,
} from './stage-model';
import {
  BookIcon,
  EyeIcon,
  ForwardIcon,
  InfoIcon,
  ListIcon,
  StageTile,
  TreeIcon,
  stageColorStyle,
} from './roadmap-icons';

type Stage = RoadmapResponse['stages'][number];
type OrderedStage = Stage & {
  classification: StageClassification;
  ordinal: number;
};

type Text = (typeof roadmapText)[Locale];

function Counts({
  locale,
  summary,
}: {
  locale: Locale;
  summary: StageSummary | undefined;
}) {
  if (
    !summary ||
    summary.lessonCount === null ||
    summary.assignmentCount === null
  )
    return null;
  return (
    <p className="roadmap-card-counts">
      <BookIcon />
      <span>
        {countLabel(locale, 'lesson', summary.lessonCount)} •{' '}
        {countLabel(locale, 'assignment', summary.assignmentCount)}
      </span>
    </p>
  );
}

function ClassBadge({
  t,
  classification,
}: {
  t: Text;
  classification: StageClassification;
}) {
  if (classification === 'unknown') return null;
  return (
    <span className={`roadmap-badge roadmap-badge-${classification}`}>
      {classification === 'main' ? t.main : t.extra}
    </span>
  );
}

function StageAction({
  t,
  stage,
  describedBy,
  onPreview,
}: {
  t: Text;
  stage: OrderedStage;
  /** The card title's id, so each action has a distinct description. */
  describedBy: string;
  onPreview: (preview: string, trigger: HTMLButtonElement) => void;
}) {
  if (stage.access.state === 'locked') {
    const preview = stage.access.preview;
    return (
      <button
        className="roadmap-action roadmap-preview-button"
        type="button"
        aria-describedby={describedBy}
        onClick={(event) => onPreview(preview, event.currentTarget)}
      >
        <EyeIcon />
        {t.preview}
      </button>
    );
  }
  return (
    <Link
      className="roadmap-action roadmap-open"
      href={`/roadmap/${encodeURIComponent(stage.key)}`}
      aria-describedby={describedBy}
    >
      {t.open}
      <ForwardIcon />
    </Link>
  );
}

export function RoadmapView({
  locale,
  result,
  summaries = {},
  initialState = initialRoadmapState,
}: {
  locale: Locale;
  result: ApiResult<RoadmapResponse>;
  /** Classification and stated counts, from stageSummaries on the server. */
  summaries?: Readonly<Record<string, StageSummary>>;
  /** Seeds the List/Skill tree and All/Main/Extra state. */
  initialState?: RoadmapState;
}) {
  const [{ view, filter }, dispatch] = React.useReducer(
    roadmapReducer,
    initialState,
  );
  const t = roadmapText[locale];
  const baseId = React.useId();
  const [preview, setPreview] = React.useState('');
  const dialog = React.useRef<HTMLDialogElement>(null);
  const trigger = React.useRef<HTMLButtonElement | null>(null);
  const openPreview = (text: string, button: HTMLButtonElement) => {
    trigger.current = button;
    setPreview(text);
    dialog.current?.showModal();
  };

  const stages = result.ok ? result.data.stages : [];
  const version = result.ok ? result.data.version : null;
  const ordered = orderStages(stages, summaries);
  const counts = filterCounts(ordered);
  const visible = filterStages(ordered, filter);
  const ready = version !== null && stages.length > 0;
  const summaryOf = (key: string) =>
    Object.hasOwn(summaries, key) ? summaries[key] : undefined;

  // The card and the skill-tree node share one body with one action.
  const stageBody = (stage: OrderedStage, Heading: 'h2' | 'h3') => {
    const description = stageDescription(stage.key, locale);
    // The list and the skill tree never render together, so the ordinal
    // keeps the id unique.
    const titleId = `${baseId}-stage-${stage.ordinal}`;
    return (
      <>
        <div className="roadmap-card-head">
          <StageTile stageKey={stage.key} className="roadmap-tile" />
          <div className="roadmap-card-titles">
            <div className="roadmap-card-name">
              <Heading id={titleId} className="roadmap-card-title">
                {stage.ordinal}. <bdi>{stageTitle(stage, locale)}</bdi>
              </Heading>
              <ClassBadge t={t} classification={stage.classification} />
              {stage.access.state === 'locked' && (
                <span className="roadmap-badge roadmap-badge-warning">
                  {t.locked}
                </span>
              )}
            </div>
            {description && (
              <p className="roadmap-card-description">{description}</p>
            )}
          </div>
        </div>
        <Counts locale={locale} summary={summaryOf(stage.key)} />
        <div className="roadmap-card-foot">
          <span className="roadmap-prerequisites">{t.prerequisites}</span>
          <StageAction
            t={t}
            stage={stage}
            describedBy={titleId}
            onPreview={openPreview}
          />
        </div>
      </>
    );
  };

  const sections: Array<[StageClassification, string]> = [
    ['main', t.mainSection],
    ['extra', t.extraSection],
    ['unknown', t.unknownSection],
  ];

  return (
    <section className="page-content roadmap-page">
      <header className="roadmap-header">
        <div className="roadmap-heading">
          {version && (
            <p className="roadmap-eyebrow">
              <span className="roadmap-dot" aria-hidden="true" />
              <span>
                {t.eyebrow} • {t.versionPrefix}
                <bdi>{version.label}</bdi>
              </span>
            </p>
          )}
          <h1>
            {ready
              ? `${t.title} (${stages.length} ${t.courses(stages.length)})`
              : t.title}
          </h1>
          {ready && <p className="roadmap-description">{t.description}</p>}
        </div>
        {ready && (
          <div className="roadmap-controls">
            <div
              className="roadmap-segments"
              role="group"
              aria-label={t.filter}
            >
              {(['all', 'main', 'extra'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => dispatch({ type: 'filter', value })}
                >
                  {t[value]} ({counts[value]})
                </button>
              ))}
            </div>
            <div className="roadmap-segments" role="group" aria-label={t.view}>
              <button
                type="button"
                aria-pressed={view === 'list'}
                onClick={() => dispatch({ type: 'view', value: 'list' })}
              >
                <ListIcon />
                {t.list}
              </button>
              <button
                type="button"
                aria-pressed={view === 'graph'}
                onClick={() => dispatch({ type: 'view', value: 'graph' })}
              >
                <TreeIcon />
                {t.graph}
              </button>
            </div>
          </div>
        )}
      </header>
      {!result.ok ? (
        <p className="roadmap-message" role="status">
          {roadmapErrorMessage(locale, result.error)}
        </p>
      ) : !version ? (
        <p className="roadmap-message">{t.empty}</p>
      ) : stages.length === 0 ? (
        <p className="roadmap-message">{t.noStages}</p>
      ) : (
        <>
          <div className="roadmap-notice" role="note" aria-label={t.notices}>
            <InfoIcon />
            <div>
              {ordered.some((stage) => stage.classification === 'unknown') && (
                <p>{t.classification}</p>
              )}
              <p>{t.access}</p>
              {view === 'graph' && <p>{t.edges}</p>}
            </div>
          </div>
          {view === 'list' ? (
            <ol className="roadmap-grid">
              {visible.map((stage) => (
                <li
                  key={stage.key}
                  className="roadmap-card"
                  data-stage={stage.key}
                  style={stageColorStyle(stage.key)}
                >
                  {stageBody(stage, 'h2')}
                </li>
              ))}
            </ol>
          ) : (
            <div className="roadmap-tree">
              {sections.map(([classification, heading]) => {
                const members = visible.filter(
                  (stage) => stage.classification === classification,
                );
                if (members.length === 0) return null;
                const id = `roadmap-tree-${classification}`;
                return (
                  <section
                    key={classification}
                    className="roadmap-tree-section"
                    aria-labelledby={id}
                  >
                    <h2 id={id}>{heading}</h2>
                    <ol className="roadmap-tree-grid">
                      {members.map((stage) => (
                        <li
                          key={stage.key}
                          className="roadmap-card roadmap-node"
                          data-stage={stage.key}
                          style={stageColorStyle(stage.key)}
                        >
                          {stageBody(stage, 'h3')}
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
            </div>
          )}
          <dialog
            className="roadmap-dialog"
            ref={dialog}
            aria-labelledby="roadmap-dialog-title"
            onClose={() => trigger.current?.focus()}
          >
            <h2 id="roadmap-dialog-title">{t.previewTitle}</h2>
            <p dir="auto">{preview}</p>
            <button type="button" onClick={() => dialog.current?.close()}>
              {t.close}
            </button>
          </dialog>
        </>
      )}
    </section>
  );
}
