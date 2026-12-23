// #125 (review round 1, finding 1): how a failed JavaScript case says why.
/** Why a JS case was not met: the sentence in the page locale, then the run's
 *  detail. The detail is the learner's own (a thrown message, a returned
 *  value, an engine error), so it sits in its own LTR <bdi>: its bidi
 *  controls and punctuation cannot reorder the sentence or the row. */
export function JsCaseReason({
  message,
  detail,
}: {
  message: string;
  detail: string | null;
}) {
  return (
    <small>
      {message}
      {detail !== null && (
        <>
          {' '}
          <bdi dir="ltr">{detail}</bdi>
        </>
      )}
    </small>
  );
}
