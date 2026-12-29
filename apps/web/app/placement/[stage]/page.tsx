import {
  placementAttemptIdSchema,
  placementStageKeySchema,
} from '@elzero/shared';
import {
  getPlacementAttempt,
  getRoadmap,
  getSavedPreferences,
} from '../../api-client';
import { readPractical } from '../../_placement-practical/practical-read';
import { submitPracticalAction } from '../../_placement-practical/practical-actions';
import { allUnavailable } from '../../api-reachability';
import { getPreferences } from '../../server-preferences';
import { stageTitle as titleOf } from '../../roadmap/stage-model';
import { ServerWaking } from '../../server-waking';
import { getSignedInUserId } from '../../supabase-server';
import { wakingText } from '../../waking-copy';
import { startAttempt, submitAnswers } from './actions';
import { placementText } from './placement-copy';
import { PlacementTest } from './placement-test';
import {
  PlacementSignedOut,
  PlacementView,
  type PlacementState,
} from './placement-view';

// The placement page (#83b): /placement/[stage] is the conditions, then the
// open test in the same page (placement-test.tsx), and
// /placement/[stage]?attempt=<id> is a submitted attempt: its result and its
// practical part. An attempt that was not submitted shows the conditions, since
// leaving a test closes it. The API decides the learner from the session and
// checks the attempt's owner.
export default async function Placement({
  params,
  searchParams,
}: {
  params: Promise<{ stage: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale }, { stage }, query, scope] = await Promise.all([
    getPreferences(),
    params,
    searchParams,
    getSignedInUserId(),
  ]);
  let stageKey = stage;
  try {
    stageKey = decodeURIComponent(stage);
  } catch {
    // A malformed escape is kept as-is; the key check below refuses it.
  }
  const attemptParam = typeof query.attempt === 'string' ? query.attempt : null;
  const actions = {
    start: startAttempt,
    submit: submitAnswers,
    submitPractical: submitPracticalAction,
  };
  const view = (
    state: PlacementState,
    stageTitle: string | null = null,
    timeZone: string | null = null,
  ) => (
    <PlacementView
      locale={locale}
      stageKey={stageKey}
      stageTitle={stageTitle}
      timeZone={timeZone}
      state={state}
      actions={actions}
    />
  );
  if (!placementStageKeySchema.safeParse(stageKey).success)
    return view({ kind: 'notFound' });
  if (scope === null)
    return (
      <PlacementSignedOut
        locale={locale}
        stageKey={stageKey}
        attemptId={attemptParam}
      />
    );
  const parsedId =
    attemptParam === null
      ? null
      : placementAttemptIdSchema.safeParse(attemptParam);
  const attemptId = parsedId?.success ? parsedId.data : null;
  // One round of reads, no waterfall: the attempt and its practical part
  // (issue 117) only when the link names a well-formed attempt.
  const [roadmap, saved, attempt, practical] = await Promise.all([
    getRoadmap(),
    getSavedPreferences(),
    attemptId === null ? null : getPlacementAttempt(attemptId),
    attemptId === null ? null : readPractical(attemptId),
  ]);
  // Every read made failed as unavailable (the free API is usually
  // starting): the shared waking panel (183c) under the page title, as the
  // plain views show it.
  const reads = [roadmap, saved, attempt].filter((read) => read !== null);
  if (allUnavailable(reads))
    return (
      <ServerWaking
        pageClassName="page-content placement-page"
        header={
          <h1 className="placement-title">{placementText[locale].title}</h1>
        }
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: placementText[locale].loadFailedTitle,
          loadFailedBody: placementText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
  // The roadmap is the stage list; when it cannot load, the page goes on
  // without the stage's name.
  const found = roadmap.ok
    ? roadmap.data.stages.find((entry) => entry.key === stageKey)
    : undefined;
  if (roadmap.ok && !found) return view({ kind: 'notFound' });
  const title = found ? titleOf(found, locale) || null : null;
  const timeZone = saved.ok ? saved.data.timeZone : null;
  const test = (
    <PlacementTest
      locale={locale}
      stageKey={stageKey}
      stageTitle={title}
      timeZone={timeZone}
      actions={actions}
    />
  );
  if (parsedId === null) return test;
  if (attemptId === null || attempt === null)
    return view({ kind: 'attemptNotFound' }, title, timeZone);
  if (attempt.ok && attempt.data.stageKey !== stageKey)
    return view({ kind: 'attemptNotFound' }, title, timeZone);
  if (attempt.ok && attempt.data.submittedAt === null) return test;
  return view(
    { kind: 'attempt', attemptId, attempt, practical },
    title,
    timeZone,
  );
}
