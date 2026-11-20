import { eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { profiles } from './schema.js';

export { profiles } from './schema.js';

// The caller owns the connection and must close it during shutdown.
export function createDatabase(connectionString: string) {
  const client = postgres(connectionString);
  return { db: drizzle(client), close: () => client.end() };
}

// Any Drizzle Postgres database: postgres-js in the API, PGlite in tests.
export type Database = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
export type UserTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

// Runs fn in a transaction as the authenticated role with the user's claims,
// so row level security scopes every query to that user.
export function withUserContext<T>(
  db: Database,
  userId: string,
  fn: (tx: UserTransaction) => Promise<T>,
): Promise<T> {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role authenticated`);
    await tx.execute(
      sql`select set_config('request.jwt.claims', ${claims}, true)`,
    );
    return fn(tx);
  });
}

export type Profile = { userId: string; createdAt: Date; updatedAt: Date };
export type ProfileStore = { getOrCreate(userId: string): Promise<Profile> };

export function createProfileStore(db: Database): ProfileStore {
  return {
    getOrCreate: (userId) =>
      withUserContext(db, userId, async (tx) => {
        await tx
          .insert(profiles)
          .values({ userId })
          .onConflictDoNothing({ target: profiles.userId });
        const [profile] = await tx
          .select()
          .from(profiles)
          .where(eq(profiles.userId, userId));
        if (!profile) throw new Error('Profile is not visible to its user.');
        return profile;
      }),
  };
}
