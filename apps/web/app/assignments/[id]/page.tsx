import { userIdSchema } from '@elzero/shared';
import { getPreferences } from '../../server-preferences';
import { reportCheck, startCheck } from './actions';
import { CheckRunner } from './check-runner';

const text = {
  en: { title: 'Assignment' },
  ar: { title: 'التكليف' },
};

// The full assignment experience is designed in #83. For now this page hosts
// the browser check runner for a submission (?submission=<id>); the API
// checks that the submission belongs to the signed-in learner.
export default async function Assignment({
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ submission?: string | string[] }>;
}) {
  const [{ locale }, query] = await Promise.all([
    getPreferences(),
    searchParams,
  ]);
  const submission = userIdSchema.safeParse(query.submission);
  return (
    <section className="page-content assignment-page">
      <h1>{text[locale].title}</h1>
      <CheckRunner
        locale={locale}
        submissionId={submission.success ? submission.data : null}
        actions={{ start: startCheck, report: reportCheck }}
      />
    </section>
  );
}
