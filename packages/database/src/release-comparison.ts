export type RecordedStage = {
  key: string;
  position: number;
  titleAr: string | null;
  titleEn: string | null;
};

export type RecordedItem = {
  key: string;
  stageKey: string;
  position: number;
  kind: string;
};

type Structure = { stages: RecordedStage[]; items: RecordedItem[] };

// A stage or item is matched by its stable registry key, not its row UUID.
export function compareRecordedStructure(prior: Structure, current: Structure) {
  const oldStages = new Map(prior.stages.map((stage) => [stage.key, stage]));
  const newStages = new Map(current.stages.map((stage) => [stage.key, stage]));
  const oldItems = new Map(prior.items.map((item) => [item.key, item]));
  const newItems = new Map(current.items.map((item) => [item.key, item]));
  const added = current.stages.filter((stage) => !oldStages.has(stage.key));
  const removed = prior.stages.filter((stage) => !newStages.has(stage.key));
  const changed = current.stages.flatMap((stage) => {
    const before = oldStages.get(stage.key);
    if (
      !before ||
      (before.position === stage.position &&
        before.titleAr === stage.titleAr &&
        before.titleEn === stage.titleEn)
    )
      return [];
    return [{ before, after: stage }];
  });
  const items = {
    added: 0,
    removed: 0,
    moved: 0,
    reordered: 0,
    kindChanged: 0,
  };
  for (const item of current.items) {
    const before = oldItems.get(item.key);
    if (!before) {
      items.added++;
      continue;
    }
    if (before.stageKey !== item.stageKey) items.moved++;
    if (before.position !== item.position) items.reordered++;
    if (before.kind !== item.kind) items.kindChanged++;
  }
  for (const item of prior.items) {
    if (!newItems.has(item.key)) items.removed++;
  }
  return { stages: { added, removed, changed }, items };
}
