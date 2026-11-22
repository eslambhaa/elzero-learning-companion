import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import {
  compareRecordedStructure,
  type RecordedItem,
  type RecordedStage,
} from './release-comparison.js';

type Projection =
  | { state: 'missing' | 'stale' }
  | {
      state: 'ok';
      prior: unknown;
      current: unknown;
      stages: (RecordedStage & { versionId: string })[];
      items: (RecordedItem & { versionId: string })[];
    };

export function createReleaseHistoryStore(db: Database) {
  return {
    async list(before: string | null): Promise<unknown> {
      const [row] = await db
        .select({ result: sql<unknown>`result` })
        .from(sql`release_history.list_releases(${before}::uuid) as result`);
      return row?.result;
    },
    async compare(prior: string, current: string): Promise<unknown> {
      const [row] = await db
        .select({ result: sql<Projection>`result` })
        .from(
          sql`release_history.compare_releases(${prior}::uuid, ${current}::uuid) as result`,
        );
      const data = row?.result;
      if (!data || data.state !== 'ok') return data;
      const structure = (versionId: string) => ({
        stages: data.stages
          .filter((stage) => stage.versionId === versionId)
          .map(({ key, position, titleAr, titleEn }) => ({
            key,
            position,
            titleAr,
            titleEn,
          })),
        items: data.items
          .filter((item) => item.versionId === versionId)
          .map(({ key, stageKey, position, kind }) => ({
            key,
            stageKey,
            position,
            kind,
          })),
      });
      return {
        state: 'ok',
        prior: data.prior,
        current: data.current,
        ...compareRecordedStructure(
          structure(prior.toLowerCase()),
          structure(current.toLowerCase()),
        ),
      };
    },
  };
}
export type ReleaseHistoryStore = ReturnType<typeof createReleaseHistoryStore>;
