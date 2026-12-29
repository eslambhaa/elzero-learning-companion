import { cache } from 'react';
import { notFound } from 'next/navigation';
import { getRoadmap } from '../../api-client';
import { pageMetadata } from '../../page-content';
import { getPreferences } from '../../server-preferences';
import {
  hasPlacementTest,
  stageDetail,
  stageSummaries,
} from '../stage-catalog';
import { resolveStageParam, stageTitle } from '../stage-model';
import { StageView } from './stage-view';

// The metadata and the page share one roadmap request per render (#80 AC14:
// no new API call).
const loadRoadmap = cache(() => getRoadmap());

type Params = { params: Promise<{ stage: string }> };

export async function generateMetadata({ params }: Params) {
  const [{ stage: param }, { locale }, result] = await Promise.all([
    params,
    getPreferences(),
    loadRoadmap(),
  ]);
  const stage = result.ok ? resolveStageParam(result.data.stages, param) : null;
  if (!stage) return pageMetadata('roadmap');
  return {
    title: `${stageTitle(stage, locale)} | Elzero Learning Companion`,
  };
}

export default async function RoadmapStage({ params }: Params) {
  const [{ stage: param }, { locale }, result] = await Promise.all([
    params,
    getPreferences(),
    loadRoadmap(),
  ]);
  if (!result.ok)
    return (
      <StageView locale={locale} result={result} stageKey="" detail={null} />
    );
  const stage = resolveStageParam(result.data.stages, param);
  if (!stage) notFound();
  // The inventory stays on the server; the view gets plain props.
  return (
    <StageView
      locale={locale}
      result={result}
      stageKey={stage.key}
      detail={stageDetail(stage.key)}
      placement={hasPlacementTest(stage.key)}
      summaries={stageSummaries(result.data.stages.map((entry) => entry.key))}
    />
  );
}
