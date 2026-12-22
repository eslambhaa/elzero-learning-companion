import { sql, type SQL } from 'drizzle-orm';
import type { Database } from './index.js';

export function createContentAdminStore(db: Database) {
  const call = async (operation: SQL): Promise<unknown> => {
    const [row] = await db
      .select({ result: sql<unknown>`result` })
      .from(sql`${operation} as result`);
    return row?.result;
  };
  return {
    canImport: (actor: string) =>
      call(sql`content_admin.can_import(${actor}::uuid)`),
    catalog: (actor: string) =>
      call(sql`content_admin.catalog(${actor}::uuid)`),
    detail: (actor: string, target: string) =>
      call(sql`content_admin.detail(${actor}::uuid, ${target}::uuid)`),
    importSnapshot: (actor: string, payload: object) =>
      call(
        sql`content_admin.import_snapshot(${actor}::uuid, ${JSON.stringify(payload)}::jsonb)`,
      ),
    transition: (
      actor: string,
      target: string,
      baseline: string | null,
      revision: string | null,
      action: 'review' | 'publish',
    ) =>
      call(
        sql`content_admin.transition(${actor}::uuid, ${target}::uuid, ${baseline}::uuid, ${revision}::uuid, ${action})`,
      ),
    withdraw: (actor: string, target: string) =>
      call(sql`content_admin.withdraw(${actor}::uuid, ${target}::uuid)`),
    discard: (actor: string, target: string) =>
      call(sql`content_admin.discard(${actor}::uuid, ${target}::uuid)`),
  };
}

export type ContentAdminStore = ReturnType<typeof createContentAdminStore>;
