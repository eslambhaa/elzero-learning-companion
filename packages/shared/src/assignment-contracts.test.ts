import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assignmentKeySchema,
  assignmentResponseSchema,
  githubRepositoryUrlSchema,
  submissionCreateSchema,
  submissionIdSchema,
  submissionSchema,
} from './index.js';

const cssGroup = 'css.assignments-01-04';

test('accepted GitHub URLs are normalized', () => {
  for (const [input, output] of [
    ['https://github.com/owner/repo', 'https://github.com/owner/repo'],
    ['https://github.com/owner/repo/', 'https://github.com/owner/repo'],
    ['https://GitHub.com/owner/repo/', 'https://github.com/owner/repo'],
    ['HTTPS://GITHUB.COM/Owner/Repo', 'https://github.com/Owner/Repo'],
    [
      'https://github.com/owner/repo/tree/main/src',
      'https://github.com/owner/repo/tree/main/src',
    ],
    [
      'https://github.com/owner/repo/blob/main/index.html',
      'https://github.com/owner/repo/blob/main/index.html',
    ],
    ['https://github.com/a-b/my.repo_1', 'https://github.com/a-b/my.repo_1'],
  ]) {
    assert.equal(githubRepositoryUrlSchema.parse(input), output, input);
  }
});

test('rejected GitHub URLs fail validation', () => {
  const rejected = [
    // Other schemes.
    'http://github.com/owner/repo',
    'ftp://github.com/owner/repo',
    'javascript:alert(1)//github.com/owner/repo',
    'git@github.com:owner/repo.git',
    'ssh://github.com/owner/repo',
    'github.com/owner/repo',
    '//github.com/owner/repo',
    // Other hosts.
    'https://www.github.com/owner/repo',
    'https://owner.github.io/repo',
    'https://gist.github.com/owner/repo',
    'https://github.com.evil.com/owner/repo',
    'https://evilgithub.com/owner/repo',
    // Userinfo and ports.
    'https://user@github.com/owner/repo',
    'https://user:pass@github.com/owner/repo',
    'https://github.com:443/owner/repo',
    'https://github.com:8080/owner/repo',
    'https://github.com@evil.com/owner/repo',
    // Owner and repository.
    'https://github.com/',
    'https://github.com/owner',
    'https://github.com/owner/',
    'https://github.com//repo',
    'https://github.com/owner/.',
    'https://github.com/owner/..',
    'https://github.com/owner/../other',
    'https://github.com/-owner/repo',
    'https://github.com/owner/re%20po',
    'https://github.com/owner/repo//tree',
    'https://github.com/owner/repo//',
    'https://github.com/owner/repo/./x',
    'https://github.com/owner/repo/../x',
    'https://github.com/owner/repo/%2e%2e/x',
    'https://github.com/owner/repo/%2E',
    'https://github.com/owner/%2e%2e',
    // Query, fragment, whitespace and backslash.
    'https://github.com/owner/repo?tab=readme',
    'https://github.com/owner/repo?',
    'https://github.com/owner/repo#readme',
    'https://github.com/owner/repo#',
    'https://github.com/owner/repo ',
    ' https://github.com/owner/repo',
    'https://github.com/owner/re po',
    'https://github.com/owner/repo\n',
    'https://github.com/owner/repo\t/x',
    'https://github.com/owner/repo\u0000',
    'https://github.com\\owner\\repo',
    'https://github.com/owner/repo\\x',
    // Too long.
    `https://github.com/owner/repo/${'a'.repeat(500)}`,
    '',
  ];
  for (const input of rejected) {
    assert.equal(
      githubRepositoryUrlSchema.safeParse(input).success,
      false,
      JSON.stringify(input),
    );
  }
  assert.equal(githubRepositoryUrlSchema.safeParse(42).success, false);
});

test('submission create input is strict', () => {
  const valid = {
    assignmentKey: 'css.assignment-01',
    githubUrl: 'https://github.com/owner/repo/',
  };
  assert.deepEqual(submissionCreateSchema.parse(valid), {
    assignmentKey: 'css.assignment-01',
    githubUrl: 'https://github.com/owner/repo',
  });
  for (const extra of [
    { userId: '6a2f41a3-c54c-4b8e-9b1a-1c1d1e1f2a2b' },
    { status: 'passed' },
    { verificationStatus: 'verified' },
    { evidenceSource: 'github_url' },
  ]) {
    assert.equal(
      submissionCreateSchema.safeParse({ ...valid, ...extra }).success,
      false,
    );
  }
  for (const assignmentKey of ['CSS.assignment-01', '', 'a'.repeat(101)]) {
    assert.equal(
      submissionCreateSchema.safeParse({ ...valid, assignmentKey }).success,
      false,
    );
  }
  assert.equal(
    submissionCreateSchema.safeParse({ assignmentKey: valid.assignmentKey })
      .success,
    false,
  );
  assert.equal(assignmentKeySchema.safeParse('html.lesson-01').success, true);
  assert.equal(submissionIdSchema.safeParse('not-a-uuid').success, false);
});

const submission = {
  id: '6a2f41a3-c54c-4b8e-9b1a-1c1d1e1f2a2b',
  assignmentKey: 'css.assignment-01',
  status: 'submitted',
  evidenceSource: 'github_url',
  verificationStatus: 'unverified',
  githubUrl: 'https://github.com/owner/repo',
  submittedAt: '2026-11-23T10:00:00.000Z',
};

test('a submission is only ever submitted and unverified', () => {
  assert.deepEqual(submissionSchema.parse(submission), submission);
  for (const status of [
    'passed',
    'failed',
    'checking',
    'manual_pending',
    'reviewed',
  ]) {
    assert.equal(
      submissionSchema.safeParse({ ...submission, status }).success,
      false,
      status,
    );
  }
  for (const verificationStatus of ['verified', 'reviewed']) {
    assert.equal(
      submissionSchema.safeParse({ ...submission, verificationStatus }).success,
      false,
    );
  }
  assert.equal(
    submissionSchema.safeParse({ ...submission, evidenceSource: 'self_report' })
      .success,
    false,
  );
  // Only normalized URLs appear in responses.
  assert.equal(
    submissionSchema.safeParse({
      ...submission,
      githubUrl: 'https://github.com/owner/repo/',
    }).success,
    false,
  );
  assert.equal(
    submissionSchema.safeParse({ ...submission, userId: submission.id })
      .success,
    false,
  );
});

test('the assignment response carries no ids and allows a missing group', () => {
  const response = {
    assignment: {
      key: 'css.assignment-01',
      titleAr: null,
      titleEn: 'Assignment 1',
      source: {
        url: 'https://elzero.org/courses/css/assignments/elements-and-naming',
        sourceName: 'Elzero Web School',
        retrievedOn: '2026-11-21',
        attributionNote: null,
      },
    },
    course: { key: 'css', titleAr: null, titleEn: 'CSS' },
    group: {
      key: cssGroup,
      position: 1,
      titleAr: null,
      titleEn: 'Elements And Naming',
      firstLesson: 1,
      lastLesson: 4,
    },
    latestSubmission: submission,
  };
  assert.deepEqual(assignmentResponseSchema.parse(response), response);
  assert.equal(
    assignmentResponseSchema.safeParse({ ...response, group: null }).success,
    true,
  );
  assert.equal(
    assignmentResponseSchema.safeParse({
      ...response,
      assignment: { ...response.assignment, id: submission.id },
    }).success,
    false,
  );
  assert.equal(
    assignmentResponseSchema.safeParse({
      ...response,
      group: { ...response.group, firstLesson: 5 },
    }).success,
    false,
  );
});
