// Test-only: the accept and reject cases for normalizeGithubRepositoryUrl.
// The shared contract tests and the database tests (store and check
// constraint) all run these same lists, so the rule has one set of cases.

// [input, normalized output]
export const acceptedGithubRepositoryUrls: readonly (readonly [
  string,
  string,
])[] = [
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
];

export const rejectedGithubRepositoryUrls: readonly string[] = [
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
