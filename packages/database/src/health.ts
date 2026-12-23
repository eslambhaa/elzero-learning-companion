import { sql } from 'drizzle-orm';
import type { Database } from './index.js';

// GET /health/db (#42 42c): one `select 1` on the API's own connection
// (elzero_api). It reads no table and returns nothing, so the route can say
// only whether the database answered.
export type HealthStore = { ping(): Promise<void> };

export function createHealthStore(db: Database): HealthStore {
  return {
    async ping() {
      await db.execute(sql`select 1`);
    },
  };
}
