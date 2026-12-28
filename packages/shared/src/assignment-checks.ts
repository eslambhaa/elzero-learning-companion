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
// CSS kinds of the CSS course's on-platform tasks. A target is one tag, class
// and/or id of the task's own page (data, never a selector string); `nth`
// picks one of the matching elements, else every one must pass:
// - css-computed: target, property, and what the browser computed for it:
//   values (one of them), not (none of them), contains, min, max (the number
//   it starts with) or tracks (how many grid tracks). pseudo reads ::before
//   and the like. Values are compared trimmed, lowercased and without quotes.
// - css-rule: a style rule (also inside a group rule or a nested rule)
//   that has every given part: property, contains (text of its value), state
//   (a pseudo-class or pseudo-element of its selector), uses (a kind of
//   selector) and important.
// - css-media: feature, property? (an @media rule on that feature, with a
//   style rule inside it that declares the property).
// - css-keyframes: steps?, property? (an @keyframes rule with that many
//   steps, one of them declaring the property).
// - css-animated: target (its animation-name is one of the page's
//   @keyframes).
// - css-variables: min (at least min custom properties are both declared and
//   read with var()).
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
// - js-resolves, js-rejects: name, args (the function returns a promise that
//   resolves with a value deep-equal to expect, or is rejected).
// - js-value: name, expect (a top-level variable of the program).
// - js-instance: name, args, calls, property?, expect (new name(...args),
//   then the calls in order; the last answer, or the property, equals
//   expect).
// - js-uses: words (the code uses one of these words, outside its comments
//   and strings; a closed list).
// - js-page: events?, target, count?, text?, attribute?, style?, value? (after
//   the events, the page holds the target). Only for a definition with
//   page: true, whose program gets a document built from the exercise's HTML
//   (apps/web/app/js-page.ts), still in the worker. The criteria run in order
//   on one page, so each one sees what the events before it did.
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
import { cssAssignments } from './css-assignments.js';
import { jsAssignments } from './js-assignments.js';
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

// The element a CSS kind looks at: a tag, class and/or id of the task's page.
const cssNameSchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[A-Za-z][\w-]*$/);
const cssTargetShape = {
  tag: tagSchema.optional(),
  class: cssNameSchema.optional(),
  id: cssNameSchema.optional(),
  nth: z.number().int().min(1).max(100).optional(),
};
export const cssPseudoElements = [
  'before',
  'after',
  'first-letter',
  'first-line',
  'selection',
  'marker',
  'placeholder',
] as const;
export const cssStates = [
  'hover',
  'focus',
  'active',
  'visited',
  'checked',
  'disabled',
  'enabled',
  'required',
  'empty',
  'root',
  'not',
  'first-child',
  'last-child',
  'only-child',
  'nth-child',
  'nth-last-child',
  'first-of-type',
  'last-of-type',
  'nth-of-type',
  ...cssPseudoElements,
] as const;
export const cssSelectorUses = [
  'group',
  'descendant',
  'child',
  'adjacent',
  'sibling',
  'attribute',
  'universal',
] as const;
// The words a js-uses check may look for.
export const jsUseWords = [
  'var',
  'let',
  'const',
  'if',
  'else',
  'switch',
  'for',
  'while',
  'do',
  'break',
  'continue',
  'function',
  'return',
  'class',
  'extends',
  'super',
  'static',
  'get',
  'set',
  'new',
  'this',
  'try',
  'catch',
  'finally',
  'throw',
  'async',
  'await',
  'yield',
  'import',
  'export',
  'typeof',
  'fetch',
  'Set',
  'Map',
  'Promise',
  'prototype',
  '.map',
  '.filter',
  '.reduce',
  '.forEach',
  '.some',
  '.every',
  '.then',
  '.catch',
  '=>',
  '...',
  '`',
  '?',
  '??',
  '||',
  '&&',
  '%',
  '**',
  '#',
] as const;
export const jsPageEvents = [
  'click',
  'dblclick',
  'input',
  'change',
  'submit',
  'focus',
  'blur',
  'mouseover',
  'mouseout',
  'keydown',
  'keyup',
] as const;
const cssNumberSchema = z.number().finite().min(-10000).max(10000);
const cssKindSchemas = [
  z
    .object({
      kind: z.literal('css-computed'),
      ...cssTargetShape,
      pseudo: z.enum(cssPseudoElements).optional(),
      property: cssPropertySchema,
      values: z.array(cssValueSchema).min(1).max(10).optional(),
      not: z.array(cssValueSchema).min(1).max(10).optional(),
      contains: cssValueSchema.optional(),
      min: cssNumberSchema.optional(),
      max: cssNumberSchema.optional(),
      tracks: z.number().int().min(1).max(50).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('css-rule'),
      property: cssPropertySchema.optional(),
      contains: cssValueSchema.optional(),
      state: z.enum(cssStates).optional(),
      uses: z.enum(cssSelectorUses).optional(),
      important: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('css-media'),
      feature: z.enum([
        'min-width',
        'max-width',
        'orientation',
        'prefers-color-scheme',
      ]),
      property: cssPropertySchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('css-keyframes'),
      steps: z.number().int().min(1).max(100).optional(),
      property: cssPropertySchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal('css-animated'), ...cssTargetShape }).strict(),
  z
    .object({
      kind: z.literal('css-variables'),
      min: z.number().int().min(1).max(50),
    })
    .strict(),
] as const;
// A css-computed or css-animated check needs a target, css-computed also
// something to compare, and css-rule at least one part besides its value.
function refineCss(check: { kind: string }, ctx: z.RefinementCtx) {
  const c = check as Record<string, unknown>;
  const issue = (message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  const any = (...names: string[]) => names.some((n) => c[n] !== undefined);
  if (check.kind === 'css-computed' || check.kind === 'css-animated')
    if (!any('tag', 'class', 'id')) issue('Needs a target');
  if (
    check.kind === 'css-computed' &&
    !any('values', 'not', 'contains', 'min', 'max', 'tracks')
  )
    issue('Needs something to compare');
  if (check.kind === 'js-page') {
    if (!any('tag', 'class', 'id')) issue('Needs a target');
    if (!any('count', 'text', 'attribute', 'style'))
      issue('Needs something to compare');
    if (any('attribute') && any('style')) issue('An attribute or a style');
    if (any('style') && !any('value')) issue('Needs a value');
    if (any('value') && !any('attribute', 'style'))
      issue('Needs an attribute or a style');
  }
  if (check.kind !== 'css-rule') return;
  if (!any('property', 'state', 'uses')) issue('Needs a property or selector');
  if (any('contains', 'important') && !any('property'))
    issue('Needs a property');
}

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
      kind: z.literal('js-resolves'),
      name: jsNameSchema,
      args: jsArgsSchema,
      expect: jsonSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-rejects'),
      name: jsNameSchema,
      args: jsArgsSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-value'),
      name: jsNameSchema,
      expect: jsonSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-instance'),
      name: jsNameSchema,
      args: jsArgsSchema,
      calls: z
        .array(z.object({ method: jsNameSchema, args: jsArgsSchema }).strict())
        .max(10),
      property: jsNameSchema.optional(),
      expect: jsonSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-uses'),
      words: z.array(z.enum(jsUseWords)).min(1).max(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal('js-page'),
      events: z
        .array(
          z
            .object({
              type: z.enum(jsPageEvents),
              ...cssTargetShape,
              // What the visitor typed or chose before the event.
              value: z.string().max(200).optional(),
            })
            .strict(),
        )
        .max(5)
        .optional(),
      ...cssTargetShape,
      count: countSchema.optional(),
      text: z.string().max(200).optional(),
      attribute: attributeSchema.optional(),
      style: cssPropertySchema.optional(),
      value: z.string().max(200).optional(),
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
  ...cssKindSchemas,
]);

export const checkSchema = checkKindSchema.superRefine((check, ctx) => {
  refineCount(check, ctx);
  refineCss(check, ctx);
});
export type Check = z.infer<typeof checkSchema>;

// The kinds a 'js' definition uses; every other kind needs a DOM.
export const jsCheckKinds = [
  'js-console',
  'js-call',
  'js-throws',
  'js-resolves',
  'js-rejects',
  'js-value',
  'js-instance',
  'js-uses',
  'js-page',
] as const;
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
    // A js exercise whose program gets a page (document and window).
    page: z.literal(true).optional(),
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
    if (definition.page && format !== 'js')
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A page needs format js',
        path: ['page'],
      });
    definition.criteria.forEach((criterion, c) => {
      if (criterion.check.kind === 'js-page' && !definition.page)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'js-page needs a page',
          path: ['criteria', c, 'check'],
        });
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
      // The CSS course's, the same way (css-assignments.ts).
      ...cssAssignments.map(({ assignmentKey, criteria }) => ({
        assignmentKey,
        criteria,
      })),
      // The JavaScript course's, the same way (js-assignments.ts).
      // Assignments 1 to 3 began as the #125 125a samples and keep their ids.
      ...jsAssignments.map(({ assignmentKey, page, criteria }) => ({
        assignmentKey,
        format: 'js' as const,
        ...(page && { page }),
        criteria,
      })),
      // #125 125b: two sample React definitions, our own words (no Elzero
      // task text, #9 rights rule). Pending the owner's content review, like
      // the others. First render only.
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

// Whether the assignment's program gets a page (a js definition's `page`).
export function hasPage(
  assignmentKey: string,
  catalog: AssignmentCheckCatalog = assignmentCheckCatalog,
): boolean {
  return (
    catalog.definitions.find((d) => d.assignmentKey === assignmentKey)?.page ===
    true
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
