import { getAssignment, getSavedPreferences } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import { reportCheck, startCheck, submitLink } from './actions';
import { AssignmentSignedOut, AssignmentView } from './assignment-view';

// The assignment page (#83a): the titles, the source link, the learner's
// latest submission, the GitHub-link form and the browser check runner (#35).
// The API decides the learner from the session and refuses locked stages.
// The route id and the signed-in user scope the learner's local code draft.
export default async function Assignment({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ locale }, { id }, scope] = await Promise.all([
    getPreferences(),
    params,
    getSignedInUserId(),
  ]);
  let assignmentKey = id;
  try {
    assignmentKey = decodeURIComponent(id);
  } catch {
    // A malformed escape is kept as-is; the API answers not found.
  }
  if (scope === null)
    return (
      <AssignmentSignedOut locale={locale} assignmentKey={assignmentKey} />
    );
  const [result, saved] = await Promise.all([
    getAssignment(assignmentKey),
    getSavedPreferences(),
  ]);
  return (
    <AssignmentView
      locale={locale}
      result={result}
      timeZone={saved.ok ? saved.data.timeZone : null}
      scope={scope}
      assignmentKey={assignmentKey}
      actions={{ start: startCheck, report: reportCheck, submit: submitLink }}
    />
  );
}
