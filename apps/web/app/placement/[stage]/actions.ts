'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  PLACEMENT_ANSWER_MAX_LENGTH,
  PLACEMENT_ANSWERS_MAX,
  placementAttemptIdSchema,
  placementStageKeySchema,
  placementSubmitSchema,
} from '@elzero/shared';
import {
  startPlacementAttempt,
  submitPlacementAnswers,
} from '../../api-client';
import type { StartState, SubmitState } from './placement-copy';

// The placement page's two writes (#83b). The view binds the route's stage
// key (and attempt id); the API checks the learner and the attempt again.
//
// Neither route takes an idempotency key, so a retry after an unknown
// outcome relies on the API: repeating a start resumes the learner's open
// attempt (never two open attempts), and repeating a submit that was already
// stored answers 409, which redirects to the stored result like a success.

const attemptPath = (stageKey: string, attemptId: string) =>
  `/placement/${encodeURIComponent(stageKey)}?attempt=${encodeURIComponent(attemptId)}`;

// useActionState also passes the previous state and the form; a start has
// no input of its own, so both are ignored.
export async function startAttempt(stageKey: unknown): Promise<StartState> {
  const key = placementStageKeySchema.safeParse(stageKey);
  if (!key.success)
    return { status: 'error', error: 'notFound', retryEligibleAt: null };
  const result = await startPlacementAttempt(key.data);
  if (!result.ok)
    return {
      status: 'error',
      error: result.error,
      retryEligibleAt: result.retryEligibleAt,
    };
  if (result.data.stageKey !== key.data)
    return { status: 'error', error: 'failed', retryEligibleAt: null };
  redirect(attemptPath(key.data, result.data.id));
}

export async function submitAnswers(
  stageKey: unknown,
  attemptId: unknown,
  _previous: SubmitState,
  form: FormData,
): Promise<SubmitState> {
  // Only the answer.* text fields; the form keeps what was typed on an error.
  const answers: { questionKey: string; answer: string }[] = [];
  for (const [name, value] of form.entries())
    if (name.startsWith('answer.') && typeof value === 'string')
      answers.push({ questionKey: name.slice(7), answer: value });
  const values: Record<string, string> = Object.fromEntries(
    answers
      .slice(0, PLACEMENT_ANSWERS_MAX)
      .map(({ questionKey, answer }) => [
        questionKey,
        answer.slice(0, PLACEMENT_ANSWER_MAX_LENGTH),
      ]),
  );
  const key = placementStageKeySchema.safeParse(stageKey);
  const id = placementAttemptIdSchema.safeParse(attemptId);
  const body = placementSubmitSchema.safeParse({ answers });
  if (!key.success || !id.success || !body.success)
    return { status: 'error', error: 'invalid', values };
  const result = await submitPlacementAnswers(id.data, body.data);
  if (!result.ok && result.error !== 'alreadySubmitted')
    return { status: 'error', error: result.error, values };
  revalidatePath(`/placement/${encodeURIComponent(key.data)}`);
  redirect(attemptPath(key.data, id.data));
}
