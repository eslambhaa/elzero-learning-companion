import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { createHealthStore } from './index.js';
import { createTestDatabase } from './testing.js';

// #42 42c: GET /health/db asks the database one `select 1` through the
// API's own connection (elzero_api). The store reads no table and returns
// nothing, so the route can only say whether the database answered.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
let database: Fixture;

before(async () => {
  database = await createTestDatabase();
});
after(async () => {
  await database.close();
});

test('42c: ping resolves with nothing when the database answers', async () => {
  const store = createHealthStore(database.db);
  assert.equal(await store.ping(), undefined);
});

test('42c: ping works as elzero_api, which may read no table', async () => {
  await database.client.exec('set role elzero_api');
  try {
    const store = createHealthStore(database.db);
    assert.equal(await store.ping(), undefined);
    await assert.rejects(
      database.db.execute(sql`select count(*) from public.profiles`),
    );
  } finally {
    await database.client.exec('reset role');
  }
});

test('42c: ping rejects when the database is gone', async () => {
  const other = await createTestDatabase();
  const store = createHealthStore(other.db);
  await other.close();
  await assert.rejects(store.ping());
});
