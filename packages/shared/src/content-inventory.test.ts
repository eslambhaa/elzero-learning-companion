import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CERTIFICATE_UNOFFICIAL_AR,
  CERTIFICATE_UNOFFICIAL_EN,
  claimsOfficialStatus,
  contentInventorySchema,
  officialClaimPatterns,
  validateContentInventory,
  type InventoryGap,
} from './index.js';

// The HTML course page states 47 assignments, but its 7 linked assignment
// pages list 32. The CSS course page states 99, but its 20 linked assignment
// pages list 74. The JavaScript course page states 169, but its 25 linked
// assignment pages list 119. The Command Line course page states 40, but its 5
// assignment pages list 25. The Reactjs course page states 8 and its 2 assignment
// pages list 8, so it has no gap. The Jest course page states 23, but its 3
// assignment pages list 18. The TypeScript course page states 36, but its 4 assignment
// pages list 26. The SASS course page states 39, but its 4 assignment pages list
// 24 (sources retrieved 2026-11-21).
const expectedGaps: InventoryGap[] = [
  { courseKey: 'html', kind: 'assignment', expected: 47, found: 32 },
  { courseKey: 'css', kind: 'assignment', expected: 99, found: 74 },
  { courseKey: 'javascript', kind: 'assignment', expected: 169, found: 119 },
  { courseKey: 'command-line', kind: 'assignment', expected: 40, found: 25 },
  { courseKey: 'jest', kind: 'assignment', expected: 23, found: 18 },
  { courseKey: 'typescript', kind: 'assignment', expected: 36, found: 26 },
  { courseKey: 'sass', kind: 'assignment', expected: 39, found: 24 },
];

const file = new URL(
  '../../../content/front-end-development.inventory.json',
  import.meta.url,
);

const link = (url = 'https://elzero.org/courses/html') => ({
  url,
  sourceName: 'Elzero Web School',
  retrievedOn: '2026-11-21',
  attributionNote: null,
});
const fixture = () => ({
  schemaVersion: 1,
  trackKey: 'front-end',
  roadmap: link('https://elzero.org/roadmaps/front-end-development'),
  snapshot: {
    snapshotOn: '2026-11-21',
    courseCount: 2,
    lessonCount: 3,
    assignmentCount: 2,
  },
  courses: [
    {
      courseKey: 'html',
      position: 1,
      titleEn: 'HTML',
      sourceLabel: 'main',
      lessonCount: 2,
      assignmentCount: 1,
      sources: [link()],
      assignmentGroups: [
        {
          groupKey: 'html.assignments-01-02',
          position: 1,
          firstLesson: 1,
          lastLesson: 2,
          titleEn: 'Basics',
          titleAr: null,
          sources: [link('https://elzero.org/courses/html/assignments/basics')],
        },
      ],
      items: [
        {
          itemKey: 'html.lesson-01',
          kind: 'lesson',
          position: 1,
          titleEn: 'One',
          titleAr: null,
          sources: [link()],
        },
        {
          itemKey: 'html.lesson-02',
          kind: 'lesson',
          position: 2,
          titleEn: 'Two',
          titleAr: null,
          sources: [link()],
        },
        {
          itemKey: 'html.assignment-01',
          kind: 'assignment',
          position: 3,
          titleEn: 'Assignment 1',
          titleAr: null,
          sources: [link()],
          assignmentGroupKey: 'html.assignments-01-02',
        },
      ],
    },
    {
      courseKey: 'css',
      position: 2,
      titleEn: 'CSS',
      sourceLabel: 'main',
      lessonCount: 1,
      assignmentCount: 1,
      sources: [link('https://elzero.org/courses/css')],
      assignmentGroups: null,
      items: null,
    },
  ],
});
type Fixture = ReturnType<typeof fixture>;
const errorsFor = (change: (data: Fixture) => void) => {
  const data = fixture();
  change(data);
  return validateContentInventory(data).errors;
};
const items = (data: Fixture) => data.courses[0]!.items!;

test('the committed inventory file is valid and has the expected gaps', () => {
  const result = validateContentInventory(
    JSON.parse(readFileSync(file, 'utf8')),
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.gaps, expectedGaps);
});

test('the committed CSS course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: { firstLesson: number; lastLesson: number }[];
      items: { kind: string }[];
    }[];
  };
  const css = data.courses.find((course) => course.courseKey === 'css')!;
  assert.equal(css.items.filter((i) => i.kind === 'lesson').length, 88);
  assert.equal(css.items.filter((i) => i.kind === 'assignment').length, 74);
  assert.equal(css.assignmentGroups.length, 20);
  const first = css.assignmentGroups[0]!;
  const last = css.assignmentGroups[19]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 4]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [86, 88]);
});

test('the committed JavaScript course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: { firstLesson: number; lastLesson: number }[];
      items: { kind: string }[];
    }[];
  };
  const js = data.courses.find((course) => course.courseKey === 'javascript')!;
  assert.equal(js.items.filter((i) => i.kind === 'lesson').length, 188);
  assert.equal(js.items.filter((i) => i.kind === 'assignment').length, 119);
  assert.equal(js.assignmentGroups.length, 25);
  const first = js.assignmentGroups[0]!;
  const last = js.assignmentGroups[24]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 9]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [179, 188]);
});

test('the committed Command Line course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: { firstLesson: number; lastLesson: number }[];
      items: { kind: string }[];
    }[];
  };
  const cl = data.courses.find(
    (course) => course.courseKey === 'command-line',
  )!;
  assert.equal(cl.items.filter((i) => i.kind === 'lesson').length, 27);
  assert.equal(cl.items.filter((i) => i.kind === 'assignment').length, 25);
  assert.equal(cl.assignmentGroups.length, 5);
  const first = cl.assignmentGroups[0]!;
  const last = cl.assignmentGroups[4]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 8]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [23, 27]);
});

test('the committed Reactjs course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      lessonCount: number;
      assignmentCount: number;
      assignmentGroups: { firstLesson: number; lastLesson: number }[];
      items: { kind: string; itemKey: string }[];
    }[];
  };
  const re = data.courses.find((course) => course.courseKey === 'reactjs')!;
  // 84 lessons from the official playlist (2026-12-23); the 8 assignments
  // and 2 groups are the 2026-11-21 elzero.org snapshot.
  assert.equal(re.lessonCount, 84);
  assert.equal(re.assignmentCount, 8);
  assert.equal(re.items.filter((i) => i.kind === 'lesson').length, 84);
  assert.equal(re.items.filter((i) => i.kind === 'assignment').length, 8);
  assert.equal(re.assignmentGroups.length, 2);
  const first = re.assignmentGroups[0]!;
  const last = re.assignmentGroups[1]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 6]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [7, 10]);
  for (let order = 11; order <= 84; order += 1) {
    assert.ok(
      re.assignmentGroups.every(
        (g) => order < g.firstLesson || order > g.lastLesson,
      ),
    );
  }
});

// #41: the Reactjs course from Elzero Web School's YouTube playlist "Learn
// Reactjs" (PLOORLoXkJA58, 84 videos, read 2026-12-23). Lessons 1-20 keep
// their elzero.org links; 21-84 link the official video on that playlist.
test('the committed Reactjs course follows the official playlist', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      sources: { url: string; sourceName: string; retrievedOn: string }[];
      items: (Record<string, unknown> & {
        itemKey: string;
        kind: string;
        position: number;
        titleAr: string | null;
        titleEn: string | null;
        sources: { url: string; sourceName: string; retrievedOn: string }[];
      })[];
    }[];
  };
  const re = data.courses.find((course) => course.courseKey === 'reactjs')!;
  const playlist = 'https://www.youtube.com/playlist?list=PLOORLoXkJA58';
  assert.deepEqual(
    re.sources.map((source) => [
      source.url,
      source.sourceName,
      source.retrievedOn,
    ]),
    [
      ['https://elzero.org/courses/reactjs', 'Elzero Web School', '2026-11-21'],
      [playlist, 'YouTube', '2026-12-23'],
    ],
  );
  // Lessons in position order are reactjs.lesson-01..84.
  const lessons = re.items
    .filter((item) => item.kind === 'lesson')
    .sort((a, b) => a.position - b.position);
  assert.deepEqual(
    lessons.map((item) => item.itemKey),
    Array.from(
      { length: 84 },
      (_, index) => `reactjs.lesson-${String(index + 1).padStart(2, '0')}`,
    ),
  );
  // Lessons 21-84 come after lesson 20 and every assignment, in playlist
  // order.
  const lastAssignment = Math.max(
    ...re.items
      .filter((item) => item.kind === 'assignment')
      .map((item) => item.position),
  );
  const lesson20 = lessons[19]!.position;
  assert.equal(
    Math.max(...re.items.map((item) => item.position)),
    lesson20 + 64,
  );
  const videoIds = new Set<string>();
  for (const [index, item] of lessons.slice(20).entries()) {
    assert.ok(item.position > lastAssignment, item.itemKey);
    assert.equal(item.position, lesson20 + index + 1, item.itemKey);
    assert.equal(item.sources.length, 1, item.itemKey);
    const [source] = item.sources;
    assert.equal(source!.sourceName, 'YouTube', item.itemKey);
    assert.equal(source!.retrievedOn, '2026-12-23', item.itemKey);
    const match =
      /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})&list=PLOORLoXkJA58$/.exec(
        source!.url,
      );
    assert.ok(match, `${item.itemKey}: ${source!.url}`);
    assert.ok(!videoIds.has(match[1]!), `${item.itemKey}: repeated video`);
    videoIds.add(match[1]!);
    // One title, without the playlist's "Learn Reactjs" prefix.
    assert.ok(item.titleAr !== null || item.titleEn !== null, item.itemKey);
    for (const title of [item.titleAr, item.titleEn])
      assert.ok(
        title === null || !/Reactjs (?:#|الدرس)\s*\d/.test(title),
        `${item.itemKey}: ${title}`,
      );
  }
  assert.equal(videoIds.size, 64);
  // Lessons 1-20 keep their elzero.org lesson pages.
  for (const item of lessons.slice(0, 20))
    assert.match(
      item.sources[0]!.url,
      /^https:\/\/elzero\.org\/courses\/reactjs\//,
      item.itemKey,
    );
  // Titles, kinds, order and links only: no description-like fields.
  const allowed = new Set([
    'itemKey',
    'kind',
    'position',
    'titleAr',
    'titleEn',
    'sources',
    'assignmentGroupKey',
  ]);
  const allowedSource = new Set([
    'url',
    'sourceName',
    'retrievedOn',
    'attributionNote',
  ]);
  for (const item of re.items) {
    assert.deepEqual(
      Object.keys(item).filter((key) => !allowed.has(key)),
      [],
      item.itemKey,
    );
    for (const source of item.sources) {
      assert.deepEqual(
        Object.keys(source).filter((key) => !allowedSource.has(key)),
        [],
        item.itemKey,
      );
      assert.equal(
        (source as { attributionNote?: unknown }).attributionNote,
        null,
        item.itemKey,
      );
    }
  }
});

test('a valid fixture passes and a course with null items has no gaps', () => {
  assert.deepEqual(validateContentInventory(fixture()), {
    errors: [],
    gaps: [],
  });
  assert.equal(contentInventorySchema.safeParse(fixture()).success, true);
});

test('rejects data that does not match the schema', () => {
  const errors = errorsFor((data) => {
    items(data)[0]!.titleEn = '';
  });
  assert.ok(errors.some((error) => error.startsWith('html.lesson-01:')));
  assert.ok(validateContentInventory(null).errors.length > 0);
});

test('rejects duplicate keys', () => {
  assert.ok(
    errorsFor((data) => {
      items(data)[1]!.itemKey = 'html.lesson-01';
    }).some((error) => error === 'html.lesson-01: duplicate key'),
  );
  assert.ok(
    errorsFor((data) => {
      data.courses[1]!.courseKey = 'html';
    }).some((error) => error === 'html: duplicate key'),
  );
  assert.ok(
    errorsFor((data) => {
      data.courses[0]!.assignmentGroups![0]!.groupKey = 'html.lesson-01';
    }).some((error) => error === 'html.lesson-01: duplicate key'),
  );
});

test('rejects duplicate positions', () => {
  assert.ok(
    errorsFor((data) => {
      items(data)[1]!.position = 1;
    }).some((error) => error.includes('html items: duplicate position 1')),
  );
  assert.ok(
    errorsFor((data) => {
      data.courses[1]!.position = 1;
    }).some((error) => error.includes('courses: duplicate position 1')),
  );
  assert.ok(
    errorsFor((data) => {
      const groups = data.courses[0]!.assignmentGroups!;
      groups.push({
        ...groups[0]!,
        groupKey: 'html.assignments-01-02-b',
      });
    }).some((error) => error.includes('html groups: duplicate position 1')),
  );
});

test('rejects missing sources and an invalid retrievedOn', () => {
  assert.ok(
    errorsFor((data) => {
      items(data)[0]!.sources = [];
    }).some((error) => error.startsWith('html.lesson-01:')),
  );
  assert.ok(
    errorsFor((data) => {
      items(data)[0]!.sources[0]!.retrievedOn = '2026-13-45';
    }).some((error) => error.startsWith('html.lesson-01:')),
  );
});

test('rejects source hosts that are not allowed, including lookalikes', () => {
  for (const url of [
    'https://example.com/a',
    'https://elzero.org.example.com/a',
    'https://notelzero.org/a',
  ]) {
    assert.ok(
      errorsFor((data) => {
        items(data)[0]!.sources[0]!.url = url;
      }).some((error) => error.startsWith('html.lesson-01: source host')),
      url,
    );
  }
  assert.deepEqual(
    errorsFor((data) => {
      items(data)[0]!.sources[0]!.url = 'https://youtu.be/abc';
    }),
    [],
  );
});

test('rejects a dangling assignmentGroupKey', () => {
  assert.ok(
    errorsFor((data) => {
      items(data)[2]!.assignmentGroupKey = 'html.assignments-09-09';
    }).some((error) =>
      error.includes('html.assignment-01: assignmentGroupKey'),
    ),
  );
});

test('rejects course and total count mismatches', () => {
  assert.ok(
    errorsFor((data) => {
      data.snapshot.courseCount = 3;
    }).some((error) => error.includes('courseCount')),
  );
  assert.ok(
    errorsFor((data) => {
      data.snapshot.lessonCount = 9;
    }).some((error) => error.includes('lessonCount')),
  );
  assert.ok(
    errorsFor((data) => {
      data.snapshot.assignmentCount = 9;
    }).some((error) => error.includes('assignmentCount')),
  );
});

test('rejects official-claim wording in English and Arabic', () => {
  for (const text of [
    'Official HTML course',
    'officially listed',
    'Endorsed by someone',
    'Certified by a body',
    'Verified by Elzero',
    'Accredited path',
    'قائمة رسمية',
    'درس رسمي',
    'رسميًا',
    'مسار معتمد',
  ]) {
    assert.ok(
      errorsFor((data) => {
        items(data)[0]!.titleEn = text;
      }).some((error) => error.includes('official or endorsed')),
      text,
    );
  }
});

// #42 42a: the same wording check, shared with the web copy test
// (apps/web/app/official-claims.test.ts), also catches a claim of
// affiliation, partnership or issuance, unless the same clause denies it.
test('#42 42a: rejects affiliation, partnership and issuance claims in English and Arabic', () => {
  for (const text of [
    'Affiliated with Elzero Web School',
    'An Elzero Web School partner',
    'Built in partnership with Elzero',
    'Issued by Elzero Web School',
    'تابع لأكاديمية الزيرو',
    'شهادة صادرة من أكاديمية الزيرو',
    'شريك أكاديمية الزيرو',
    'بالشراكة مع الزيرو',
  ]) {
    assert.equal(claimsOfficialStatus(text), true, text);
    assert.ok(
      errorsFor((data) => {
        items(data)[0]!.titleEn = text;
      }).some((error) => error.includes('official or endorsed')),
      text,
    );
  }
});

test('#42 42a: a clause that denies the claim passes, a denial in another clause does not', () => {
  for (const text of [
    CERTIFICATE_UNOFFICIAL_EN,
    CERTIFICATE_UNOFFICIAL_AR,
    'An independent learning companion, not affiliated with Elzero Web School.',
    'Independent and unofficial companion. Not affiliated with or issued by Elzero Web School.',
    'رفيق تعلم مستقل، غير تابع لأكاديمية الزيرو.',
    'رفيق تعلم مستقل وغير رسمي، غير تابع لأكاديمية الزيرو ولا صادر عنها.',
    'هذه المنصة مستقلة وغير تابعة لأكاديمية الزيرو.',
    'Source: Elzero Web School, November 21, 2026.',
  ])
    assert.equal(claimsOfficialStatus(text), false, text);
  for (const text of [
    'Not a course. Affiliated with Elzero Web School.',
    'Not free, issued by Elzero Web School',
    'غير مجاني، تابع لأكاديمية الزيرو',
  ])
    assert.equal(claimsOfficialStatus(text), true, text);
});

test('#42 42a: the official-claim patterns are the ones the inventory check uses', () => {
  assert.ok(officialClaimPatterns.length >= 6);
  for (const pattern of officialClaimPatterns)
    assert.equal(pattern.global, false, `${pattern}: no global flag`);
  assert.equal(claimsOfficialStatus('Official HTML course'), true);
  assert.equal(claimsOfficialStatus('مسار معتمد'), true);
  assert.equal(claimsOfficialStatus('HTML'), false);
});

test('reports a gap for items that differ from the course counts', () => {
  const data = fixture();
  data.courses[0]!.lessonCount = 5;
  data.snapshot.lessonCount = 6;
  assert.deepEqual(validateContentInventory(data), {
    errors: [],
    gaps: [{ courseKey: 'html', kind: 'lesson', expected: 5, found: 2 }],
  });
});

test('the committed Jest course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: {
        groupKey: string;
        firstLesson: number;
        lastLesson: number;
      }[];
      items: { kind: string; assignmentGroupKey?: string }[];
    }[];
  };
  const jest = data.courses.find((course) => course.courseKey === 'jest')!;
  assert.equal(jest.items.filter((i) => i.kind === 'lesson').length, 20);
  assert.equal(jest.items.filter((i) => i.kind === 'assignment').length, 18);
  assert.equal(jest.assignmentGroups.length, 3);
  const first = jest.assignmentGroups[0]!;
  const last = jest.assignmentGroups[2]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 10]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [16, 20]);
  assert.deepEqual(
    jest.assignmentGroups.map(
      (g) =>
        jest.items.filter((i) => i.assignmentGroupKey === g.groupKey).length,
    ),
    [8, 6, 4],
  );
});

test('the committed TypeScript course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: {
        groupKey: string;
        firstLesson: number;
        lastLesson: number;
      }[];
      items: { kind: string; assignmentGroupKey?: string }[];
    }[];
  };
  const typescript = data.courses.find(
    (course) => course.courseKey === 'typescript',
  )!;
  assert.equal(typescript.items.filter((i) => i.kind === 'lesson').length, 38);
  assert.equal(
    typescript.items.filter((i) => i.kind === 'assignment').length,
    26,
  );
  assert.equal(typescript.assignmentGroups.length, 4);
  const first = typescript.assignmentGroups[0]!;
  const last = typescript.assignmentGroups[3]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 11]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [32, 38]);
  assert.deepEqual(
    typescript.assignmentGroups.map(
      (g) =>
        typescript.items.filter((i) => i.assignmentGroupKey === g.groupKey)
          .length,
    ),
    [8, 8, 7, 3],
  );
});

test('the committed SASS course has its pinned item counts', () => {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    courses: {
      courseKey: string;
      assignmentGroups: {
        groupKey: string;
        firstLesson: number;
        lastLesson: number;
      }[];
      items: { kind: string; assignmentGroupKey?: string }[];
    }[];
  };
  const sass = data.courses.find((course) => course.courseKey === 'sass')!;
  assert.equal(sass.items.filter((i) => i.kind === 'lesson').length, 19);
  assert.equal(sass.items.filter((i) => i.kind === 'assignment').length, 24);
  assert.equal(sass.assignmentGroups.length, 4);
  const first = sass.assignmentGroups[0]!;
  const last = sass.assignmentGroups[3]!;
  assert.deepEqual([first.firstLesson, first.lastLesson], [1, 6]);
  assert.deepEqual([last.firstLesson, last.lastLesson], [16, 19]);
  assert.deepEqual(
    sass.assignmentGroups.map(
      (g) =>
        sass.items.filter((i) => i.assignmentGroupKey === g.groupKey).length,
    ),
    [10, 5, 7, 2],
  );
});
