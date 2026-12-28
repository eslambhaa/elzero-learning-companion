import { z } from 'zod';
import { assignmentResultsSchema } from './assignment-results.js';
import { codeDraftFieldSchema } from './code-drafts.js';
import { contentKeySchema, contentTitleSchema } from './content-registry.js';

export const assignmentKeySchema = contentKeySchema;
export const submissionIdSchema = z.string().uuid();

const prefix = 'https://github.com';
const owner = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const repository = /^[A-Za-z0-9._-]{1,100}$/;
// RFC 3986 path characters, without the apostrophe.
const segment = /^[A-Za-z0-9._~!$&()*+,;=:@%-]+$/;
const dotSegment = /^(?:\.|%2e){1,2}$/i;

// Returns https://github.com/<owner>/<repo>[/...] with the scheme and host
// lowercased and one trailing slash removed, or null. Only the string is
// checked: nothing fetches or resolves the URL.
export function normalizeGithubRepositoryUrl(value: string): string | null {
  if (value.length > 500 || !/^https:\/\/github\.com\//i.test(value))
    return null;
  if (/[\s\\\p{Cc}]/u.test(value) || /[?#]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.hostname !== 'github.com' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    return null;
  // The raw path, because URL parsing would resolve dot segments.
  let path = value.slice(prefix.length);
  if (path.endsWith('/')) path = path.slice(0, -1);
  const [name, repo, ...rest] = path.slice(1).split('/');
  if (
    name === undefined ||
    repo === undefined ||
    !owner.test(name) ||
    !repository.test(repo) ||
    repo === '.' ||
    repo === '..' ||
    rest.some((part) => !segment.test(part) || dotSegment.test(part))
  )
    return null;
  return `${prefix}${path}`;
}

export const githubRepositoryUrlSchema = z
  .string()
  .max(500)
  .transform((value, ctx) => {
    const normalized = normalizeGithubRepositoryUrl(value);
    if (normalized === null) {
      ctx.addIssue({ code: 'custom', message: 'Invalid GitHub URL' });
      return z.NEVER;
    }
    return normalized;
  });

// The code a learner submits from the in-app editor (on-platform tasks):
// inert text, stored and returned, never run on the server. The same limits
// as a code draft (#126).
export const submissionCodeSchema = z
  .object({
    html: codeDraftFieldSchema,
    css: codeDraftFieldSchema,
    script: codeDraftFieldSchema,
  })
  .strict();
export type SubmissionCode = z.infer<typeof submissionCodeSchema>;

// A submission is a GitHub link or the code written on the platform (one or
// the other, never both). A body with a `code` key is read as code, any
// other as a link, so a validation error names the field that is wrong.
export const submissionLinkCreateSchema = z
  .object({
    assignmentKey: assignmentKeySchema,
    githubUrl: githubRepositoryUrlSchema,
  })
  .strict();
export const submissionCodeCreateSchema = z
  .object({
    assignmentKey: assignmentKeySchema,
    code: submissionCodeSchema,
  })
  .strict();
export const submissionCreateSchema = z.union([
  submissionLinkCreateSchema,
  submissionCodeCreateSchema,
]);
export function submissionCreateSchemaFor(body: unknown) {
  return body !== null && typeof body === 'object' && 'code' in body
    ? submissionCodeCreateSchema
    : submissionLinkCreateSchema;
}
export type SubmissionCreate = z.infer<typeof submissionCreateSchema>;

// A submission is a learner's link or code that nobody has reviewed; a
// response claiming any other state is invalid. A code submission has no
// link (githubUrl null); a link submission always has one.
export const submissionSchema = z
  .object({
    id: submissionIdSchema,
    assignmentKey: assignmentKeySchema,
    status: z.literal('submitted'),
    evidenceSource: z.enum(['github_url', 'code']),
    verificationStatus: z.literal('unverified'),
    githubUrl: z
      .string()
      .max(500)
      .refine((value) => normalizeGithubRepositoryUrl(value) === value)
      .nullable(),
    submittedAt: z.string().datetime(),
  })
  .strict()
  .refine(
    (value) =>
      value.evidenceSource === 'code'
        ? value.githubUrl === null
        : value.githubUrl !== null,
    'A link submission has a link; a code submission has none',
  );
export type Submission = z.infer<typeof submissionSchema>;
export const submissionResponseSchema = z
  .object({ submission: submissionSchema })
  .strict();
export type SubmissionResponse = z.infer<typeof submissionResponseSchema>;

const titles = { titleAr: contentTitleSchema, titleEn: contentTitleSchema };
const hasTitle = (value: { titleAr: string | null; titleEn: string | null }) =>
  value.titleAr !== null || value.titleEn !== null;
const positive = z.number().int().positive();
// Item, stage and version ids are deliberately not part of this response.
export const assignmentResponseSchema = z
  .object({
    assignment: z
      .object({
        key: assignmentKeySchema,
        ...titles,
        source: z
          .object({
            url: z
              .string()
              .max(2048)
              .url()
              .refine((value) => value.startsWith('https://')),
            sourceName: z.string().min(1).max(200),
            retrievedOn: z.string().date(),
            attributionNote: z.string().max(2000).nullable(),
          })
          .strict()
          .nullable(),
      })
      .strict()
      .refine(hasTitle),
    course: z
      .object({ key: contentKeySchema, ...titles })
      .strict()
      .refine(hasTitle),
    group: z
      .object({
        key: contentKeySchema,
        position: positive,
        ...titles,
        firstLesson: positive,
        lastLesson: positive,
      })
      .strict()
      .refine(hasTitle)
      .refine((group) => group.lastLesson >= group.firstLesson)
      .nullable(),
    latestSubmission: submissionSchema.nullable(),
    // #41 41b: the learner's check and review results; null when they could
    // not be read, absent from an older API.
    results: assignmentResultsSchema.nullable().optional(),
  })
  .strict();
export type AssignmentResponse = z.infer<typeof assignmentResponseSchema>;
