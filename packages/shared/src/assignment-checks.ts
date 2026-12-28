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
// - attribute-value: tag, attribute, value, min? (at least min, default 1,
//   tag elements have the attribute with this value, compared trimmed,
//   lowercased and with runs of spaces as one; on-platform tasks). A class
//   attribute is a list: it matches when it holds every class of the value.
// - comment-count: min, max? (the number of HTML comments in the page is in
//   [min, max]; on-platform tasks).
// - named-fields: min (a form holds at least min fields and each of its
//   fields has a non-blank name; a field is an input, select or textarea,
//   but not an input of type submit, button, reset or image; on-platform
//   tasks).
// - tags-closed: no parameters (in the code as typed, every element that is
//   not void has its closing tag, in the right order, and every comment
//   ends; the page works it out, because the parsed DOM has every tag
//   closed; on-platform tasks).
//
// JavaScript kinds (#125, format 'js'). The learner's JS runs only in a Web
// Worker inside the sandboxed check frame (apps/web/app/js-check.ts); the
// result is unverified feedback, like every browser check:
// - js-console: expectLines, match (the program's console.log lines equal
//   expectLines; with 'trimmed', each line is compared trimmed).
// - js-call: name, args, expect (a top-level function `name` of the program,
//   called with the JSON args, returns a value deep-equal to the JSON
//   expect).
// - js-throws: name, args (calling the function throws).
// A name is an identifier from this catalog, never from the learner.
//
// React kind (#125 part 125b, format 'react'). The learner's JSX is turned
// into JS in the page (sucrase, string to string) and the component renders
// in the same worker, with React built from the installed packages; first
// render only, no clicks or state changes:
// - react-render: component, props, check (the component the program
//   defines, rendered to static markup with the JSON props, satisfies one
//   DOM check: element-count, element-text, attribute or any-element).
//
// A definition's format is 'html-css' (the default, DOM and CSS kinds
// only), 'js' (JavaScript kinds only) or 'react' (react-render only).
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
import { htmlAssignmentCheckDefinitions } from './html-assignment-checks.js';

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

// JSON data for js-call and js-throws: null, booleans, finite numbers,
// strings, arrays and plain objects, at most 8 levels deep. Nothing else
// (undefined, NaN, Infinity, functions, dates, maps) is JSON.
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
function isJson(value: unknown, depth: number): boolean {
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 1000;
  if (Array.isArray(value))
    return value.length <= 50 && value.every((v) => isJson(v, depth + 1));
  if (typeof value !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= 50 &&
    entries.every(([key, v]) => key.length <= 100 && isJson(v, depth + 1))
  );
}
const jsonSchema = z.custom<JsonValue>((value) => isJson(value, 0), {
  message: 'Not a JSON value',
});
// Words that cannot name a function (or that typeof could not look up).
const reservedWords = new Set(
  (
    'await break case catch class const continue debugger default delete do ' +
    'else enum export extends false finally for function if implements import ' +
    'in instanceof interface let new null package private protected public ' +
    'return static super switch this throw true try typeof var void while ' +
    'with yield arguments eval undefined NaN Infinity'
  ).split(' '),
);
// The name of a function the learner's program defines. It is written into
// the worker source as an identifier, so only identifier text passes, and
// the harness's own names (__elzero...) are refused.
export const jsNamePattern = /^[A-Za-z_$][\w$]*$/;
const jsNameSchema = z
  .string()
  .min(1)
  .max(60)
  .regex(jsNamePattern)
  .refine((name) => !reservedWords.has(name), 'Reserved word')
  .refine((name) => !name.startsWith('__elzero'), 'Reserved name');
const jsArgsSchema = z.array(jsonSchema).max(10);

// The DOM kinds, which a react-render check also takes as its inner check.
const elementCountSchema = z
  .object({
    kind: z.literal('element-count'),
    tag: tagSchema,
    min: countSchema.optional(),
    max: countSchema.optional(),
    within: tagSchema.optional(),
  })
  .strict();
const elementTextSchema = z
  .object({
    kind: z.literal('element-text'),
    tag: tagSchema,
    match: z.enum(['first', 'any']).optional(),
  })
  .strict();
const attributeCheckSchema = z
  .object({
    kind: z.literal('attribute'),
    tag: tagSchema,
    attribute: attributeSchema,
    every: z.boolean(),
    nonEmpty: z.boolean(),
  })
  .strict();
const anyElementSchema = z
  .object({
    kind: z.literal('any-element'),
    tags: z
      .array(tagSchema)
      .min(1)
      .max(20)
      .refine((tags) => new Set(tags).size === tags.length, 'Repeated tag'),
  })
  .strict();
// element-count needs min or max, and min <= max.
function refineCount(
  check: { kind: string; min?: number; max?: number },
  ctx: z.RefinementCtx,
) {
  if (
    check.kind === 'comment-count' &&
    check.max !== undefined &&
    (check.min ?? 0) > check.max
  )
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'min > max' });
  if (check.kind !== 'element-count') return;
  if (check.min === undefined && check.max === undefined)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Needs min or max' });
  else if (
    check.min !== undefined &&
    check.max !== undefined &&
    check.min > check.max
  )
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'min > max' });
}
const domCheckSchema = z
  .discriminatedUnion('kind', [
    elementCountSchema,
    elementTextSchema,
    attributeCheckSchema,
    anyElementSchema,
  ])
  .superRefine(refineCount);
// The props of a react-render check: one plain JSON object.
const jsPropsSchema = z.custom<{ [key: string]: JsonValue }>(
  (value) =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    isJson(value, 0),
  { message: 'Not a JSON object' },
);

const checkKindSchema = z.discriminatedUnion('kind', [
  elementCountSchema,
  elementTextSchema,
  attributeCheckSchema,
  anyElementSchema,
  z
    .object({
      kind: z.literal('attribute-value'),
      tag: tagSchema,
      attribute: attributeSchema,
      value: cssValueSchema,
      min: z.number().int().min(1).max(100).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('comment-count'),
      min: countSchema,
      max: countSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('named-fields'),
      min: z.number().int().min(1).max(100),
    })
    .strict(),
  z.object({ kind: z.literal('tags-closed') }).strict(),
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
  z
    .object({
      kind: z.literal('js-console'),
      expectLines: z.array(z.string().max(1000)).max(200),
      match: z.enum(['exact', 'trimmed']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-call'),
      name: jsNameSchema,
      args: jsArgsSchema,
      expect: jsonSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-throws'),
      name: jsNameSchema,
      args: jsArgsSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('react-render'),
      component: jsNameSchema,
      props: jsPropsSchema,
      check: domCheckSchema,
    })
    .strict(),
]);

export const checkSchema = checkKindSchema.superRefine(refineCount);
export type Check = z.infer<typeof checkSchema>;

// The kinds a 'js' definition uses; every other kind needs a DOM.
export const jsCheckKinds = ['js-console', 'js-call', 'js-throws'] as const;
export const isJsCheck = (check: Check) =>
  (jsCheckKinds as readonly string[]).includes(check.kind);

// The kind a 'react' definition uses (#125 125b).
export const reactCheckKinds = ['react-render'] as const;
export const isReactCheck = (check: Check) =>
  (reactCheckKinds as readonly string[]).includes(check.kind);

// The exercise format of a definition (#125): 'html-css' (the default),
// 'js' or 'react'.
export const checkFormatSchema = z.enum(['html-css', 'js', 'react']);
export type CheckFormat = z.infer<typeof checkFormatSchema>;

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
    format: checkFormatSchema.optional(),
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
  .strict()
  .superRefine((definition, ctx) => {
    // A js definition runs in a worker with no DOM; a react one renders
    // there and takes react-render only; an html-css one never runs the
    // learner's JavaScript.
    const format = definition.format ?? 'html-css';
    definition.criteria.forEach((criterion, c) => {
      const kind = isJsCheck(criterion.check)
        ? 'js'
        : isReactCheck(criterion.check)
          ? 'react'
          : 'html-css';
      if (kind !== format)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            format === 'js'
              ? 'A js definition takes JavaScript kinds only'
              : format === 'react'
                ? 'A react definition takes react-render only'
                : kind === 'js'
                  ? 'A JavaScript kind needs format js'
                  : 'react-render needs format react',
          path: ['criteria', c, 'check'],
        });
    });
  });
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
      // On-platform exercises of the HTML course, one per assignment slot,
      // our own words (html-assignment-checks.ts; tasks in
      // assignment-tasks.ts). Pending the owner's content review.
      ...htmlAssignmentCheckDefinitions,
      // #125 125a: three sample JavaScript definitions, our own words (no
      // Elzero task text, #9 rights rule). Pending the owner's content
      // review, like the #109 definitions.
      {
        assignmentKey: 'javascript.assignment-001',
        format: 'js',
        criteria: [
          {
            id: 'js-logs-ten-then-twenty',
            en: 'Prints 10, then 20, each on its own line',
            ar: 'يطبع 10 ثم 20، كل رقم في سطر',
            check: {
              kind: 'js-console',
              expectLines: ['10', '20'],
              match: 'trimmed',
            },
          },
        ],
      },
      {
        assignmentKey: 'javascript.assignment-002',
        format: 'js',
        criteria: [
          {
            id: 'js-sum-two-numbers',
            en: 'sum(2, 3) returns 5',
            ar: 'الدالة sum(2, 3) تُرجع 5',
            check: { kind: 'js-call', name: 'sum', args: [2, 3], expect: 5 },
          },
          {
            id: 'js-sum-negative',
            en: 'sum(-4, 4) returns 0',
            ar: 'الدالة sum(-4, 4) تُرجع 0',
            check: { kind: 'js-call', name: 'sum', args: [-4, 4], expect: 0 },
          },
        ],
      },
      {
        assignmentKey: 'javascript.assignment-003',
        format: 'js',
        criteria: [
          {
            id: 'js-check-age-adult',
            en: 'checkAge(20) returns "adult"',
            ar: 'الدالة checkAge(20) تُرجع "adult"',
            check: {
              kind: 'js-call',
              name: 'checkAge',
              args: [20],
              expect: 'adult',
            },
          },
          {
            id: 'js-check-age-child',
            en: 'checkAge(9) returns "child"',
            ar: 'الدالة checkAge(9) تُرجع "child"',
            check: {
              kind: 'js-call',
              name: 'checkAge',
              args: [9],
              expect: 'child',
            },
          },
          {
            id: 'js-check-age-not-number',
            en: 'checkAge("ten") throws an error',
            ar: 'الدالة checkAge("ten") ترمي خطأ',
            check: { kind: 'js-throws', name: 'checkAge', args: ['ten'] },
          },
        ],
      },
      // #125 125b: two sample React definitions, our own words (no Elzero
      // task text, #9 rights rule). Pending the owner's content review, like
      // the #109 and 125a definitions. First render only.
      {
        assignmentKey: 'reactjs.assignment-05',
        format: 'react',
        criteria: [
          {
            id: 'react-greeting-one-h1',
            en: 'Greeting with a name renders one h1 heading',
            ar: 'المكوّن Greeting مع اسم يعرض عنوان h1 واحدًا',
            check: {
              kind: 'react-render',
              component: 'Greeting',
              props: { name: 'Sara' },
              check: { kind: 'element-count', tag: 'h1', min: 1, max: 1 },
            },
          },
          {
            id: 'react-greeting-h1-text',
            en: 'The h1 heading of Greeting has text',
            ar: 'عنوان h1 في المكوّن Greeting فيه نص',
            check: {
              kind: 'react-render',
              component: 'Greeting',
              props: { name: 'Sara' },
              check: { kind: 'element-text', tag: 'h1' },
            },
          },
        ],
      },
      {
        assignmentKey: 'reactjs.assignment-06',
        format: 'react',
        criteria: [
          {
            id: 'react-item-list-three-items',
            en: 'ItemList with three items renders three li elements in a ul',
            ar: 'المكوّن ItemList مع ثلاثة عناصر يعرض ثلاثة عناصر li داخل ul',
            check: {
              kind: 'react-render',
              component: 'ItemList',
              props: { items: ['Tea', 'Milk', 'Bread'] },
              check: {
                kind: 'element-count',
                tag: 'li',
                min: 3,
                max: 3,
                within: 'ul',
              },
            },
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

// The exercise format of one assignment: its definition's, else html-css.
export function formatFor(
  assignmentKey: string,
  catalog: AssignmentCheckCatalog = assignmentCheckCatalog,
): CheckFormat {
  return (
    catalog.definitions.find((d) => d.assignmentKey === assignmentKey)
      ?.format ?? 'html-css'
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
