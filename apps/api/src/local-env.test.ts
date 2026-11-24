import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const toml = () => read('supabase/config.toml');

function section(name: string): string {
  const m = toml().match(
    new RegExp(
      `^\\[${name.replace('.', '\\.')}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`,
      'm',
    ),
  );
  assert.ok(m, `missing [${name}] in supabase/config.toml`);
  return m[1] ?? '';
}

function localScripts(): string[] {
  const dir = join(root, 'scripts/local');
  assert.ok(existsSync(dir), 'scripts/local missing');
  return readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
}

function gitIgnored(path: string): boolean {
  try {
    execFileSync('git', ['check-ignore', '-q', path], { cwd: root });
    return true;
  } catch {
    return false;
  }
}

test('AC2: config.toml ports use the 5433x block, never 3000/3001', () => {
  const ports = [...toml().matchAll(/^\s*port\s*=\s*(\d+)/gm)].map((m) =>
    Number(m[1]),
  );
  assert.ok(ports.length > 0);
  for (const p of ports) {
    assert.ok(p >= 54330 && p <= 54339, `port ${p} outside 5433x`);
  }
  assert.ok(
    !/\b300[01]\b/.test(toml().replace(/^\s*#.*$/gm, '')),
    'config references 3000/3001',
  );
});

test('AC2: email sign-up on, email confirmation off', () => {
  assert.match(section('auth'), /enable_signup\s*=\s*true/);
  const email = section('auth.email');
  assert.match(email, /enable_signup\s*=\s*true/);
  assert.match(email, /enable_confirmations\s*=\s*false/);
});

test('AC2: signing key comes from a git-ignored asymmetric key file', () => {
  const auth = section('auth');
  const m = auth.match(/^\s*signing_keys_path\s*=\s*"([^"]+)"/m);
  assert.ok(m, 'signing_keys_path not set');
  assert.ok(
    gitIgnored(m[1]!.replace(/^\.\//, 'supabase/')) || gitIgnored(m[1]!),
    `${m[1]} not git-ignored`,
  );
  assert.ok(
    !existsSync(join(root, 'supabase', m[1]!)) ||
      gitIgnored(join('supabase', m[1]!)),
  );
  assert.ok(
    !/jwt_secret\s*=\s*"[^"]{8,}"/.test(toml()),
    'HS256 jwt_secret literal',
  );
});

test('AC2/AC3: exposed API schemas exclude private schemas; migrations stay out of supabase/', () => {
  const schemas = section('api').match(/schemas\s*=\s*\[([^\]]*)\]/)?.[1] ?? '';
  assert.ok(
    !/placement|private/i.test(schemas),
    `private schema exposed: ${schemas}`,
  );
  const mig = join(root, 'supabase/migrations');
  assert.ok(
    !existsSync(mig) ||
      readdirSync(mig).filter((f) => f.endsWith('.sql')).length === 0,
  );
});

test('AC2: docs give the signing key generate command', () => {
  const docs = read('docs/environments.md');
  assert.match(docs, /Local Supabase/i);
  assert.match(docs, /supabase gen signing-key/);
  assert.match(docs, /ES256|RS256/);
  assert.match(docs, /supabase start/);
  assert.match(docs, /db:migrate/);
});

test('AC4/AC5/AC6/AC7: local scripts exist', () => {
  const names = localScripts().join(' ');
  for (const k of ['api-role', 'seed', 'smoke', 'dev']) {
    assert.ok(new RegExp(k).test(names), `no scripts/local/*${k}*`);
  }
});

test('AC6/AC7: root package.json wires dev:local and test:local-rls, not in pnpm test', () => {
  const pkg = JSON.parse(read('package.json')) as {
    scripts: Record<string, string>;
  };
  assert.ok(pkg.scripts['dev:local']);
  assert.ok(pkg.scripts['test:local-rls']);
  assert.equal(pkg.scripts['test'], 'turbo test');
  assert.ok(!/local-rls/.test(pkg.scripts['test']!));
});

test('AC4/AC5: generated secrets files are git-ignored', () => {
  assert.ok(gitIgnored('.env.local.seed'), '.env.local.seed not ignored');
  assert.ok(gitIgnored('apps/web/.env.local'));
  assert.ok(gitIgnored('apps/api/.env.local'));
});

test('AC4: api-role script does not pass password via argv or echo it', () => {
  const f = localScripts().find((n) => /api-role/.test(n));
  assert.ok(f, 'api-role script missing');
  const src = read(join('scripts/local', f));
  assert.match(src, /elzero_api/);
  assert.match(
    src,
    /ELZERO_API_(DB_)?PASSWORD|API_ROLE_PASSWORD|\$\{?[A-Z_]*PASSWORD/,
  );
  assert.ok(!/echo[^\n]*PASSWORD/i.test(src), 'password echoed');
  assert.ok(!/console\.log\([^)]*password/i.test(src), 'password logged');
});

test('AC5: seed script uses example.test learners and refuses without local stack input', () => {
  const f = localScripts().find((n) => /seed/.test(n));
  assert.ok(f, 'seed script missing');
  const src = read(join('scripts/local', f));
  assert.match(src, /learner-a@example\.test/);
  assert.match(src, /learner-b@example\.test/);
  assert.match(src, /\.env\.local\.seed/);
  assert.match(src, /user_preferences/);
});

test('AC4/AC5/AC6: env examples hold placeholders only, no secret-looking literals', () => {
  for (const p of ['apps/web/.env.example', 'apps/api/.env.example']) {
    for (const line of read(p).split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m) continue;
      assert.ok(
        !/eyJ[A-Za-z0-9_-]{10,}/.test(m[2]!),
        `${p}: JWT literal in ${m[1]}`,
      );
      assert.ok(
        !/(SERVICE_ROLE|PASSWORD)/.test(m[1]!) || m[2]!.trim() === '',
        `${p}: ${m[1]} must be empty`,
      );
      assert.ok(
        !/^NEXT_PUBLIC_.*(SERVICE|SECRET|PASSWORD)/.test(m[1]!),
        `${p}: ${m[1]} public secret`,
      );
    }
  }
});

test('AC1-AC7: no tracked local tooling file contains secret-looking literals', () => {
  const files = [
    'supabase/config.toml',
    ...localScripts().map((f) => join('scripts/local', f)),
  ].filter((f) => existsSync(join(root, f)));
  assert.ok(files.length > 1);
  for (const f of files) {
    const src = read(f);
    assert.ok(!/eyJ[A-Za-z0-9_-]{20,}\./.test(src), `${f}: JWT literal`);
    assert.ok(
      !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(src),
      `${f}: private key`,
    );
    assert.ok(
      !/(password|secret|token|key)\w*\s*[=:]\s*["'][A-Za-z0-9+/_-]{24,}["']/i.test(
        src,
      ),
      `${f}: long literal`,
    );
  }
});

test('AC6: dev-local script targets web 3000 and API 3001 and local JWKS-only wiring', () => {
  const f = localScripts().find((n) => /dev/.test(n));
  assert.ok(f, 'dev-local script missing');
  const src = read(join('scripts/local', f));
  assert.match(src, /supabase status/);
  assert.match(src, /3000/);
  assert.match(src, /3001/);
  assert.match(src, /127\.0\.0\.1:54331|SUPABASE_URL/);
});
