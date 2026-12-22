import { z } from 'zod';
import {
  contentInventorySchema,
  validateContentInventory,
} from './content-inventory.js';
import { contentKeySchema } from './content-registry.js';
import {
  prerequisiteGraphSchema,
  validatePrerequisiteGraph,
} from './prerequisite-graph.js';

export const contentImportMaxBytes = 768 * 1024;
const uuid = z.string().uuid();
const label = z.string().trim().min(1).max(100);
const rightsSchema = z
  .object({
    status: z.enum(['unknown', 'documented']),
    attribution: z.string().trim().min(1).max(2000).nullable(),
    note: z.string().trim().min(1).max(2000).nullable(),
  })
  .strict()
  .refine((rights) => rights.status === 'unknown' || rights.note !== null, {
    path: ['note'],
    params: { reason: 'missing_evidence' },
  });

function hasValidDatabaseText(value: unknown): boolean {
  if (typeof value === 'string') {
    // PostgreSQL JSONB rejects NUL and unpaired Unicode surrogates.
    return (
      !value.includes('\0') &&
      !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
        value,
      )
    );
  }
  if (value && typeof value === 'object')
    return Object.values(value).every(hasValidDatabaseText);
  return true;
}

export const contentImportSchema = z
  .object({
    label,
    inventory: contentInventorySchema,
    prerequisites: prerequisiteGraphSchema,
    rights: rightsSchema,
  })
  .strict()
  .superRefine(({ label, inventory, prerequisites, rights }, ctx) => {
    const issue = (path: (string | number)[]) =>
      ctx.addIssue({ code: 'custom', path });
    const checks = validateContentInventory(inventory);
    if (
      inventory.courses.length === 0 ||
      inventory.courses.length > 100 ||
      checks.errors.length > 0
    ) {
      issue(['inventory']);
    }
    if (validatePrerequisiteGraph(prerequisites, inventory).length > 0) {
      issue(['prerequisites']);
    }
    if (!hasValidDatabaseText(label)) issue(['label']);
    if (!hasValidDatabaseText(inventory)) issue(['inventory']);
    if (!hasValidDatabaseText(prerequisites)) issue(['prerequisites']);
    if (!hasValidDatabaseText(rights.attribution))
      issue(['rights', 'attribution']);
    if (!hasValidDatabaseText(rights.note)) issue(['rights', 'note']);
    if (checks.gaps.some((gap) => gap.found > gap.expected)) {
      issue(['inventory', 'courses']);
    }
    const maxInteger = 2_147_483_647;
    Object.values(inventory.snapshot).forEach((value) => {
      if (typeof value === 'number' && value > maxInteger) {
        issue(['inventory', 'snapshot']);
      }
    });
    for (const [index, course] of inventory.courses.entries()) {
      const items = course.items ?? [];
      const groups = course.assignmentGroups ?? [];
      if (
        [course.position, course.lessonCount, course.assignmentCount].some(
          (value) => value > maxInteger,
        ) ||
        groups.some(
          (group) => Math.max(group.position, group.lastLesson) > maxInteger,
        ) ||
        items.some(
          (item) =>
            item.position > maxInteger ||
            new Set(item.sources.map((source) => source.url)).size !==
              item.sources.length,
        )
      ) {
        issue(['inventory', 'courses', index]);
      }
    }
  });
export type ContentImport = z.infer<typeof contentImportSchema>;

const uploadErrors = ['fileMissing', 'invalidJson'] as const;
export const contentImportErrorDetailsSchema = z
  .object({
    fields: z
      .object({
        label: z.literal('invalidLabel').optional(),
        inventory: z.enum([...uploadErrors, 'invalidInventory']).optional(),
        prerequisites: z
          .enum([...uploadErrors, 'invalidPrerequisites'])
          .optional(),
        rights: z.literal('invalidRights').optional(),
        attribution: z.literal('invalidAttribution').optional(),
        note: z.enum(['evidenceRequired', 'invalidEvidence']).optional(),
      })
      .strict(),
  })
  .strict();

export type ContentImportFieldErrors = z.infer<
  typeof contentImportErrorDetailsSchema
>['fields'];

export function contentImportErrorDetails(error: z.ZodError) {
  const fields: ContentImportFieldErrors = {};
  for (const issue of error.issues) {
    const [field, subfield] = issue.path;
    switch (field) {
      case 'label':
        fields.label = 'invalidLabel';
        break;
      case 'inventory':
        fields.inventory = 'invalidInventory';
        break;
      case 'prerequisites':
        fields.prerequisites = 'invalidPrerequisites';
        break;
      case 'rights':
        if (subfield === 'attribution')
          fields.attribution = 'invalidAttribution';
        else if (subfield === 'note') {
          fields.note =
            issue.code === 'custom' &&
            issue.params?.reason === 'missing_evidence'
              ? 'evidenceRequired'
              : 'invalidEvidence';
        } else fields.rights = 'invalidRights';
        break;
    }
  }
  return Object.keys(fields).length ? { fields } : undefined;
}

export const contentAdminRolesSchema = z
  .object({ editor: z.boolean(), publisher: z.boolean() })
  .strict();
const version = z
  .object({
    id: uuid,
    label,
  })
  .strict();
const draft = version
  .extend({
    trackKey: contentKeySchema,
    status: z.enum(['draft', 'published', 'archived']),
  })
  .strict();
export const contentAdminCatalogSchema = z
  .object({
    roles: contentAdminRolesSchema,
    versions: z.array(draft),
  })
  .strict();
export const contentAdminTargetSchema = z.object({ id: uuid }).strict();
// Snapshot content is immutable. The draft ID and baseline ID pin the inputs.
export const contentAdminActionSchema = z
  .object({ baselineId: uuid.nullable(), baselineRevision: uuid.nullable() })
  .strict();
// Withdraw and discard take no input: the target ID and its state under the
// database lock pin them.
export const contentAdminRemovalSchema = z.object({}).strict();
export const contentAdminEventSchema = z
  .object({
    action: z.enum(['import', 'review', 'publish', 'withdraw', 'discard']),
    actor: uuid,
    at: z.string().datetime({ offset: true }),
    baselineId: uuid.nullable(),
    baselineRevision: uuid.nullable(),
  })
  .strict();
const facts = z.record(z.unknown());
const entity = z.enum([
  'roadmap',
  'snapshot',
  'rights',
  'course',
  'group',
  'item',
  'prerequisite',
]);
export const contentAdminChangeSchema = z
  .object({
    entity,
    key: z.string(),
    change: z.enum(['added', 'removed', 'moved', 'changed', 'unknown']),
    before: facts.nullable(),
    after: facts.nullable(),
  })
  .strict();
export const contentAdminLegacyEntitiesSchema = z.array(
  z
    .object({
      entity,
      key: z.string(),
      facts,
    })
    .strict(),
);
export const contentAdminDetailSchema = z
  .object({
    roles: contentAdminRolesSchema,
    draft,
    baseline: version.extend({ legacy: z.boolean() }).strict().nullable(),
    baselineRevision: uuid.nullable(),
    source: z
      .object({
        roadmap: contentInventorySchema.shape.roadmap,
        snapshot: contentInventorySchema.shape.snapshot,
        rights: rightsSchema,
      })
      .strict(),
    reviewed: z.boolean(),
    incompleteCourses: z.array(contentKeySchema),
    baselineIncompleteCourses: z.array(contentKeySchema),
    changes: z.array(contentAdminChangeSchema),
    events: z.array(contentAdminEventSchema),
  })
  .strict();

export type ContentAdminCatalog = z.infer<typeof contentAdminCatalogSchema>;
export type ContentAdminDetail = z.infer<typeof contentAdminDetailSchema>;
export type ContentAdminChange = z.infer<typeof contentAdminChangeSchema>;
export type ContentAdminLegacyEntities = z.infer<
  typeof contentAdminLegacyEntitiesSchema
>;

function snapshotEntities(data: ContentImport): ContentAdminLegacyEntities {
  const { inventory, rights, prerequisites } = data;
  const rows: ContentAdminLegacyEntities = [
    { entity: 'roadmap', key: inventory.trackKey, facts: inventory.roadmap },
    { entity: 'snapshot', key: inventory.trackKey, facts: inventory.snapshot },
    { entity: 'rights', key: inventory.trackKey, facts: rights },
  ];
  for (const { assignmentGroups, items, ...course } of inventory.courses) {
    rows.push({
      entity: 'course',
      key: course.courseKey,
      facts: { ...course, itemDetails: items === null ? null : 'listed' },
    });
    for (const { groupKey, ...group } of assignmentGroups ?? []) {
      rows.push({
        entity: 'group',
        key: groupKey,
        facts: { courseKey: course.courseKey, ...group },
      });
    }
    for (const { itemKey, ...item } of items ?? []) {
      rows.push({
        entity: 'item',
        key: itemKey,
        facts: { courseKey: course.courseKey, ...item },
      });
    }
  }
  for (const edge of prerequisites.edges) {
    rows.push({
      entity: 'prerequisite',
      key: `${edge.courseKey} → ${edge.requiresCourseKey}`,
      facts: edge,
    });
  }
  return rows;
}

function inventoryCoverage({ inventory }: ContentImport) {
  const { gaps } = validateContentInventory(inventory);
  return {
    unlisted: new Set(
      inventory.courses
        .filter((course) => course.items === null)
        .map((course) => course.courseKey),
    ),
    gaps: new Set(gaps.map((gap) => `${gap.courseKey}/${gap.kind}`)),
    courses: new Set([
      ...inventory.courses
        .filter((course) => course.items === null)
        .map((course) => course.courseKey),
      ...gaps.map((gap) => gap.courseKey),
    ]),
  };
}

export function incompleteContentCourses(data: ContentImport) {
  return [...inventoryCoverage(data).courses].sort();
}

function equal(before: unknown, after: unknown) {
  const canonicalize = (_key: string, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : value;
  return (
    JSON.stringify(before, canonicalize) === JSON.stringify(after, canonicalize)
  );
}

export function compareContentSnapshots(
  draft: ContentImport,
  baseline: ContentImport | ContentAdminLegacyEntities | null,
): ContentAdminChange[] {
  const before = Array.isArray(baseline)
    ? baseline
    : baseline === null
      ? []
      : snapshotEntities(baseline);
  const after = snapshotEntities(draft);
  const currentCoverage = inventoryCoverage(draft);
  const previousCoverage =
    baseline !== null && !Array.isArray(baseline)
      ? inventoryCoverage(baseline)
      : null;
  const index = (rows: ContentAdminLegacyEntities) =>
    new Map(rows.map((row) => [`${row.entity}/${row.key}`, row]));
  const older = index(before);
  const newer = index(after);
  const changes: ContentAdminChange[] = [];
  for (const id of [...new Set([...older.keys(), ...newer.keys()])].sort()) {
    const left = older.get(id);
    const right = newer.get(id);
    const row = right ?? left;
    if (!row) continue;
    const { entity, key } = row;
    const oldFacts = left?.facts ?? null;
    const newFacts = right?.facts ?? null;
    if (equal(oldFacts, newFacts)) continue;
    let change: ContentAdminChange['change'];
    if (!oldFacts || !newFacts) {
      const courseKey = String(row.facts.courseKey ?? '');
      const kind =
        entity === 'group' ? 'assignment' : String(row.facts.kind ?? '');
      const coverage = oldFacts ? currentCoverage : previousCoverage;
      const incomplete =
        (entity === 'group' || entity === 'item') &&
        coverage &&
        (coverage.unlisted.has(courseKey) ||
          coverage.gaps.has(`${courseKey}/${kind}`));
      change =
        incomplete || (!oldFacts && Array.isArray(baseline))
          ? 'unknown'
          : oldFacts
            ? 'removed'
            : 'added';
    } else {
      change =
        'position' in oldFacts &&
        'position' in newFacts &&
        (oldFacts.position !== newFacts.position ||
          oldFacts.courseKey !== newFacts.courseKey)
          ? 'moved'
          : 'changed';
    }
    changes.push({ entity, key, change, before: oldFacts, after: newFacts });
  }
  return changes;
}
