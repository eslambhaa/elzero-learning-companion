import { and, eq, sql } from 'drizzle-orm';
import { withUserContext, type Database } from './index.js';
import { stageVersions } from './schema.js';

// Required assignment item_keys per stage_key (tasks-only alternative, B023).
export type StageAlternativeConfig = Readonly<
  Record<string, readonly string[]>
>;
export type StageAlternativeResult =
  'completed_alternative' | 'already_completed' | 'not_completed';
export type StageAlternativeStore = {
  evaluate(
    userId: string,
    contentVersionId: string,
    stageVersionId: string,
  ): Promise<StageAlternativeResult>;
};

// Versioned with the content. Empty until required tasks are reviewed per
// stage, so no stage completes via the alternative by default.
export const stageAlternativeConfigVersion = 1;
export const stageAlternativeConfig: StageAlternativeConfig = {};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Server-side only: the caller supplies the verified learner identity. The
// write and every pass check happen in stage_alternative_private.complete
// (migration 0018). The row is never a verified quiz claim.
export function createStageAlternativeStore(
  db: Database,
  config: StageAlternativeConfig = stageAlternativeConfig,
): StageAlternativeStore {
  return {
    async evaluate(userId, contentVersionId, stageVersionId) {
      if (
        ![userId, contentVersionId, stageVersionId].every(
          (id) => typeof id === 'string' && uuid.test(id),
        )
      )
        return 'not_completed';
      const [stage] = await withUserContext(db, userId, (tx) =>
        tx
          .select({ key: stageVersions.stageKey })
          .from(stageVersions)
          .where(
            and(
              eq(stageVersions.id, stageVersionId),
              eq(stageVersions.contentVersionId, contentVersionId),
            ),
          ),
      );
      if (!stage) return 'not_completed';
      const keys = Object.hasOwn(config, stage.key) ? config[stage.key] : [];
      const [row] = await db
        .select({ result: sql<StageAlternativeResult>`result` })
        .from(
          sql`stage_alternative_private.complete(${userId}::uuid, ${contentVersionId}::uuid, ${stageVersionId}::uuid, array(select jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb))) as result`,
        );
      return row?.result ?? 'not_completed';
    },
  };
}
