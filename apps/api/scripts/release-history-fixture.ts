// Disposable loopback-only fixture: all identities and signing keys are synthetic.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createTestDatabase } from '@elzero/database/testing';
import { createReleaseHistoryStore } from '@elzero/database';
import { createApp } from '../src/app.js';

const scenario = process.env.RELEASE_FIXTURE_SCENARIO ?? 'changes';
const authPort = Number(process.env.RELEASE_FIXTURE_AUTH_PORT ?? 5331);
const apiPort = Number(process.env.RELEASE_FIXTURE_API_PORT ?? 5332);
if (
  ![authPort, apiPort].every(
    (port) => Number.isInteger(port) && port > 0 && port <= 65535,
  ) ||
  authPort === apiPort
)
  throw new Error('Invalid fixture ports');
const db = await createTestDatabase();
const track = randomUUID(),
  prior = randomUUID(),
  current = randomUUID();
await db.client.query(
  "insert into public.tracks (id,key) values ($1,'front-end')",
  [track],
);
await db.client.query(
  'insert into public.content_versions (id,track_id,label) values ($1,$3,$4),($2,$3,$5)',
  [
    prior,
    current,
    track,
    scenario === 'mixed' ? 'الإصدار First' : 'First',
    scenario === 'mixed' ? 'الإصدار Second' : 'Second',
  ],
);
await db.client.query(
  "insert into public.stage_versions (content_version_id,stage_key,position,title_en,title_ar) values ($1,'html',1,'HTML','إتش تي إم إل'),($2,'html',1,'HTML basics','أساسيات إتش تي إم إل'),($2,'css',2,'CSS','سي إس إس')",
  [prior, current],
);
if (scenario === 'identical') {
  await db.client.query(
    "update public.stage_versions set title_en='HTML',title_ar='إتش تي إم إل' where content_version_id=$1 and stage_key='html'",
    [current],
  );
  await db.client.query(
    "delete from public.stage_versions where content_version_id=$1 and stage_key='css'",
    [current],
  );
}
if (scenario !== 'no-prior') {
  await db.client.query(
    "update public.content_versions set status='published' where id=$1",
    [prior],
  );
  await db.client.query(
    "update public.content_versions set status='archived' where id=$1",
    [prior],
  );
}
await db.client.query(
  "update public.content_versions set status='published' where id=$1",
  [current],
);
if (scenario === 'many') {
  for (let index = 0; index < 11; index++) {
    await db.client.query(
      "insert into public.content_versions (track_id,label,status,published_at,archived_at) values ($1,$2,'archived',now(),now())",
      [track, `Earlier ${index}`],
    );
  }
}
if (scenario === 'no-current') {
  await db.client.query(
    "update public.content_versions set status='archived' where id=$1",
    [current],
  );
}
await db.client.exec('set role elzero_api');
const { privateKey, publicKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
const issuer = `http://127.0.0.1:${authPort}/auth/v1`;
const token = await new SignJWT({ role: 'authenticated' })
  .setProtectedHeader({ alg: 'ES256', kid: 'test' })
  .setIssuer(issuer)
  .setAudience('authenticated')
  .setSubject(db.userA)
  .setExpirationTime('1h')
  .sign(privateKey);
const user = {
  id: db.userA,
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2024-01-01T00:00:00Z',
};
const session = {
  access_token: token,
  refresh_token: 'synthetic',
  token_type: 'bearer',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  expires_in: 3600,
  user,
};
const fixtureDir = mkdtempSync(join(tmpdir(), 'elzero-release-fixture-'));
const cookiePath = join(fixtureDir, 'cookie');
writeFileSync(
  cookiePath,
  'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
  { flag: 'wx', mode: 0o600 },
);
const auth = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(req.url?.includes('jwks') ? { keys: [jwk] } : user));
});
auth.listen(authPort, '127.0.0.1');
const store = createReleaseHistoryStore(db.db);
const app = createApp({
  auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
  releaseHistory: {
    list:
      scenario === 'unavailable'
        ? async () => {
            throw new Error('synthetic failure');
          }
        : store.list,
    compare:
      scenario === 'stale' ? async () => ({ state: 'stale' }) : store.compare,
  },
});
await app.listen({ port: apiPort, host: '127.0.0.1' });
console.log(`Fixture ready. Cookie file: ${cookiePath}`);
process.on('SIGTERM', async () => {
  await app.close();
  auth.close();
  await db.close();
  process.exit(0);
});
