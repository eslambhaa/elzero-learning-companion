import { eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { profiles, userPreferences } from './schema.js';

export {
  contentItems,
  contentVersions,
  profiles,
  sourceLinks,
  stageVersions,
  tracks,
  userPreferences,
} from './schema.js';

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

export type Preferences = typeof userPreferences.$inferSelect;
export type PreferenceChanges = Partial<
  Pick<
    Preferences,
    'locale' | 'theme' | 'timeZone' | 'dailyMinutesGoal' | 'dailyTasksGoal'
  >
> & { completeOnboarding?: boolean };
export type PreferenceStore = {
  get(userId: string): Promise<Preferences | null>;
  update(userId: string, changes: PreferenceChanges): Promise<Preferences>;
};

export function createPreferenceStore(db: Database): PreferenceStore {
  return {
    get: (userId) =>
      withUserContext(db, userId, async (tx) => {
        const [row] = await tx
          .select()
          .from(userPreferences)
          .where(eq(userPreferences.userId, userId));
        return row ?? null;
      }),
    // Upserts so concurrent first updates leave one row. Only the given
    // columns change, and the first completion time is kept.
    update: (userId, { completeOnboarding, ...fields }) =>
      withUserContext(db, userId, async (tx) => {
        const [row] = await tx
          .insert(userPreferences)
          .values({
            userId,
            ...fields,
            ...(completeOnboarding && { onboardingCompletedAt: sql`now()` }),
          })
          .onConflictDoUpdate({
            target: userPreferences.userId,
            set: {
              ...fields,
              updatedAt: sql`now()`,
              ...(completeOnboarding && {
                onboardingCompletedAt: sql`coalesce(${userPreferences.onboardingCompletedAt}, now())`,
              }),
            },
          })
          .returning();
        if (!row) throw new Error('Preferences are not visible to their user.');
        return row;
      }),
  };
}
