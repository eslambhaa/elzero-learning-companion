// Per-assignment browser check criteria (issue #109). Each criterion is data:
// an id, an English and an Arabic label, and one declarative check from a
// closed set of kinds. A fixed interpreter in the learner's sandboxed iframe
// evaluates them (apps/web/app/check-runner.ts); no criterion carries code,
// selectors or markup. Results are unverified feedback, never a pass.
//
// Kinds:
// - element-count: tag, min?, max?, within? (count of tag elements, or of tag
//   descendants of at least one within element, in [min, max]).
// - element-text: tag, match? (at least one tag element has non-blank text;
//   with match 'first', only the first tag element counts; default 'any').
// - attribute: tag, attribute, every, nonEmpty (every or at least one tag
//   element has the attribute; with nonEmpty its trimmed value is not empty).
// - any-element: tags (at least one element with one of these tags).
// - css-rule-count: min (the learner's stylesheet has at least min rules).
// - css-property: property, value? (a style rule, also inside @media or
//   @supports, declares the property; with value, the normalized value).
//
// One id names one criterion: the same id in two definitions, or a reused
// generic id, must have identical labels and check, so the server can find a
// label by id alone.
//
// Criterion ids are append-only: once released, never rename an id and never
// reuse an id with a new meaning. Stored check jobs keep their ids, so a
// changed meaning would relabel old results. Removing a criterion is allowed
// (reads of stored jobs accept any well-formed id, only new reports are
// checked against the catalog), but its id must never be reused.
//
// To add a definition, add an entry to `definitions` below with the
// assignment key (an html or css assignment itemKey from the content
// inventory) and its criteria. It is data only and is reviewed like content.
// An assignment without a definition uses the generic criteria.
import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';

const name = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const tagSchema = z.string().min(1).max(30).regex(name);
const attributeSchema = z.string().min(1).max(50).regex(name);
const cssPropertySchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^-?[a-z]+(-[a-z]+)*$/);
// Printable text only: no markup characters, quotes, backslash or controls.
const cssValueSchema = z
  .string()
  .min(1)
  .max(100)
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\u0000-\u001f\u007f-\u009f\u2028\u2029<>&"'\\]+$/);
const countSchema = z.number().int().min(0).max(100);

const checkKindSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('element-count'),
      tag: tagSchema,
      min: countSchema.optional(),
      max: countSchema.optional(),
      within: tagSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('element-text'),
      tag: tagSchema,
      match: z.enum(['first', 'any']).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('attribute'),
      tag: tagSchema,
      attribute: attributeSchema,
      every: z.boolean(),
      nonEmpty: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('any-element'),
      tags: z
        .array(tagSchema)
        .min(1)
        .max(20)
        .refine((tags) => new Set(tags).size === tags.length, 'Repeated tag'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('css-rule-count'),
      min: z.number().int().min(1).max(100),
    })
    .strict(),
  z
    .object({
      kind: z.literal('css-property'),
      property: cssPropertySchema,
      value: cssValueSchema.optional(),
    })
    .strict(),
]);

export const checkSchema = checkKindSchema.superRefine((check, ctx) => {
  if (check.kind !== 'element-count') return;
  if (check.min === undefined && check.max === undefined)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Needs min or max' });
  else if (
    check.min !== undefined &&
    check.max !== undefined &&
    check.min > check.max
  )
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'min > max' });
});
export type Check = z.infer<typeof checkSchema>;

// The format of every criterion id, in the catalog and in stored jobs.
export const criterionIdPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const checkCriterionSchema = z
  .object({
    id: z.string().min(1).max(60).regex(criterionIdPattern),
    en: z.string().min(1).max(200),
    ar: z.string().min(1).max(200),
    check: checkSchema,
  })
  .strict();
export type CheckCriterion = z.infer<typeof checkCriterionSchema>;

export const checkDefinitionSchema = z
  .object({
    assignmentKey: contentKeySchema,
    criteria: z
      .array(checkCriterionSchema)
      .min(1)
      .max(20)
      .refine(
        (criteria) =>
          new Set(criteria.map((c) => c.id)).size === criteria.length,
        'Repeated criterion id',
      ),
  })
  .strict();
export type CheckDefinition = z.infer<typeof checkDefinitionSchema>;

// The 6 generic structure checks of #20, used when an assignment has no
// definition of its own.
export const genericCheckCriteria: readonly CheckCriterion[] = z
  .array(checkCriterionSchema)
  .parse([
    {
      id: 'has-title',
      en: 'The page has a title',
      ar: 'للصفحة عنوان (title)',
      // Only the first title counts, as in #20 (the document's title).
      check: { kind: 'element-text', tag: 'title', match: 'first' },
    },
    {
      id: 'has-h1',
      en: 'The page has one h1 heading',
      ar: 'في الصفحة عنوان h1 واحد',
      check: { kind: 'element-count', tag: 'h1', min: 1, max: 1 },
    },
    {
      id: 'html-lang',
      en: 'The html element has a lang attribute',
      ar: 'عنصر html له خاصية lang',
      check: {
        kind: 'attribute',
        tag: 'html',
        attribute: 'lang',
        every: true,
        nonEmpty: true,
      },
    },
    {
      id: 'img-alt',
      en: 'Every image has alt text',
      ar: 'كل صورة لها نص بديل (alt)',
      check: {
        kind: 'attribute',
        tag: 'img',
        attribute: 'alt',
        every: true,
        nonEmpty: false,
      },
    },
    {
      id: 'semantic',
      en: 'Uses semantic layout elements',
      ar: 'تستخدم عناصر تخطيط دلالية',
      check: {
        kind: 'any-element',
        tags: ['header', 'nav', 'main', 'footer', 'section', 'article'],
      },
    },
    {
      id: 'has-css',
      en: 'The page has CSS rules',
      ar: 'في الصفحة قواعد CSS',
      check: { kind: 'css-rule-count', min: 1 },
    },
  ]);

// A stable text form of a value (object keys sorted), to compare criteria.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  return JSON.stringify(value);
}
const sameCriterion = (a: CheckCriterion, b: CheckCriterion) =>
  a.en === b.en && a.ar === b.ar && canonical(a.check) === canonical(b.check);

export const assignmentCheckCatalogSchema = z
  .object({
    version: z.literal(1),
    definitions: z.array(checkDefinitionSchema).max(1000),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    const keys = new Set<string>();
    const byId = new Map<string, CheckCriterion>(
      genericCheckCriteria.map((c) => [c.id, c]),
    );
    catalog.definitions.forEach((definition, d) => {
      if (keys.has(definition.assignmentKey))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Repeated assignment key',
          path: ['definitions', d, 'assignmentKey'],
        });
      keys.add(definition.assignmentKey);
      definition.criteria.forEach((criterion, c) => {
        const known = byId.get(criterion.id);
        if (known && !sameCriterion(known, criterion))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'One id names one criterion',
            path: ['definitions', d, 'criteria', c],
          });
        if (!known) byId.set(criterion.id, criterion);
      });
    });
  });
export type AssignmentCheckCatalog = z.infer<
  typeof assignmentCheckCatalogSchema
>;

// The committed catalog. Change it only with review, like content.
export const assignmentCheckCatalog: AssignmentCheckCatalog =
  assignmentCheckCatalogSchema.parse({
    version: 1,
    definitions: [
      {
        // The local smoke fixture (scripts/local/seed.mjs), for live checks of
        // the mechanism. Not a course assignment; its labels are fixture text.
        assignmentKey: 'local-smoke-assignment',
        criteria: [
          genericCheckCriteria[0],
          {
            id: 'has-form',
            en: 'The page has a form',
            ar: 'في الصفحة نموذج (form)',
            check: { kind: 'element-count', tag: 'form', min: 1 },
          },
          {
            id: 'form-three-inputs',
            en: 'A form has at least three input fields',
            ar: 'في أحد النماذج ثلاثة حقول إدخال (input) على الأقل',
            check: {
              kind: 'element-count',
              tag: 'input',
              min: 3,
              within: 'form',
            },
          },
          {
            id: 'css-display-flex',
            en: 'The CSS uses display: flex',
            ar: 'يستخدم الـ CSS الخاصية display: flex',
            check: { kind: 'css-property', property: 'display', value: 'flex' },
          },
        ],
      },
    ],
  });

// The criteria of one assignment: its own definition, else the generic set.
export function checksFor(
  assignmentKey: string,
  catalog: AssignmentCheckCatalog = assignmentCheckCatalog,
): readonly CheckCriterion[] {
  return (
    catalog.definitions.find((d) => d.assignmentKey === assignmentKey)
      ?.criteria ?? genericCheckCriteria
  );
}

const criteriaById = new Map<string, CheckCriterion>(
  [
    ...genericCheckCriteria,
    ...assignmentCheckCatalog.definitions.flatMap((d) => d.criteria),
  ].map((c) => [c.id, c]),
);

// A criterion of the generic set or the committed catalog, by id.
export function checkCriterionById(id: string): CheckCriterion | undefined {
  return criteriaById.get(id);
}
