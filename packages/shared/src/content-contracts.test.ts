import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contentItemKindSchema,
  contentItemSchema,
  contentKeySchema,
  contentVersionSchema,
  contentVersionStatusSchema,
  sourceLinkSchema,
  stageVersionSchema,
} from './index.js';

const link = {
  url: 'https://example.com/lesson',
  sourceName: 'Example source',
  retrievedOn: '2026-11-19',
  attributionNote: null,
};
const item = {
  id: '6b1f7e8a-1c0d-4d55-9a3c-2f1b0e9d7c11',
  itemKey: 'lesson.01',
  kind: 'lesson',
  position: 1,
  titleAr: 'الدرس الأول',
  titleEn: null,
  sources: [link],
};
const stage = {
  id: '0f7c2d4e-5b6a-4c3d-8e9f-1a2b3c4d5e6f',
  stageKey: 'html-basics',
  position: 1,
  titleAr: null,
  titleEn: 'HTML basics',
  items: [item],
};
const version = {
  id: '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
  trackKey: 'front-end',
  label: '2026-11',
  status: 'draft',
  sourceSnapshot: {
    snapshotOn: '2026-11-19',
    courseCount: null,
    lessonCount: 431,
    assignmentCount: 461,
  },
  publishedAt: null,
  archivedAt: null,
  stages: [stage],
};

test('content keys accept lowercase segments and reject other forms', () => {
  for (const key of [
    'html-basics',
    'lesson.01',
    'a',
    'a_b.c-d',
    'x'.repeat(100),
  ]) {
    assert.equal(contentKeySchema.safeParse(key).success, true, key);
  }
  for (const key of [
    'HTML',
    'a--b',
    '',
    'x'.repeat(101),
    'Bad Key',
    '-a',
    'a.',
    'درس',
  ]) {
    assert.equal(contentKeySchema.safeParse(key).success, false, key);
  }
});

test('status and kind accept only their enum values', () => {
  for (const status of ['draft', 'published', 'archived']) {
    assert.equal(contentVersionStatusSchema.safeParse(status).success, true);
  }
  assert.equal(contentVersionStatusSchema.safeParse('retired').success, false);
  for (const kind of ['lesson', 'assignment', 'project', 'resource']) {
    assert.equal(contentItemKindSchema.safeParse(kind).success, true);
  }
  assert.equal(contentItemKindSchema.safeParse('quiz').success, false);
});

test('source links require https, a YYYY-MM-DD date and bounded text', () => {
  assert.equal(sourceLinkSchema.safeParse(link).success, true);
  for (const change of [
    { url: 'http://example.com/lesson' },
    { url: 'javascript:alert(1)' },
    { url: `https://example.com/${'a'.repeat(2048)}` },
    { retrievedOn: '19-11-2026' },
    { retrievedOn: '2026-13-01' },
    { sourceName: '' },
    { sourceName: 'x'.repeat(201) },
    { attributionNote: 'x'.repeat(2001) },
  ]) {
    assert.equal(
      sourceLinkSchema.safeParse({ ...link, ...change }).success,
      false,
      JSON.stringify(change).slice(0, 80),
    );
  }
});

test('items and stages need at least one title of 1 to 300 characters', () => {
  assert.equal(contentItemSchema.safeParse(item).success, true);
  assert.equal(stageVersionSchema.safeParse(stage).success, true);
  for (const titles of [
    { titleAr: null, titleEn: null },
    { titleAr: '', titleEn: null },
    { titleAr: 'x'.repeat(301), titleEn: null },
  ]) {
    assert.equal(
      contentItemSchema.safeParse({ ...item, ...titles }).success,
      false,
    );
    assert.equal(
      stageVersionSchema.safeParse({ ...stage, ...titles }).success,
      false,
    );
  }
  for (const position of [0, -1, 1.5]) {
    assert.equal(
      contentItemSchema.safeParse({ ...item, position }).success,
      false,
    );
  }
});

test('versions accept null or non-negative integer counts', () => {
  assert.equal(contentVersionSchema.safeParse(version).success, true);
  for (const count of [-1, 1.5]) {
    assert.equal(
      contentVersionSchema.safeParse({
        ...version,
        sourceSnapshot: { ...version.sourceSnapshot, lessonCount: count },
      }).success,
      false,
      String(count),
    );
  }
  assert.equal(
    contentVersionSchema.safeParse({ ...version, label: '' }).success,
    false,
  );
});

test('version timestamps must match the status', () => {
  const at = '2026-11-20T10:00:00.000Z';
  for (const [status, publishedAt, archivedAt, valid] of [
    ['draft', null, null, true],
    ['draft', at, null, false],
    ['published', at, null, true],
    ['published', null, null, false],
    ['published', at, at, false],
    ['archived', at, at, true],
    ['archived', null, at, false],
  ] as const) {
    assert.equal(
      contentVersionSchema.safeParse({
        ...version,
        status,
        publishedAt,
        archivedAt,
      }).success,
      valid,
      `${status} ${publishedAt} ${archivedAt}`,
    );
  }
});
