import {
  getAssignment,
  getCodeDraft,
  getSavedPreferences,
} from '../../api-client';
import { allUnavailable } from '../../api-reachability';
import { assignmentEntry } from '../../roadmap/stage-catalog';
import { getPreferences } from '../../server-preferences';
import { ServerWaking } from '../../server-waking';
import { getSignedInUserId } from '../../supabase-server';
import { wakingText } from '../../waking-copy';
import {
  loadDraft,
  reportCheck,
  saveDraft,
  startCheck,
  submitCode,
  submitLink,
} from './actions';
import { assignmentText, hasBrowserCheck } from './assignment-copy';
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
  // Every read failed as unavailable (the free API is usually starting): the
  // shared waking panel (183c) under the page title, as the error view shows
  // it. The draft read reports its result as a status.
  if (allUnavailable([result, saved]) && draft.status === 'unavailable')
    return (
      <ServerWaking
        pageClassName="page-content assignment-page"
        header={
          <h1 className="assignment-title">{assignmentText[locale].title}</h1>
        }
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: assignmentText[locale].loadFailedTitle,
          loadFailedBody: assignmentText[locale].loadFailedBody,
        }}
        layout={{
          waiting: 'dashboard-waking-alone',
          alone: 'dashboard-waking-alone',
        }}
      />
    );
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
        submitCode,
        loadDraft,
        saveDraft,
      }}
    />
  );
}
