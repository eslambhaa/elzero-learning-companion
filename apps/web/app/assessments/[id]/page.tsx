import { cache } from 'react';
import { roadmapTrackKeySchema } from '@elzero/shared';
import { getRoadmap } from '../../api-client';
import { stageTitle } from '../../roadmap/stage-model';
import { getPreferences } from '../../server-preferences';
import { assessmentText } from './assessment-copy';
import { AssessmentView, type AssessmentState } from './assessment-view';

// The official assessment page (#83c) at /assessments/[id], where [id] is the
// roadmap stage key (/assessments/html). It reads the stage's reviewed quiz
// fact from the roadmap and writes nothing. The metadata and the page share
// one roadmap request per render.
const loadRoadmap = cache(() => getRoadmap());

type Params = { params: Promise<{ id: string }> };

/** The decoded stage key; a malformed escape is kept as-is (the key check
 *  then refuses it). */
function decodeId(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

async function readState(id: string): Promise<AssessmentState> {
  const stageKey = decodeId(id);
  if (!roadmapTrackKeySchema.safeParse(stageKey).success)
    return { kind: 'notFound' };
  const result = await loadRoadmap();
  if (!result.ok)
    return result.error === 'unauthenticated'
      ? { kind: 'signedOut', stageKey }
      : { kind: 'error', stageKey };
  const stage = result.data.stages.find((entry) => entry.key === stageKey);
  return stage ? { kind: 'stage', stage } : { kind: 'notFound' };
}

export async function generateMetadata({ params }: Params) {
  const [{ locale }, { id }] = await Promise.all([getPreferences(), params]);
  const t = assessmentText[locale];
  const state = await readState(id);
  const title =
    state.kind === 'stage'
      ? `${t.titlePrefix}${stageTitle(state.stage, locale) || state.stage.key}`
      : t.title;
  return { title: `${title} | Elzero Learning Companion` };
}

export default async function Assessment({ params }: Params) {
  const [{ locale }, { id }] = await Promise.all([getPreferences(), params]);
  const state = await readState(id);
  return <AssessmentView locale={locale} state={state} />;
}
