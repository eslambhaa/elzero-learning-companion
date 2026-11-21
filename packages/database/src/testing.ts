import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder } from './migrations.js';

// Supabase Auth roles and the automatic service-role grants on public tables.
const supabaseStandIn = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin noinherit bypassrls;
  alter default privileges in schema public grant all on tables to service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
`;

// Test-only: an in-memory database with the real migrations and two users.
export async function createTestDatabase(folder = migrationsFolder) {
  const client = new PGlite();
  await client.exec(supabaseStandIn);
  const db = drizzle(client);
  try {
    await migrate(db, { migrationsFolder: folder });
  } catch (error) {
    await client.close();
    throw error;
  }
  const userA = randomUUID();
  const userB = randomUUID();
  await client.query('insert into auth.users (id) values ($1), ($2)', [
    userA,
    userB,
  ]);
  return { db, client, userA, userB, close: () => client.close() };
}
