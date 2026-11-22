import { z } from 'zod';
import { contentKeySchema, contentPositionSchema } from './content-registry.js';
import type { ContentInventory } from './content-inventory.js';

const courseSchema = z
  .object({
    courseKey: contentKeySchema,
    position: contentPositionSchema,
    sourceLabel: z.enum(['main', 'extra']),
  })
  .strict();
const edgeSchema = z
  .object({
    courseKey: contentKeySchema,
    requiresCourseKey: contentKeySchema,
    status: z.literal('pending'),
    sourceUrl: z
      .string()
      .max(2048)
      .url()
      .refine((url) => url.startsWith('https://')),
    evidence: z.string().trim().min(1).max(2000),
  })
  .strict();
export const prerequisiteGraphSchema = z
  .object({
    schemaVersion: z.literal(1),
    trackKey: contentKeySchema,
    courses: z.array(courseSchema).max(100),
    edges: z.array(edgeSchema).max(1000),
  })
  .strict();

export function validatePrerequisiteGraph(
  data: unknown,
  inventory: ContentInventory,
): string[] {
  const parsed = prerequisiteGraphSchema.safeParse(data);
  if (!parsed.success)
    return parsed.error.issues.map(
      (issue) => `graph: ${issue.path.join('.')}: ${issue.message}`,
    );
  const graph = parsed.data;
  const errors: string[] = [];
  if (graph.trackKey !== inventory.trackKey)
    errors.push(
      `trackKey ${graph.trackKey} differs from inventory ${inventory.trackKey}`,
    );
  const expected = new Map(
    inventory.courses.map((course) => [course.courseKey, course]),
  );
  const seen = new Set<string>();
  for (const course of graph.courses) {
    if (seen.has(course.courseKey))
      errors.push(`${course.courseKey}: duplicate course`);
    seen.add(course.courseKey);
    const original = expected.get(course.courseKey);
    if (!original) errors.push(`${course.courseKey}: unknown course`);
    else {
      if (course.position !== original.position)
        errors.push(`${course.courseKey}: position differs from inventory`);
      if (course.sourceLabel !== original.sourceLabel)
        errors.push(`${course.courseKey}: sourceLabel differs from inventory`);
    }
  }
  for (const key of expected.keys())
    if (!seen.has(key)) errors.push(`${key}: missing course`);
  const pairs = new Set<string>();
  const dependencies = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const { courseKey, requiresCourseKey } = edge;
    if (!expected.has(courseKey) || !seen.has(courseKey))
      errors.push(`${courseKey}: unknown edge course`);
    if (!expected.has(requiresCourseKey) || !seen.has(requiresCourseKey))
      errors.push(`${requiresCourseKey}: unknown edge prerequisite`);
    const pair = `${courseKey} -> ${requiresCourseKey}`;
    if (pairs.has(pair)) errors.push(`${pair}: duplicate edge`);
    pairs.add(pair);
    if (courseKey === requiresCourseKey)
      errors.push(`${pair}: self-dependency`);
    dependencies.set(courseKey, [
      ...(dependencies.get(courseKey) ?? []),
      requiresCourseKey,
    ]);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string, path: string[]) => {
    if (visiting.has(key)) {
      errors.push(`cycle: ${[...path, key].join(' -> ')}`);
      return;
    }
    if (visited.has(key)) return;
    visiting.add(key);
    for (const prerequisite of dependencies.get(key) ?? [])
      visit(prerequisite, [...path, key]);
    visiting.delete(key);
    visited.add(key);
  };
  for (const key of seen) visit(key, []);
  return errors;
}
