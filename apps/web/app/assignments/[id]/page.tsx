import {
  getAssignment,
  getCodeDraft,
  getSavedPreferences,
} from '../../api-client';
import { assignmentEntry } from '../../roadmap/stage-catalog';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import {
  loadDraft,
  reportCheck,
  saveDraft,
  startCheck,
  submitLink,
} from './actions';
import { hasBrowserCheck } from './assignment-copy';
import { AssignmentSignedOut, AssignmentView } from './assignment-view';

// The assignment page (#83a): the titles, the source link, the learner's
// latest submission, the GitHub-link form, the browser check runner (#35) for
// HTML and CSS or a human-review note, and the group's assignments (#41).
// The API decides the learner from the session and refuses locked stages.
// The route id and the signed-in user scope the learner's local code draft;
// the draft in their account (#126) is loaded with the assignment.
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
  const [result, saved, draft] = await Promise.all([
    getAssignment(assignmentKey),
    getSavedPreferences(),
    getCodeDraft(assignmentKey),
  ]);
  // The group's assignments from the server-only catalog (sync, no request).
  const entry = assignmentEntry(assignmentKey);
  return (
    <AssignmentView
      locale={locale}
      result={result}
      siblings={entry?.siblings ?? []}
      hasBrowserCheck={
        result.ok && hasBrowserCheck(result.data.course.key, assignmentKey)
      }
      timeZone={saved.ok ? saved.data.timeZone : null}
      scope={scope}
      assignmentKey={assignmentKey}
      draft={draft}
      actions={{
        start: startCheck,
        report: reportCheck,
        submit: submitLink,
        loadDraft,
        saveDraft,
      }}
    />
  );
}
