import { z } from 'zod';
import {
  contentCountSchema,
  contentItemKindSchema,
  contentKeySchema,
  contentPositionSchema,
  contentTitleSchema,
  hasTitle,
  sourceLinkSchema,
} from './content-registry.js';

// Reviewed inventory of the source roadmap, kept as data in
// content/front-end-development.inventory.json.
const titlesShape = {
  titleAr: contentTitleSchema.default(null),
  titleEn: contentTitleSchema.default(null),
};
const sourcesSchema = z.array(sourceLinkSchema.strict()).min(1);
const inventoryKindSchema = contentItemKindSchema.extract([
  'lesson',
  'assignment',
]);
export const inventoryAssignmentGroupSchema = z
  .object({
    groupKey: contentKeySchema,
    position: contentPositionSchema,
    firstLesson: contentPositionSchema,
    lastLesson: contentPositionSchema,
    ...titlesShape,
    sources: sourcesSchema,
  })
  .strict()
  .refine(hasTitle, 'A title is required')
  .refine(
    (group) => group.firstLesson <= group.lastLesson,
    'firstLesson must not be after lastLesson',
  );
export const inventoryItemSchema = z
  .object({
    itemKey: contentKeySchema,
    kind: inventoryKindSchema,
    position: contentPositionSchema,
    ...titlesShape,
    sources: sourcesSchema,
    assignmentGroupKey: contentKeySchema.optional(),
  })
  .strict()
  .refine(hasTitle, 'A title is required')
  .refine(
    (item) =>
      (item.kind === 'assignment') === (item.assignmentGroupKey !== undefined),
    'Only assignments have an assignmentGroupKey, and every assignment needs one',
  );
export const inventoryCourseSchema = z
  .object({
    courseKey: contentKeySchema,
    position: contentPositionSchema,
    titleEn: z.string().min(1).max(300),
    sourceLabel: z.enum(['main', 'extra']),
    lessonCount: contentCountSchema.unwrap(),
    assignmentCount: contentCountSchema.unwrap(),
    sources: sourcesSchema,
    assignmentGroups: z.array(inventoryAssignmentGroupSchema).nullable(),
    items: z.array(inventoryItemSchema).nullable(),
  })
  .strict()
  .refine(
    (course) => (course.items === null) === (course.assignmentGroups === null),
    'items and assignmentGroups must both be set or both be null',
  );
export const contentInventorySchema = z
  .object({
    schemaVersion: z.literal(1),
    trackKey: contentKeySchema,
    roadmap: sourceLinkSchema.strict(),
    snapshot: z
      .object({
        snapshotOn: z.string().date(),
        courseCount: contentCountSchema.unwrap(),
        lessonCount: contentCountSchema.unwrap(),
        assignmentCount: contentCountSchema.unwrap(),
      })
      .strict(),
    courses: z.array(inventoryCourseSchema),
  })
  .strict();
export type ContentInventory = z.infer<typeof contentInventorySchema>;
export type InventoryGap = {
  courseKey: string;
  kind: 'lesson' | 'assignment';
  expected: number;
  found: number;
};

const allowedHosts = new Set([
  'elzero.org',
  'www.elzero.org',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
]);
// Wording that claims official, endorsed or accredited status. Shared with
// the web copy check (#42 42a, apps/web/app/official-claims.test.ts).
export const officialClaimPatterns: readonly RegExp[] = [
  /\bofficial(ly)?\b/i,
  /endorsed/i,
  /certified by/i,
  /verified by elzero/i,
  /accredited/i,
  /رسمي|رسمية|رسميًا|معتمد/,
];

// A claim of affiliation, partnership or issuance (#42 42a) names Elzero in
// the same clause; it is a claim unless that clause denies it ("not
// affiliated with", "غير تابع", "وليست صادرة"). The app's own name, Elzero
// Learning Companion, is not Elzero.
const arabicLetter = '[\u0621-\u064A]';
const elzeroName = /\belzero\b(?!\s+learning\s+companion)|الزيرو/i;
const affiliationWords = new RegExp(
  [
    '\\baffiliat(?:e|ed|ion)\\b',
    '\\bpartner(?:s|ed|ship)?\\b',
    '\\bissued\\s+by\\b',
    '\\bsponsor(?:ed)?\\b',
    `(?<!${arabicLetter})(?:تابعة|تابع|شريك|شراكة|بالشراكة|صادرة|صادر)(?!${arabicLetter})`,
  ].join('|'),
  'i',
);
const denial = new RegExp(
  `\\b(?:not|never|no|non)\\b|(?<!${arabicLetter})و?(?:غير|ليس|ليست|لا)(?!${arabicLetter})`,
  'i',
);

// A denial of official status is not a claim of it.
const deniedOfficial = [
  /\b(?:not|non-?)\s*official(?:ly)?\b/gi,
  new RegExp(
    `(?<!${arabicLetter})و?غير\\s+(?:رسمية|رسميًا|رسمي|معتمدة|معتمد)(?!${arabicLetter})`,
    'g',
  ),
];

export function claimsOfficialStatus(text: string): boolean {
  const rest = deniedOfficial.reduce(
    (value, pattern) => value.replace(pattern, ' '),
    text,
  );
  if (officialClaimPatterns.some((pattern) => pattern.test(rest))) return true;
  return text
    .split(/[.!?;,\n،؛؟]/)
    .some(
      (clause) =>
        elzeroName.test(clause) &&
        affiliationWords.test(clause) &&
        !denial.test(clause),
    );
}

// Walks a path in the raw data and names the nearest key on it.
function describePath(data: unknown, path: (string | number)[]): string {
  let node: unknown = data;
  let name = 'inventory';
  for (const part of path) {
    if (typeof node !== 'object' || node === null) break;
    node = (node as Record<string | number, unknown>)[part];
    if (typeof node === 'object' && node !== null) {
      const record = node as Record<string, unknown>;
      for (const field of ['itemKey', 'groupKey', 'courseKey']) {
        if (typeof record[field] === 'string') name = record[field] as string;
      }
    }
  }
  return name;
}

function collectStrings(
  value: unknown,
  label: string,
  out: { label: string; text: string }[],
): void {
  if (typeof value === 'string') out.push({ label, text: value });
  else if (Array.isArray(value))
    for (const entry of value) collectStrings(entry, label, out);
  else if (typeof value === 'object' && value !== null)
    for (const [field, entry] of Object.entries(value))
      if (field !== 'url') collectStrings(entry, label, out);
}

export function validateContentInventory(data: unknown): {
  errors: string[];
  gaps: InventoryGap[];
} {
  const errors: string[] = [];
  const gaps: InventoryGap[] = [];
  const parsed = contentInventorySchema.safeParse(data);
  if (!parsed.success) {
    for (const issue of parsed.error.issues)
      errors.push(
        `${describePath(data, issue.path)}: schema ${issue.path.join('.')}: ${issue.message}`,
      );
    return { errors, gaps };
  }
  const inventory = parsed.data;

  const seenKeys = new Set<string>();
  const checkKey = (key: string) => {
    if (seenKeys.has(key)) errors.push(`${key}: duplicate key`);
    seenKeys.add(key);
  };
  const checkPositions = (owner: string, positions: number[]) => {
    const seen = new Set<number>();
    for (const position of positions) {
      if (seen.has(position))
        errors.push(`${owner}: duplicate position ${position}`);
      seen.add(position);
    }
  };
  const checkSources = (key: string, sources: { url: string }[]) => {
    for (const source of sources) {
      const host = new URL(source.url).hostname;
      if (!allowedHosts.has(host))
        errors.push(`${key}: source host ${host} is not allowed`);
    }
  };

  checkSources('roadmap', [inventory.roadmap]);
  checkPositions(
    'courses',
    inventory.courses.map((course) => course.position),
  );
  if (inventory.courses.length !== inventory.snapshot.courseCount)
    errors.push(
      `snapshot: courseCount ${inventory.snapshot.courseCount} but ${inventory.courses.length} courses`,
    );
  for (const kind of ['lesson', 'assignment'] as const) {
    const field = kind === 'lesson' ? 'lessonCount' : 'assignmentCount';
    const sum = inventory.courses.reduce(
      (total, course) => total + course[field],
      0,
    );
    if (sum !== inventory.snapshot[field])
      errors.push(
        `snapshot: ${field} ${inventory.snapshot[field]} but courses sum to ${sum}`,
      );
  }

  for (const course of inventory.courses) {
    checkKey(course.courseKey);
    checkSources(course.courseKey, course.sources);
    if (course.items === null || course.assignmentGroups === null) continue;
    const groupKeys = new Set<string>();
    for (const group of course.assignmentGroups) {
      checkKey(group.groupKey);
      groupKeys.add(group.groupKey);
      checkSources(group.groupKey, group.sources);
    }
    checkPositions(
      `${course.courseKey} groups`,
      course.assignmentGroups.map((group) => group.position),
    );
    checkPositions(
      `${course.courseKey} items`,
      course.items.map((item) => item.position),
    );
    for (const item of course.items) {
      checkKey(item.itemKey);
      checkSources(item.itemKey, item.sources);
      if (!item.itemKey.startsWith(`${course.courseKey}.`))
        errors.push(
          `${item.itemKey}: key must start with ${course.courseKey}.`,
        );
      if (
        item.assignmentGroupKey !== undefined &&
        !groupKeys.has(item.assignmentGroupKey)
      )
        errors.push(
          `${item.itemKey}: assignmentGroupKey ${item.assignmentGroupKey} matches no group in ${course.courseKey}`,
        );
    }
    for (const kind of ['lesson', 'assignment'] as const) {
      const expected =
        kind === 'lesson' ? course.lessonCount : course.assignmentCount;
      const found = course.items.filter((item) => item.kind === kind).length;
      if (found !== expected)
        gaps.push({ courseKey: course.courseKey, kind, expected, found });
    }
  }

  const strings: { label: string; text: string }[] = [];
  for (const course of inventory.courses)
    collectStrings(course, course.courseKey, strings);
  collectStrings(inventory.roadmap, 'roadmap', strings);
  collectStrings(inventory.trackKey, 'trackKey', strings);
  for (const { label, text } of strings)
    if (claimsOfficialStatus(text))
      errors.push(`${label}: wording claims official or endorsed status`);
  return { errors, gaps };
}
