# Rights and branding review (prep for the owner)

This is the team's preparation for the owner's rights decision (#42, part 42a). It lists everything the app shows that comes from Elzero Web School, what the repository stores, every place the name Elzero appears in the interface, the certificate wording and the YouTube embed terms the app relies on. **The legal decisions are the owner's**, alone or with a lawyer; nothing here is legal advice, and nothing in the app changes until he answers the questions at the end.

Inventory taken from the code on 2026-12-23 (branch `abdy/release`).

## What the app shows from Elzero Web School

| What                    | Where it comes from                                                                                                                            | Where it shows                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Course titles and order | `content/front-end-development.inventory.json` (8 courses of the Front-End roadmap, snapshot of 2026-11-21), published through `/admin`        | Home page, roadmap, stage pages, dashboard, progress                                                |
| Lesson titles and order | Same inventory (501 lessons), published content versions                                                                                       | Stage pages, lesson pages, search                                                                   |
| Assignment titles       | Same inventory: only the number the page shows ("Assignment 1") and the group's lesson range; no Elzero task text                              | Stage pages, `/assignments/[id]`, the review queue                                                  |
| Links                   | elzero.org course, lesson, assignment and roadmap pages, and YouTube playlist links, stored with each item                                     | "Open on Elzero Web School" links, the lesson footer, the assessment page                           |
| Lesson videos           | The official YouTube playlist of each course (`apps/api/src/lesson-videos.ts`), embedded by playlist position with YouTube's IFrame Player API | The lesson page's player (HTML, CSS, JavaScript, SASS, TypeScript, Jest, Reactjs; not Command Line) |
| Official quiz facts     | Reviewed facts on whether Elzero publishes a test for a stage (#83c); the app links to it and never copies questions                           | `/assessments/[id]`, the stage page                                                                 |

## What the repository stores

The repository and the database keep **course titles, lesson and assignment titles, their kind and order, and links** to elzero.org and to the official YouTube videos and playlists, as #9 and PRD §9.2 decided. They keep no lesson text, video, transcript, description, thumbnail, assignment brief or quiz question. Every Elzero item carries its source name, **Elzero Web School**, and the date it was read, and the interface credits Elzero Web School wherever it lists that material. The app describes itself as an **independent** learning companion, **not affiliated** with Elzero Web School. This is the line the team keeps until the owner decides otherwise.

**On-platform exercises.** For the assignments a learner can solve on the platform (the 32 HTML, 74 CSS, 119 JavaScript and 8 Reactjs assignments of the inventory), the repository keeps **our own exercise text**, in English and Arabic, with starter code and the browser check criteria (`packages/shared/src/assignment-tasks.ts`, `packages/shared/src/html-assignment-checks.ts`, `packages/shared/src/css-assignments.ts`, `packages/shared/src/js-assignments.ts`, `packages/shared/src/react-assignments.ts`). Each exercise is written by Elzero Learning Companion from the group and lesson titles of the inventory only; nobody opened, copied or paraphrased Elzero's assignment pages. Our exercise for an assignment slot is therefore not the same as Elzero's "Assignment N". The assignment page labels it "Exercise written by Elzero Learning Companion. It is not Elzero's text." and keeps the link to the original assignment on elzero.org. The reference solutions are test fixtures and are not shipped.

**Placement questions.** The placement test uses **our own questions and practical tasks**, in Arabic and English, with our own grading criteria. Each one is tied to a lesson and an assignment group of the inventory, by their number and title only. On 2026-12-29 the owner asked that they relate to Elzero's official assignments; elzero.org does not allow automated reading of its assignment pages, so none was read, and no text, example, data or page design was copied, translated or paraphrased from them. A question therefore names a lesson and a group, never "Elzero's Assignment N". The pictures in the CSS and JavaScript questions are drawn from our own small examples; none shows an Elzero page or design. The questions are not in this public repository (see `docs/architecture.md`); the owner reviews them in a private document.

## Where the name Elzero appears

Found by reading every string, template and JSX text under `apps/web/app/` (the same scan the test below runs).

- **The product name**: "Elzero Learning Companion" in page titles (`achievements`, `profile`, `settings`, `roadmap/[stage]`, `certificates/verify`, `certificates/share/[code]`, `page-content.tsx`), the shell brand (`shell.tsx`) and the certificate document.
- **As the source of material**: "Elzero Web School" / "أكاديمية الزيرو" on the home page (`page.tsx`: the hero, "Source: Elzero Web School, November 21, 2026.", "Official Elzero roadmap"), the roadmap (`roadmap/roadmap-copy.ts`, `roadmap/stage-catalog.ts`), the stage page (`roadmap/[stage]/stage-view.tsx`: "Lessons (source: Elzero)", "Open on Elzero Web School", "Official Elzero test"), the lesson page (`learn/[lesson]/lesson-view.tsx`: "on Elzero Web School", "Open the lesson on elzero.org"), the assessment page (`assessments/[id]/assessment-copy.ts`: "Elzero's official test", "From Elzero Web School · external source"), the review queue (`admin/reviews-copy.ts`: "Read the task on Elzero Web School") and progress (`progress/progress-copy.ts`: "Elzero scores and GitHub links are never verified automatically.").
- **The independence line**: `content.ts` (the footer), `page.tsx`, `community/community-text.ts`, `login/page.tsx` ("Independent and unofficial"), `assessments/[id]/assessment-copy.ts` ("This platform is independent and not run by Elzero Web School.").
- **Not shown to people**: `elzero-*` cookie, storage and message names (`elzero-locale`, `elzero-theme`, `elzero-code-draft:` and the like) and package names (`@elzero/*`).

## What the app says about itself

No string claims official, endorsed, accredited, partnered, affiliated or issued-by status for the app or its certificate. `apps/web/app/official-claims.test.ts` enforces this on every string under `apps/web/app/` and on the certificate sentences: it runs the inventory's official-claim check (`claimsOfficialStatus` in `packages/shared/src/content-inventory.ts`), which now also catches a claim of affiliation, partnership or issuance that names Elzero unless the same clause denies it.

The word "official" is allowed only for Elzero's own material: "the official link(s)", "official source", "official test", "Official YouTube player", "Official Elzero roadmap" and "Official Elzero test", and their Arabic forms (الرابط الرسمي، الروابط الرسمية، المصدر الرسمي، الاختبار الرسمي، اختبار الزيرو الرسمي، مشغل YouTube الرسمي، فيديو الدرس الرسمي). On the admin screens "معتمد/معتمدة" means a rubric or draft that was approved in the review workflow. A new phrase needs a line in that test and in this list.

## Certificate wording

The Full Track certificate is issued by Elzero Learning Companion, never by Elzero Web School. Every certificate surface (the learner page, the printed document, the verify page and the shared link) shows the PRD §22.3 sentences from `packages/shared/src/certificates.ts`:

- English: "Unofficial completion certificate, not issued by Elzero Web School."
- Arabic: "شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو"

The document says "Issued by Elzero Learning Companion for completing the Front-End Full Track." and shows the app's own mark, never an Elzero Web School logo. The spec's suggested wording, "independent companion, not issued by Elzero Web School", is close to this; choosing the final wording is question 5 below.

## YouTube embeds

The lesson page embeds the course's official playlist at the lesson's position with YouTube's IFrame Player API (`https://www.youtube.com/iframe_api`), from YouTube's own domain, with YouTube's own controls and branding; nothing is downloaded, cached, re-hosted, cut or overlaid. If the player fails, the page shows the official links instead. What the app relies on:

- YouTube's Terms of Service and the YouTube API Services Terms of Service (with their Developer Policies) allow embedding a video through the embedded player when the uploader has not turned embedding off. The app does not check each video's embed setting ahead of time; a video that refuses embedding shows the unavailable state with the links.
- The YouTube embed sets YouTube's own cookies on the lesson page (the privacy notice must say so; `www.youtube-nocookie.com` is a possible change).
- Command Line has no embedded video until its playlist ID is confirmed. Reactjs plays Elzero Web School's "Learn Reactjs" playlist (84 videos), which the owner sent on 2026-12-23.

The team read these terms from memory of their usual content, not a fresh copy: the owner (or a lawyer) should read the current versions before a public launch.

## Course icons

The course icons in `apps/web/public/design/` (`html.svg`, `css.svg`, `javascript.svg`, `react.svg`, `extra1.svg` to `extra4.svg` and their `login-*` variants) came in with the project's design hand-off, which asks for a "custom soft-rounded SVG course icon" per course (`docs/design/agent-handoff.md`). The four main ones draw the usual technology shapes (the HTML and CSS shields, a JavaScript mark, the React atom); the four extra ones are plain shapes. None is Elzero Web School artwork and no Elzero logo is used anywhere. The repository does not record whether the icons were drawn for the project or adapted from another source, and technology marks belong to their own owners (for example, the React logo to Meta). The Google and GitHub icons on the sign-in buttons follow each provider's brand rules for sign-in buttons.

## Open questions for the owner

Each is a decision for the owner (with a lawyer if he wants one). Until he answers, the app stays as described above and the staging URL stays private.

1. **Product name**: may the app be called "Elzero Learning Companion", with the name Elzero in it, or should it change before a public launch?
2. **Permission**: should he ask Elzero Web School for permission (or tell them) before launch, for the name, the course and lesson titles, the order and the links? If he asks, what does he want in writing?
3. **Titles and order**: is showing Elzero's course, lesson and assignment titles and their order (titles, kind, order and links only) acceptable as it is?
4. **YouTube embedding**: is embedding the official playlists through YouTube's player acceptable, or should lessons link out only? Should the embed move to `youtube-nocookie.com`?
5. **Certificate wording**: keep the current sentences ("Unofficial completion certificate, not issued by Elzero Web School."), or use the spec's "independent companion, not issued by Elzero Web School"? Keep the name "certificate" at all?
6. **Course icons**: may the generic technology icons stay, given that their marks belong to other owners?
7. **"Official" for Elzero's material**: may the interface keep calling Elzero's links, videos and tests "official" (the accepted phrases above), or should it say "original" or "Elzero's" instead?
8. **On-platform exercises**: is "our own exercise per assignment slot, with a link to the original" acceptable, or should the team get Elzero Web School's permission to use their assignment text so that the checks test Elzero's own task?
9. **Independence line**: is "An independent learning companion, not affiliated with Elzero Web School." enough on every page (it is in the footer), or should it also be on the lesson and certificate pages?
