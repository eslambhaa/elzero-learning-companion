import { api, token } from '../support/api';
import { expect, signedInAs, test } from '../support/test';

signedInAs('LEARNER_A');

// AC-15: an account asks for another account's data or the admin pages: the
// server refuses (API checks and RLS), even when the id is changed by hand.
test("AC-15 another learner's ids are refused, and so is the admin area", async ({
  page,
}) => {
  const a = await token('LEARNER_A');
  const b = await token('LEARNER_B');

  // Learner B's own submission, made through the API.
  const created = await api('/v1/submissions', b, {
    method: 'POST',
    body: {
      assignmentKey: 'html.assignment-02',
      githubUrl: 'https://github.com/example-learner/e2e-ac15',
    },
  });
  expect(created.status).toBe(201);
  const id: string = created.body.submission.id;
  expect((await api(`/v1/submissions/${id}`, b)).status).toBe(200);
  // Learner A sends B's id by hand: not found, nothing about B is returned.
  const other = await api(`/v1/submissions/${id}`, a);
  expect(other.status).toBe(404);
  expect(JSON.stringify(other.body)).not.toContain('e2e-ac15');
  // No token at all.
  expect((await api(`/v1/submissions/${id}`, null)).status).toBe(401);

  // B's note on a lesson stays B's: A reads only A's own (empty) note.
  const note = await api('/v1/lessons/html.lesson-04/notes', b, {
    method: 'PUT',
    body: { text: 'B private note', reviewLater: false, baseVersion: 0 },
  });
  expect(note.status).toBe(200);
  const mine = await api('/v1/lessons/html.lesson-04/notes', a);
  expect(mine.status).toBe(200);
  expect(mine.body.note.text).not.toContain('B private note');

  // The admin API and pages refuse a learner without a grant.
  expect((await api('/v1/admin/content-versions', a)).status).toBe(403);
  await page.goto('/admin');
  await expect(
    page.getByText(
      'Your account lacks the content grant required for this action.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create draft' })).toHaveCount(
    0,
  );
});
