import { and, eq, inArray, sql } from 'drizzle-orm';
import type { UserTransaction } from './index.js';
import {
  stagePrerequisiteRules,
  stagePrerequisites,
  stageProgress,
  stageVersions,
} from './schema.js';

export type StageAccess = 'unknown' | 'locked' | 'available';

function isValidGraph(graph: Map<string, Set<string>>) {
  const incoming = new Map([...graph.keys()].map((id) => [id, 0]));
  for (const prerequisites of graph.values()) {
    for (const id of prerequisites) {
      const count = incoming.get(id);
      if (count === undefined) return false;
      incoming.set(id, count + 1);
    }
  }

  const ready = [...incoming.keys()].filter((id) => incoming.get(id) === 0);
  // Remove each visited stage's outgoing edges and queue stages with none incoming.
  for (const stage of ready) {
    for (const id of graph.get(stage)!) {
      const count = incoming.get(id)! - 1;
      incoming.set(id, count);
      if (count === 0) ready.push(id);
    }
  }
  return ready.length === graph.size;
}

export async function evaluateStageAccess(
  tx: UserTransaction,
  userId: string,
  contentVersionId: string,
  stageVersionId: string,
): Promise<StageAccess> {
  // UNION visits each reachable ID once, including when a cycle is present.
  const reachable = sql`
    with recursive reachable(stage_id) as (
      select ${stageVersionId}::uuid
      union
      select ${stagePrerequisites.prerequisiteStageVersionId}
      from ${stagePrerequisites}
      join reachable on reachable.stage_id = ${stagePrerequisites.stageVersionId}
      where ${stagePrerequisites.contentVersionId} = ${contentVersionId}
    )
    select stage_id from reachable
  `;
  const rows = await tx
    .select({
      stageId: stageVersions.id,
      stageKey: stageVersions.stageKey,
      reviewedStageId: stagePrerequisiteRules.stageVersionId,
      prerequisiteId: stagePrerequisites.prerequisiteStageVersionId,
    })
    .from(stageVersions)
    .leftJoin(
      stagePrerequisiteRules,
      and(
        eq(stagePrerequisiteRules.contentVersionId, contentVersionId),
        eq(stagePrerequisiteRules.stageVersionId, stageVersions.id),
      ),
    )
    .leftJoin(
      stagePrerequisites,
      and(
        eq(stagePrerequisites.contentVersionId, contentVersionId),
        eq(stagePrerequisites.stageVersionId, stageVersions.id),
      ),
    )
    .where(
      and(
        eq(stageVersions.contentVersionId, contentVersionId),
        sql`${stageVersions.id} in (${reachable})`,
      ),
    );

  const graph = new Map<string, Set<string>>();
  const keys = new Map<string, string>();
  for (const { stageId, stageKey, reviewedStageId, prerequisiteId } of rows) {
    if (reviewedStageId === null) return 'unknown';
    keys.set(stageId, stageKey);
    const prerequisites = graph.get(stageId) ?? new Set<string>();
    if (prerequisiteId !== null) {
      if (prerequisites.has(prerequisiteId)) return 'unknown';
      prerequisites.add(prerequisiteId);
    }
    graph.set(stageId, prerequisites);
  }
  const required = graph.get(stageVersionId);
  if (!required || !isValidGraph(graph)) return 'unknown';
  if (required.size === 0) return 'available';

  const evidence = await tx
    .select({ stageId: stageProgress.stageVersionId })
    .from(stageProgress)
    .where(
      and(
        eq(stageProgress.userId, userId),
        eq(stageProgress.contentVersionId, contentVersionId),
        inArray(stageProgress.stageVersionId, [...required]),
        eq(stageProgress.source, 'server'),
        inArray(stageProgress.outcome, [
          'completed_learning',
          'completed_alternative',
        ]),
      ),
    );
  const satisfied = new Set(evidence.map((row) => row.stageId));
  if ([...required].every((id) => satisfied.has(id))) return 'available';

  // A verified placement pass (0019) meets the requirement of the stage it
  // tested, and opens that stage (PRD AC-09, F12). It is not completion:
  // stage_progress stays untouched. Read as the learner, so row level
  // security limits it to their own unlocks.
  const unlocks = await tx
    .select({ stageKey: sql<string>`stage_key` })
    .from(sql`public.placement_unlocks`)
    .where(sql`user_id = ${userId}::uuid`);
  const passed = new Set(unlocks.map((row) => row.stageKey));
  if (passed.size === 0) return 'locked';
  const met = (id: string) => passed.has(keys.get(id)!);
  return met(stageVersionId) ||
    [...required].every((id) => satisfied.has(id) || met(id))
    ? 'available'
    : 'locked';
}
