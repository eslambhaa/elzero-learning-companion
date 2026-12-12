import { userIdSchema } from '@elzero/shared';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import { reportCheck, startCheck } from './actions';
import { CheckRunner } from './check-runner';

const text = {
  en: { title: 'Assignment' },
  ar: { title: 'التكليف' },
};

// The full assignment experience is designed in #83. For now this page hosts
// the browser check runner for a submission (?submission=<id>); the API
// checks that the submission belongs to the signed-in learner. The route id
// and the signed-in user scope the learner's local code draft (#35).
export default async function Assignment({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ submission?: string | string[] }>;
}) {
  const [{ locale }, query, { id }, scope] = await Promise.all([
    getPreferences(),
    searchParams,
    params,
    getSignedInUserId(),
  ]);
  let assignmentKey = id;
  try {
    assignmentKey = decodeURIComponent(id);
  } catch {
    // A malformed escape is kept as-is; it fails the key check, so no draft.
  }
  const submission = userIdSchema.safeParse(query.submission);
  return (
    <section className="page-content assignment-page">
      <h1>{text[locale].title}</h1>
      <CheckRunner
        locale={locale}
        submissionId={submission.success ? submission.data : null}
        assignmentKey={assignmentKey}
        scope={scope}
        actions={{ start: startCheck, report: reportCheck }}
      />
    </section>
  );
}
