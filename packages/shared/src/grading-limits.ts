// Limits for automated assignment checks (decisions #20.3). This is the only
// place these values live; change a value only with a new version. The job
// resources are values only: the first slice runs checks in the learner's
// browser (ADR-T03) and no worker exists yet (ADR-T01 deferred).
export const gradingLimits = {
  version: 1,
  // Check jobs a learner may create in a rolling hour, counted from DB rows.
  perLearnerPerHour: 10,
  // Queued or running jobs per learner and assignment.
  activePerLearnerAssignment: 1,
  // Check jobs all learners may create in a rolling day, counted from DB rows.
  globalPerDay: 500,
  maxSubmissionBytes: 1024 * 1024,
  // Retries after the first failed run; the next error needs a review.
  maxRetries: 2,
  job: {
    vCpu: 1,
    memoryMb: 512,
    // A queued or running job older than this counts as error_retryable.
    wallSeconds: 30,
  },
} as const;
