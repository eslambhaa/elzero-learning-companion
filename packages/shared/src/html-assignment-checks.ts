// Browser check criteria of the HTML course's on-platform exercises (phase 1
// of "solve the assignments on the platform"). One definition per HTML
// assignment slot of the content inventory, in lesson order. The exercise
// each one checks is our own, written by Elzero Learning Companion from the
// group and lesson titles only (#9 rights rule): it is not Elzero's
// assignment text. The task text and the starter code are in
// assignment-tasks.ts; the reference solutions are test fixtures only
// (apps/web/test-fixtures), never shipped. Pending the owner's content
// review, like the #109 and #125 definitions.
//
// Plain data: assignment-checks.ts parses it into the committed catalog,
// which checks every kind, the one-id-one-criterion rule and the format.
// Every id starts with html-NN- (the assignment number), so no id is shared.
// Every definition also ends with html-NN-tags-closed (at the end of the file).

import { arabicText } from './exercise-text.js';

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type RawCheckDefinition = {
  assignmentKey: string;
  criteria: RawCriterion[];
};

const c = (id: string, en: string, ar: string, check: Raw): RawCriterion => ({
  id,
  en,
  ar: arabicText(ar),
  check,
});
const count = (tag: string, min?: number, max?: number, within?: string) => ({
  kind: 'element-count',
  tag,
  ...(min !== undefined && { min }),
  ...(max !== undefined && { max }),
  ...(within !== undefined && { within }),
});
const text = (tag: string) => ({ kind: 'element-text', tag });
const has = (tag: string, attribute: string, nonEmpty = true) => ({
  kind: 'attribute',
  tag,
  attribute,
  every: false,
  nonEmpty,
});
const every = (tag: string, attribute: string, nonEmpty = true) => ({
  kind: 'attribute',
  tag,
  attribute,
  every: true,
  nonEmpty,
});
const value = (tag: string, attribute: string, v: string, min?: number) => ({
  kind: 'attribute-value',
  tag,
  attribute,
  value: v,
  ...(min !== undefined && { min }),
});
const inputType = (type: string, min?: number) =>
  value('input', 'type', type, min);
const key = (n: number) => `html.assignment-${String(n).padStart(2, '0')}`;

const definitions: RawCheckDefinition[] = [
  // Group 1, lessons 1–5: Elements And Comments.
  {
    assignmentKey: key(1),
    criteria: [
      c(
        'html-01-title',
        'The head has a page title with text',
        'في الـ «head» يوجد «title» فيه نص',
        {
          kind: 'element-text',
          tag: 'title',
          match: 'first',
        },
      ),
      c(
        'html-01-one-h1',
        'The page has exactly one h1 heading',
        'في الصفحة «h1» واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-01-paragraph',
        'A paragraph (p) has text',
        'توجد فقرة («p») فيها نص',
        text('p'),
      ),
    ],
  },
  {
    assignmentKey: key(2),
    criteria: [
      c(
        'html-02-title',
        'The head has a page title with text',
        'في الـ «head» يوجد «title» فيه نص',
        {
          kind: 'element-text',
          tag: 'title',
          match: 'first',
        },
      ),
      c(
        'html-02-two-paragraphs',
        'The body has at least two paragraphs',
        'في الصفحة فقرتان («p») على الأقل',
        count('p', 2),
      ),
      c(
        'html-02-nested-b',
        'A b element is nested inside a paragraph',
        'يوجد «b» داخل فقرة («p»)',
        count('b', 1, undefined, 'p'),
      ),
    ],
  },
  {
    assignmentKey: key(3),
    criteria: [
      c(
        'html-03-two-comments',
        'The page has at least two HTML comments',
        'في الصفحة اثنان على الأقل من الـ HTML comments',
        {
          kind: 'comment-count',
          min: 2,
        },
      ),
      c(
        'html-03-h1',
        'The page has an h1 heading',
        'في الصفحة «h1»',
        count('h1', 1),
      ),
      c(
        'html-03-paragraph',
        'A paragraph (p) has text',
        'توجد فقرة («p») فيها نص',
        text('p'),
      ),
    ],
  },
  {
    assignmentKey: key(4),
    criteria: [
      c(
        'html-04-two-paragraphs',
        'Exactly two paragraphs are shown',
        'تظهر في الصفحة فقرتان («p») فقط',
        count('p', 2, 2),
      ),
      c(
        'html-04-comment',
        'The page has at least one HTML comment',
        'في الصفحة HTML comment واحد على الأقل',
        {
          kind: 'comment-count',
          min: 1,
        },
      ),
    ],
  },
  // Group 2, lessons 6–10: Heading And Attributes.
  {
    assignmentKey: key(5),
    criteria: [
      c(
        'html-05-one-h1',
        'The page has exactly one h1 heading',
        'في الصفحة «h1» واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-05-h2',
        'The page has at least two h2 headings',
        'في الصفحة اثنان على الأقل من نوع «h2»',
        count('h2', 2),
      ),
      c(
        'html-05-h3',
        'The page has at least one h3 heading',
        'في الصفحة «h3» واحد على الأقل',
        count('h3', 1),
      ),
    ],
  },
  {
    assignmentKey: key(6),
    criteria: [
      c(
        'html-06-h1',
        'The page has an h1 heading',
        'في الصفحة «h1»',
        count('h1', 1),
      ),
      c(
        'html-06-h2',
        'The page has an h2 heading',
        'في الصفحة «h2»',
        count('h2', 1),
      ),
      c(
        'html-06-h3',
        'The page has an h3 heading',
        'في الصفحة «h3»',
        count('h3', 1),
      ),
      c(
        'html-06-h4',
        'The page has an h4 heading',
        'في الصفحة «h4»',
        count('h4', 1),
      ),
      c(
        'html-06-h5',
        'The page has an h5 heading',
        'في الصفحة «h5»',
        count('h5', 1),
      ),
      c(
        'html-06-h6',
        'The page has an h6 heading',
        'في الصفحة «h6»',
        count('h6', 1),
      ),
    ],
  },
  {
    assignmentKey: key(7),
    criteria: [
      c(
        'html-07-h2',
        'The page has an h2 heading',
        'في الصفحة «h2»',
        count('h2', 1),
      ),
      c(
        'html-07-three-paragraphs',
        'The page has at least three paragraphs',
        'في الصفحة ثلاث فقرات («p») على الأقل',
        count('p', 3),
      ),
      c(
        'html-07-paragraph-text',
        'A paragraph (p) has text',
        'توجد فقرة («p») فيها نص',
        text('p'),
      ),
    ],
  },
  {
    assignmentKey: key(8),
    criteria: [
      c(
        'html-08-lang-ar',
        'The html element has lang="ar"',
        'الـ element «html» له «lang="ar"»',
        value('html', 'lang', 'ar'),
      ),
      c(
        'html-08-dir-rtl',
        'The html element has dir="rtl"',
        'الـ element «html» له «dir="rtl"»',
        value('html', 'dir', 'rtl'),
      ),
      c(
        'html-08-paragraph',
        'A paragraph (p) has text',
        'توجد فقرة («p») فيها نص',
        text('p'),
      ),
    ],
  },
  {
    assignmentKey: key(9),
    criteria: [
      c(
        'html-09-two-paragraphs',
        'The page has at least two paragraphs',
        'في الصفحة فقرتان («p») على الأقل',
        count('p', 2),
      ),
      c(
        'html-09-title-attribute',
        'A paragraph has a title attribute with text',
        'توجد فقرة («p») لها «title» فيه نص',
        has('p', 'title'),
      ),
    ],
  },
  {
    assignmentKey: key(10),
    criteria: [
      c(
        'html-10-id-intro',
        'A paragraph has id="intro"',
        'توجد فقرة («p») لها «id="intro"»',
        value('p', 'id', 'intro'),
      ),
      c(
        'html-10-class-note',
        'Two paragraphs have class="note"',
        'توجد فقرتان («p») لهما «class="note"»',
        value('p', 'class', 'note', 2),
      ),
    ],
  },
  {
    assignmentKey: key(11),
    criteria: [
      c(
        'html-11-html-lang',
        'The html element has a lang attribute',
        'الـ element «html» له الـ attribute «lang»',
        every('html', 'lang'),
      ),
      c(
        'html-11-one-h1',
        'The page has exactly one h1 heading',
        'في الصفحة «h1» واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-11-paragraph-lang',
        'A paragraph has its own lang attribute',
        'توجد فقرة («p») لها «lang» خاص بها',
        has('p', 'lang'),
      ),
    ],
  },
  // Group 3, lessons 11–14: Link, Image, List.
  {
    assignmentKey: key(12),
    criteria: [
      c(
        'html-12-strong',
        'A paragraph holds a strong element',
        'يوجد «strong» داخل فقرة («p»)',
        count('strong', 1, undefined, 'p'),
      ),
      c(
        'html-12-em',
        'A paragraph holds an em element',
        'يوجد «em» داخل فقرة («p»)',
        count('em', 1, undefined, 'p'),
      ),
      c(
        'html-12-mark',
        'A paragraph holds a mark element',
        'يوجد «mark» داخل فقرة («p»)',
        count('mark', 1, undefined, 'p'),
      ),
    ],
  },
  {
    assignmentKey: key(13),
    criteria: [
      c(
        'html-13-two-links',
        'The page has at least two links',
        'في الصفحة رابطان («a») على الأقل',
        count('a', 2),
      ),
      c(
        'html-13-new-tab',
        'A link opens in a new tab (target="_blank")',
        'يوجد رابط («a») له «target="_blank"»',
        value('a', 'target', '_blank'),
      ),
      c(
        'html-13-link-to-contact',
        'A link points to #contact',
        'يوجد رابط («a») له «href="#contact"»',
        value('a', 'href', '#contact'),
      ),
      c(
        'html-13-contact-heading',
        'An h2 heading has id="contact"',
        'يوجد «h2» له «id="contact"»',
        value('h2', 'id', 'contact'),
      ),
    ],
  },
  {
    assignmentKey: key(14),
    criteria: [
      c(
        'html-14-two-images',
        'The page has at least two images',
        'في الصفحة صورتان («img») على الأقل',
        count('img', 2),
      ),
      c(
        'html-14-src',
        'Every image has a src path',
        'كل صورة («img») لها «src»',
        every('img', 'src'),
      ),
      c(
        'html-14-alt',
        'Every image has alt text',
        'كل صورة («img») لها «alt»',
        every('img', 'alt'),
      ),
      c(
        'html-14-width',
        'An image has a width attribute',
        'توجد صورة («img») لها «width»',
        has('img', 'width'),
      ),
    ],
  },
  {
    assignmentKey: key(15),
    criteria: [
      c(
        'html-15-ul',
        'An unordered list (ul) has at least three items',
        'يوجد «ul» فيه ثلاثة «li» على الأقل',
        count('li', 3, undefined, 'ul'),
      ),
      c(
        'html-15-ol',
        'An ordered list (ol) has at least three items',
        'يوجد «ol» فيه ثلاثة «li» على الأقل',
        count('li', 3, undefined, 'ol'),
      ),
      c(
        'html-15-dt',
        'A description list (dl) has a term (dt)',
        'يوجد «dl» فيه «dt»',
        count('dt', 1, undefined, 'dl'),
      ),
      c(
        'html-15-dd',
        'A description list (dl) has a description (dd)',
        'يوجد «dl» فيه «dd»',
        count('dd', 1, undefined, 'dl'),
      ),
    ],
  },
  // Group 4, lessons 15–18: Table, Div.
  {
    assignmentKey: key(16),
    criteria: [
      c(
        'html-16-caption',
        'The table has a caption with text',
        'في الـ «table» يوجد «caption» فيه نص',
        text('caption'),
      ),
      c(
        'html-16-header-cells',
        'The table head (thead) has at least three th cells',
        'في الـ «thead» ثلاثة «th» على الأقل',
        count('th', 3, undefined, 'thead'),
      ),
      c(
        'html-16-body-rows',
        'The table body (tbody) has at least two rows',
        'في الـ «tbody» صفّان («tr») على الأقل',
        count('tr', 2, undefined, 'tbody'),
      ),
    ],
  },
  {
    assignmentKey: key(17),
    criteria: [
      c(
        'html-17-span',
        'A paragraph holds a span element',
        'يوجد «span» داخل فقرة («p»)',
        count('span', 1, undefined, 'p'),
      ),
      c(
        'html-17-br',
        'The page has a line break (br)',
        'في الصفحة «br»',
        count('br', 1),
      ),
      c(
        'html-17-hr',
        'The page has a horizontal rule (hr)',
        'في الصفحة «hr»',
        count('hr', 1),
      ),
    ],
  },
  {
    assignmentKey: key(18),
    criteria: [
      c(
        'html-18-card',
        'A div has class="card"',
        'يوجد «div» له «class="card"»',
        value('div', 'class', 'card'),
      ),
      c(
        'html-18-card-heading',
        'A div holds an h3 heading',
        'يوجد «div» فيه «h3»',
        count('h3', 1, undefined, 'div'),
      ),
      c(
        'html-18-card-text',
        'A div holds a paragraph',
        'يوجد «div» فيه فقرة («p»)',
        count('p', 1, undefined, 'div'),
      ),
    ],
  },
  // Group 5, lessons 19–23: Audio, Video.
  {
    assignmentKey: key(19),
    criteria: [
      c(
        'html-19-header',
        'The page has a header element',
        'في الصفحة «header»',
        count('header', 1),
      ),
      c(
        'html-19-nav',
        'The page has a nav element',
        'في الصفحة «nav»',
        count('nav', 1),
      ),
      c(
        'html-19-main',
        'The page has exactly one main element',
        'في الصفحة «main» واحد فقط',
        count('main', 1, 1),
      ),
      c(
        'html-19-footer',
        'The page has a footer element',
        'في الصفحة «footer»',
        count('footer', 1),
      ),
    ],
  },
  {
    assignmentKey: key(20),
    criteria: [
      c(
        'html-20-header-class',
        'A div has class="header"',
        'يوجد «div» له «class="header"»',
        value('div', 'class', 'header'),
      ),
      c(
        'html-20-content-class',
        'A div has class="content"',
        'يوجد «div» له «class="content"»',
        value('div', 'class', 'content'),
      ),
      c(
        'html-20-footer-class',
        'A div has class="footer"',
        'يوجد «div» له «class="footer"»',
        value('div', 'class', 'footer'),
      ),
    ],
  },
  {
    assignmentKey: key(21),
    criteria: [
      c(
        'html-21-audio',
        'The page has an audio element',
        'في الصفحة «audio»',
        count('audio', 1),
      ),
      c(
        'html-21-controls',
        'The audio element has controls',
        'الـ «audio» له «controls»',
        has('audio', 'controls', false),
      ),
      c(
        'html-21-sources',
        'An audio element holds at least two source elements',
        'في الـ «audio» اثنان على الأقل من نوع «source»',
        count('source', 2, undefined, 'audio'),
      ),
    ],
  },
  {
    assignmentKey: key(22),
    criteria: [
      c(
        'html-22-video',
        'The page has a video element',
        'في الصفحة «video»',
        count('video', 1),
      ),
      c(
        'html-22-controls',
        'The video element has controls',
        'الـ «video» له «controls»',
        has('video', 'controls', false),
      ),
      c(
        'html-22-width',
        'The video element has a width attribute',
        'الـ «video» له «width»',
        has('video', 'width'),
      ),
      c(
        'html-22-source',
        'A video element holds a source element',
        'في الـ «video» يوجد «source»',
        count('source', 1, undefined, 'video'),
      ),
      c(
        'html-22-fallback',
        'The video element has fallback text',
        'في الـ «video» نص يظهر إذا لم يعمل الفيديو',
        text('video'),
      ),
    ],
  },
  // Group 6, lessons 24–34: Form.
  {
    assignmentKey: key(23),
    criteria: [
      c(
        'html-23-form',
        'The page has a form',
        'في الصفحة «form»',
        count('form', 1),
      ),
      c(
        'html-23-text-input',
        'A field has type="text"',
        'يوجد «input» له «type="text"»',
        inputType('text'),
      ),
      c(
        'html-23-email-input',
        'A field has type="email"',
        'يوجد «input» له «type="email"»',
        inputType('email'),
      ),
      c(
        'html-23-labels',
        'A form holds at least two labels',
        'في الـ «form» اثنان على الأقل من نوع «label»',
        count('label', 2, undefined, 'form'),
      ),
      c(
        'html-23-label-for',
        'Every label has a for attribute',
        'كل «label» له «for»',
        every('label', 'for'),
      ),
    ],
  },
  {
    assignmentKey: key(24),
    criteria: [
      c(
        'html-24-required',
        'A field is required',
        'يوجد «input» له «required»',
        has('input', 'required', false),
      ),
      c(
        'html-24-placeholder',
        'A field has a placeholder',
        'يوجد «input» له «placeholder» فيه نص',
        has('input', 'placeholder'),
      ),
      c(
        'html-24-value',
        'A field has a starting value',
        'يوجد «input» له «value»',
        has('input', 'value'),
      ),
    ],
  },
  {
    assignmentKey: key(25),
    criteria: [
      c(
        'html-25-action',
        'The form has an action',
        'الـ «form» له «action»',
        has('form', 'action'),
      ),
      c(
        'html-25-method-post',
        'The form has method="post"',
        'الـ «form» له «method="post"»',
        value('form', 'method', 'post'),
      ),
      c(
        'html-25-named-fields',
        'The form has at least two fields, and every field has a name (buttons do not count)',
        'في الـ «form» اثنان على الأقل من الـ inputs لكل منهما «name»، والـ buttons لا تُحسب',
        { kind: 'named-fields', min: 2 },
      ),
    ],
  },
  {
    assignmentKey: key(26),
    criteria: [
      c(
        'html-26-hidden',
        'A field has type="hidden"',
        'يوجد «input» له «type="hidden"»',
        inputType('hidden'),
      ),
      c(
        'html-26-color',
        'A field has type="color"',
        'يوجد «input» له «type="color"»',
        inputType('color'),
      ),
      c(
        'html-26-range',
        'A field has type="range"',
        'يوجد «input» له «type="range"»',
        inputType('range'),
      ),
      c(
        'html-26-number',
        'A field has type="number"',
        'يوجد «input» له «type="number"»',
        inputType('number'),
      ),
      c(
        'html-26-reset',
        'A field has type="reset"',
        'يوجد «input» له «type="reset"»',
        inputType('reset'),
      ),
    ],
  },
  {
    assignmentKey: key(27),
    criteria: [
      c(
        'html-27-readonly',
        'A field is readonly',
        'يوجد «input» له «readonly»',
        has('input', 'readonly', false),
      ),
      c(
        'html-27-disabled',
        'A field is disabled',
        'يوجد «input» له «disabled»',
        has('input', 'disabled', false),
      ),
      c(
        'html-27-autofocus',
        'A field has autofocus',
        'يوجد «input» له «autofocus»',
        has('input', 'autofocus', false),
      ),
    ],
  },
  {
    assignmentKey: key(28),
    criteria: [
      c(
        'html-28-radios',
        'At least two fields have type="radio"',
        'يوجد اثنان على الأقل من الـ inputs لهما «type="radio"»',
        inputType('radio', 2),
      ),
      c(
        'html-28-checkboxes',
        'At least two fields have type="checkbox"',
        'يوجد اثنان على الأقل من الـ inputs لهما «type="checkbox"»',
        inputType('checkbox', 2),
      ),
      c(
        'html-28-checked',
        'A choice is checked at the start',
        'يوجد اختيار محدد من البداية باستخدام «checked»',
        has('input', 'checked', false),
      ),
    ],
  },
  {
    assignmentKey: key(29),
    criteria: [
      c(
        'html-29-select',
        'The page has a select list',
        'في الصفحة «select»',
        count('select', 1),
      ),
      c(
        'html-29-options',
        'A select list has at least three options',
        'في الـ «select» ثلاثة «option» على الأقل',
        count('option', 3, undefined, 'select'),
      ),
      c(
        'html-29-textarea',
        'The page has a textarea',
        'في الصفحة «textarea»',
        count('textarea', 1),
      ),
      c(
        'html-29-rows',
        'The textarea has a rows attribute',
        'الـ «textarea» له «rows»',
        has('textarea', 'rows'),
      ),
    ],
  },
  {
    assignmentKey: key(30),
    criteria: [
      c(
        'html-30-search',
        'A field has type="search"',
        'يوجد «input» له «type="search"»',
        inputType('search'),
      ),
      c(
        'html-30-url',
        'A field has type="url"',
        'يوجد «input» له «type="url"»',
        inputType('url'),
      ),
      c(
        'html-30-time',
        'A field has type="time"',
        'يوجد «input» له «type="time"»',
        inputType('time'),
      ),
      c(
        'html-30-datalist',
        'A datalist holds at least two options',
        'في الـ «datalist» اثنان على الأقل من نوع «option»',
        count('option', 2, undefined, 'datalist'),
      ),
      c(
        'html-30-list',
        'A field is linked to a datalist (list attribute)',
        'يوجد «input» مرتبط بالـ «datalist» باستخدام «list»',
        has('input', 'list'),
      ),
    ],
  },
  // Group 7, lessons 35–37: iFrame, ARIA. Frames are never built in the
  // check document (check-runner.ts), so both exercises check ARIA.
  {
    assignmentKey: key(31),
    criteria: [
      c(
        'html-31-nav-label',
        'The nav element has an aria-label',
        'الـ «nav» له «aria-label»',
        has('nav', 'aria-label'),
      ),
      c(
        'html-31-main',
        'The page has exactly one main element',
        'في الصفحة «main» واحد فقط',
        count('main', 1, 1),
      ),
      c(
        'html-31-button-label',
        'A button has an aria-label',
        'يوجد «button» له «aria-label»',
        has('button', 'aria-label'),
      ),
    ],
  },
  {
    assignmentKey: key(32),
    criteria: [
      c(
        'html-32-hidden-icon',
        'A span has aria-hidden="true"',
        'يوجد «span» له «aria-hidden="true"»',
        value('span', 'aria-hidden', 'true'),
      ),
      c(
        'html-32-link-label',
        'A link has an aria-label',
        'يوجد رابط («a») له «aria-label»',
        has('a', 'aria-label'),
      ),
      c(
        'html-32-live-region',
        'A div has aria-live="polite"',
        'يوجد «div» له «aria-live="polite"»',
        value('div', 'aria-live', 'polite'),
      ),
    ],
  },
];

// The browser closes a tag the learner left open, so the other criteria
// cannot see it: every exercise also checks the code as it was typed.
export const htmlAssignmentCheckDefinitions: RawCheckDefinition[] =
  definitions.map(({ assignmentKey, criteria }) => ({
    assignmentKey,
    criteria: [
      ...criteria,
      c(
        `html-${assignmentKey.slice(-2)}-tags-closed`,
        'Every tag you open has its closing tag, in the right order',
        'كل tag تفتحه له closing tag، وبالترتيب الصحيح',
        { kind: 'tags-closed' },
      ),
    ],
  }));
