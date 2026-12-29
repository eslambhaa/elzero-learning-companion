# Content inventory

`front-end-development.inventory.json` is a reviewed inventory of the Elzero Web School Front-End roadmap, kept as data. It is the input for a later import into the content registry; nothing is published to the database yet.

## What it holds

- The roadmap link, https://elzero.org/roadmaps/front-end-development, and the stated totals for its 8 courses: 8 courses, 501 lessons and 461 assignments. The lesson total is the 2026-11-21 roadmap figure (437) with the Reactjs course counted from its YouTube playlist (84 lessons instead of 20, see below).
- One row per course in source order (HTML, CSS, JavaScript, Command Line, Reactjs, Jest, TypeScript, SASS), with the roadmap's `main`/`extra` label, the stated counts and the course page link.
- Every course now has item-level entries. HTML has 37 lessons (linked to their elzero.org lesson pages) and 7 assignment groups, each with a lesson range and an elzero.org assignment page, plus the 32 numbered assignments those pages list. CSS has 88 lessons, 20 assignment groups and 74 numbered assignments in the same shape. JavaScript has 188 lessons, 25 assignment groups and 119 numbered assignments, also in the same shape. Command Line has 27 lessons, 5 assignment groups and 25 numbered assignments, in the same shape. Reactjs has 84 lessons, 2 assignment groups and 8 numbered assignments: lessons 1 to 20 in the same shape, and lessons 21 to 84 linked to their videos on the course's YouTube playlist. Jest has 20 lessons, 3 assignment groups and 18 numbered assignments, in the same shape. TypeScript has 38 lessons, 4 assignment groups and 26 numbered assignments, in the same shape. SASS has 19 lessons, 4 assignment groups and 24 numbered assignments, in the same shape.

## Where the data came from

The pages were retrieved on 2026-11-21 in a normal browser: the roadmap above, the HTML course page https://elzero.org/courses/html, its lesson pages, its assignment group pages under https://elzero.org/courses/html/assignments/, and the linked YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji. The CSS entries come from the same kind of pages: the course page https://elzero.org/courses/css, its lesson pages, its assignment group pages under https://elzero.org/courses/css/assignments/, and its YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAzjsz06gkzlSrlev53MGIKe. The JavaScript entries come from the course page https://elzero.org/courses/javascript-bootcamp, its lesson pages, its assignment group pages under https://elzero.org/courses/javascript-bootcamp/assignments/, and its YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAx3kiplQR_oeDqLDBUDYwVv. The Command Line entries come from the course page https://elzero.org/courses/command-line, its lesson pages and its assignment group pages under https://elzero.org/courses/command-line/assignments/. Its YouTube playlist link was not recorded, because the link in the snapshot looks incomplete. The Reactjs entries come from the course page https://elzero.org/courses/reactjs, its lesson pages and its assignment group pages under https://elzero.org/courses/reactjs/assignments/ (lessons 1 to 20 and the 8 assignments, 2026-11-21), and from Elzero Web School's YouTube playlist "Learn Reactjs", https://www.youtube.com/playlist?list=PLOORLoXkJA58 (all 84 lessons, read on 2026-12-23 from the link the owner sent). The Jest entries come from the course page https://elzero.org/courses/jest, its lesson pages, its assignment group pages under https://elzero.org/courses/jest/assignments/, and its YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAwSrfBPERTnCmWAbcMAwG9O. The TypeScript entries come from the course page https://elzero.org/courses/typescript, its lesson pages, its assignment group pages under https://elzero.org/courses/typescript/assignments/, and its YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAy532K9M_fjiAmrJ0gkCyLJ. The SASS entries come from the course page https://elzero.org/courses/sass, its lesson pages, its assignment group pages under https://elzero.org/courses/sass/assignments/, and its YouTube playlist https://www.youtube.com/playlist?list=PLDoPjvoNmBAzlpyFHOaB3b-eubmF0TAV2. The totals are a dated snapshot (`snapshotOn` 2026-11-21), not live values. They differ from the earlier 2026-11-19 PRD snapshot (431 lessons), because the Reactjs course stated 20 lessons instead of 14 on 2026-11-21. Since 2026-12-23 the lesson total is 501, not the roadmap's 437: the validator requires the snapshot totals to equal the sum of the course counts, and the Reactjs course now counts the playlist's 84 lessons. `snapshotOn` stays 2026-11-21 for every other figure.

The HTML course states 47 assignments, but its 7 assignment pages list 32. The inventory keeps what the pages show, leaves the stated count at 47, and the validator reports the difference as a gap, not an error.

The CSS course states 99 assignments, but its 20 assignment pages list 74. The data keeps 99 as the stated count, and the validator reports the difference as a gap.

The JavaScript course states 169 assignments, but its 25 assignment pages list 119. The data keeps 169 as the stated count, and the validator reports the difference as a gap.

The Command Line course states 40 assignments, but its 5 assignment pages list 25. The data keeps 40 as the stated count, and the validator reports the difference as a gap.

The Reactjs course has no count gap: it states 8 assignments and its 2 assignment pages list 8. Its lessons 11 to 20 had no section and no assignment group in the snapshot, so they are stored as lessons only.

The Jest course states 23 assignments, but its 3 assignment pages list 18. The data keeps 23 as the stated count, and the validator reports the difference as a gap.

The TypeScript course states 36 assignments, but its 4 assignment pages list 26 (a gap of 10). The data keeps 36 as the stated count, and the validator reports the difference as a gap.

The SASS course states 39 assignments, but its 4 assignment pages list 24 (a gap of 15). The data keeps 39 as the stated count, and the validator reports the difference as a gap.

## The Reactjs playlist (2026-12-23)

The owner sent the link to Elzero Web School's YouTube playlist "Learn Reactjs" (verified channel @ElzeroWebSchool, 84 videos). The inventory now holds all 84 lessons of the course:

- `reactjs.lesson-01` to `reactjs.lesson-20` keep their item keys, their elzero.org lesson links and their titles from the 2026-11-21 snapshot, because learners may already have progress on them. They match playlist videos 1 to 20 by meaning, in the same order (checked title by title on 2026-12-23).
- `reactjs.lesson-21` to `reactjs.lesson-84` follow the playlist order, after the last assignment. Each has one source, the official video on the playlist (`https://www.youtube.com/watch?v=<video id>&list=PLOORLoXkJA58`, source name YouTube, read 2026-12-23).
- Their titles are the playlist titles as shown, without the "تعلم Reactjs الدرس NN - " or "Learn Reactjs #NN - " prefix. Videos 21 to 60 have Arabic titles, kept in `titleAr` (`titleEn` is empty); videos 61 to 84 have English titles, kept in `titleEn` (`titleAr` is empty). The schema needs only one title, so the team wrote no translations. The source spelling is kept as shown.
- The course lists the playlist as a second source, as HTML and CSS do, and the lesson page embeds it by lesson number like the other courses (`apps/api/src/lesson-videos.ts`).
- The stated counts are 84 lessons, counted from the 2026-12-23 playlist, and 8 assignments. The playlist does not show assignments, so lessons 21 to 84 have no assignment group until the owner snapshots elzero.org's React assignment pages for them.

## What it does not hold

Titles, kinds, order and links only. There are no lesson or video text, transcripts, descriptions or thumbnails. Assignment titles are only the number the page shows ("Assignment 1").

## Status

This is an independent companion's snapshot that the owner reviews against the source. It is not an official Elzero Web School list.

## Checking it

```sh
pnpm --filter @elzero/shared test
```

The test reads this file and runs `validateContentInventory` from `@elzero/shared`. It expects no errors and exactly the known HTML, CSS, JavaScript, Command Line, Jest, TypeScript and SASS assignment gaps (Reactjs has none).

## Prerequisite audit

`front-end-development.prerequisites.json` is a version 1 audit keyed by the inventory. The inventory remains authoritative for source classification and display position. An edge `courseKey -> requiresCourseKey` proposes a **skill** relationship, not a course-completion gate. All committed edges are pending content review; there are no approved gates. A later content decision must explicitly approve and reference any course-completion requirement before activation. This file does not drive live availability or progress.

The [React prerequisite lesson](https://elzero.org/courses/reactjs/what-you-need-to-know-before-you-start) links to [slides](https://docs.google.com/presentation/d/1MUbzBkYBrd8JxWhafP-zvGJGuhKXIpEq48aVn1lWU0A/htmlpresent) listing HTML, CSS and JavaScript as main skills. The slides list TypeScript, Command Line and Git/GitHub as optional skills; these do not create edges. A stated skill does not establish that the corresponding course must be completed. Command Line's earlier display position and Extra classification do not make it a prerequisite for React.

For HTML, CSS, JavaScript, Command Line, Jest, TypeScript and SASS, the inventory provides course and lesson links, but this audit has not established a source statement sufficient for another prerequisite edge. Content review must inspect the relevant course material and resolve any missing or disputed relationships; absence of an edge is not proof that a skill is unnecessary. React's optional skills also need review before any alternative use. The source was inspected on 2026-11-21.

Run `pnpm --filter @elzero/shared test` to validate the committed graph against the inventory and exercise synthetic progress and gating examples. Those fixtures do not define production progress or required content.

## Draft HTML placement blueprint

The [HTML placement blueprint](html-placement.blueprint.json) is pending human review. It uses the committed B009 inventory for the `front-end` track, course `html`, snapshot date 2026-11-21. The inventory supplies the lesson references and attribution. The proposed learning outcomes and synthetic sample questions are original work from the independent companion.

| Skill key            | B009 lesson                                           |
| -------------------- | ----------------------------------------------------- |
| `heading-hierarchy`  | `html.lesson-07`, Headings And Use Cases              |
| `main-landmark`      | `html.lesson-19`, Semantic Elements                   |
| `label-form-control` | `html.lesson-24`, Form Part 1 – Input Types And Label |

The theory fixture covers heading hierarchy. The practical fixture covers the main landmark and an associated form label. The prompts and their grading data live in [database test fixtures](../packages/database/test/fixtures/html-placement.questions.json). Run `pnpm --filter @elzero/database test` to resolve the references against B009 and verify skill mappings and grading data in an isolated database. Migration 0006 creates the private bank empty. The pilot still needs human review, wider coverage and calibration before publication. This repository is public, so the questions meant for learners are written and reviewed outside it and never committed.
