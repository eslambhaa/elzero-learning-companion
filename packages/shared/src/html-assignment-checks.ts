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

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type RawCheckDefinition = {
  assignmentKey: string;
  criteria: RawCriterion[];
};

const c = (id: string, en: string, ar: string, check: Raw): RawCriterion => ({
  id,
  en,
  ar,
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
        'في الـ head عنوان للصفحة (title) فيه نص',
        {
          kind: 'element-text',
          tag: 'title',
          match: 'first',
        },
      ),
      c(
        'html-01-one-h1',
        'The page has exactly one h1 heading',
        'في الصفحة عنوان h1 واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-01-paragraph',
        'A paragraph (p) has text',
        'فقرة (p) فيها نص',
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
        'في الـ head عنوان للصفحة (title) فيه نص',
        {
          kind: 'element-text',
          tag: 'title',
          match: 'first',
        },
      ),
      c(
        'html-02-two-paragraphs',
        'The body has at least two paragraphs',
        'في الصفحة فقرتان على الأقل',
        count('p', 2),
      ),
      c(
        'html-02-nested-b',
        'A b element is nested inside a paragraph',
        'عنصر b موجود داخل فقرة',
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
        'في الصفحة تعليقان HTML على الأقل',
        {
          kind: 'comment-count',
          min: 2,
        },
      ),
      c(
        'html-03-h1',
        'The page has an h1 heading',
        'في الصفحة عنوان h1',
        count('h1', 1),
      ),
      c(
        'html-03-paragraph',
        'A paragraph (p) has text',
        'فقرة (p) فيها نص',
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
        'تظهر فقرتان فقط',
        count('p', 2, 2),
      ),
      c(
        'html-04-comment',
        'The page has at least one HTML comment',
        'في الصفحة تعليق HTML واحد على الأقل',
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
        'في الصفحة عنوان h1 واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-05-h2',
        'The page has at least two h2 headings',
        'في الصفحة عنوانان h2 على الأقل',
        count('h2', 2),
      ),
      c(
        'html-05-h3',
        'The page has at least one h3 heading',
        'في الصفحة عنوان h3 واحد على الأقل',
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
        'في الصفحة عنوان h1',
        count('h1', 1),
      ),
      c(
        'html-06-h2',
        'The page has an h2 heading',
        'في الصفحة عنوان h2',
        count('h2', 1),
      ),
      c(
        'html-06-h3',
        'The page has an h3 heading',
        'في الصفحة عنوان h3',
        count('h3', 1),
      ),
      c(
        'html-06-h4',
        'The page has an h4 heading',
        'في الصفحة عنوان h4',
        count('h4', 1),
      ),
      c(
        'html-06-h5',
        'The page has an h5 heading',
        'في الصفحة عنوان h5',
        count('h5', 1),
      ),
      c(
        'html-06-h6',
        'The page has an h6 heading',
        'في الصفحة عنوان h6',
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
        'في الصفحة عنوان h2',
        count('h2', 1),
      ),
      c(
        'html-07-three-paragraphs',
        'The page has at least three paragraphs',
        'في الصفحة ثلاث فقرات على الأقل',
        count('p', 3),
      ),
      c(
        'html-07-paragraph-text',
        'A paragraph (p) has text',
        'فقرة (p) فيها نص',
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
        'عنصر html له lang="ar"',
        value('html', 'lang', 'ar'),
      ),
      c(
        'html-08-dir-rtl',
        'The html element has dir="rtl"',
        'عنصر html له dir="rtl"',
        value('html', 'dir', 'rtl'),
      ),
      c(
        'html-08-paragraph',
        'A paragraph (p) has text',
        'فقرة (p) فيها نص',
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
        'في الصفحة فقرتان على الأقل',
        count('p', 2),
      ),
      c(
        'html-09-title-attribute',
        'A paragraph has a title attribute with text',
        'فقرة لها خاصية title فيها نص',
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
        'فقرة لها id="intro"',
        value('p', 'id', 'intro'),
      ),
      c(
        'html-10-class-note',
        'Two paragraphs have class="note"',
        'فقرتان لهما class="note"',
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
        'عنصر html له خاصية lang',
        every('html', 'lang'),
      ),
      c(
        'html-11-one-h1',
        'The page has exactly one h1 heading',
        'في الصفحة عنوان h1 واحد فقط',
        count('h1', 1, 1),
      ),
      c(
        'html-11-paragraph-lang',
        'A paragraph has its own lang attribute',
        'فقرة لها خاصية lang خاصة بها',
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
        'فقرة فيها عنصر strong',
        count('strong', 1, undefined, 'p'),
      ),
      c(
        'html-12-em',
        'A paragraph holds an em element',
        'فقرة فيها عنصر em',
        count('em', 1, undefined, 'p'),
      ),
      c(
        'html-12-mark',
        'A paragraph holds a mark element',
        'فقرة فيها عنصر mark',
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
        'في الصفحة رابطان على الأقل',
        count('a', 2),
      ),
      c(
        'html-13-new-tab',
        'A link opens in a new tab (target="_blank")',
        'رابط يفتح في نافذة جديدة (target="_blank")',
        value('a', 'target', '_blank'),
      ),
      c(
        'html-13-link-to-contact',
        'A link points to #contact',
        'رابط يشير إلى ‎#contact',
        value('a', 'href', '#contact'),
      ),
      c(
        'html-13-contact-heading',
        'An h2 heading has id="contact"',
        'عنوان h2 له id="contact"',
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
        'في الصفحة صورتان على الأقل',
        count('img', 2),
      ),
      c(
        'html-14-src',
        'Every image has a src path',
        'كل صورة لها مسار src',
        every('img', 'src'),
      ),
      c(
        'html-14-alt',
        'Every image has alt text',
        'كل صورة لها نص بديل (alt)',
        every('img', 'alt'),
      ),
      c(
        'html-14-width',
        'An image has a width attribute',
        'صورة لها خاصية width',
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
        'قائمة غير مرتبة (ul) فيها ثلاثة عناصر على الأقل',
        count('li', 3, undefined, 'ul'),
      ),
      c(
        'html-15-ol',
        'An ordered list (ol) has at least three items',
        'قائمة مرتبة (ol) فيها ثلاثة عناصر على الأقل',
        count('li', 3, undefined, 'ol'),
      ),
      c(
        'html-15-dt',
        'A description list (dl) has a term (dt)',
        'قائمة وصف (dl) فيها مصطلح (dt)',
        count('dt', 1, undefined, 'dl'),
      ),
      c(
        'html-15-dd',
        'A description list (dl) has a description (dd)',
        'قائمة وصف (dl) فيها وصف (dd)',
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
        'للجدول عنوان (caption) فيه نص',
        text('caption'),
      ),
      c(
        'html-16-header-cells',
        'The table head (thead) has at least three th cells',
        'رأس الجدول (thead) فيه ثلاث خلايا th على الأقل',
        count('th', 3, undefined, 'thead'),
      ),
      c(
        'html-16-body-rows',
        'The table body (tbody) has at least two rows',
        'جسم الجدول (tbody) فيه صفّان على الأقل',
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
        'فقرة فيها عنصر span',
        count('span', 1, undefined, 'p'),
      ),
      c(
        'html-17-br',
        'The page has a line break (br)',
        'في الصفحة سطر جديد (br)',
        count('br', 1),
      ),
      c(
        'html-17-hr',
        'The page has a horizontal rule (hr)',
        'في الصفحة خط أفقي (hr)',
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
        'عنصر div له class="card"',
        value('div', 'class', 'card'),
      ),
      c(
        'html-18-card-heading',
        'A div holds an h3 heading',
        'عنصر div فيه عنوان h3',
        count('h3', 1, undefined, 'div'),
      ),
      c(
        'html-18-card-text',
        'A div holds a paragraph',
        'عنصر div فيه فقرة',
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
        'في الصفحة عنصر header',
        count('header', 1),
      ),
      c(
        'html-19-nav',
        'The page has a nav element',
        'في الصفحة عنصر nav',
        count('nav', 1),
      ),
      c(
        'html-19-main',
        'The page has exactly one main element',
        'في الصفحة عنصر main واحد فقط',
        count('main', 1, 1),
      ),
      c(
        'html-19-footer',
        'The page has a footer element',
        'في الصفحة عنصر footer',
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
        'عنصر div له class="header"',
        value('div', 'class', 'header'),
      ),
      c(
        'html-20-content-class',
        'A div has class="content"',
        'عنصر div له class="content"',
        value('div', 'class', 'content'),
      ),
      c(
        'html-20-footer-class',
        'A div has class="footer"',
        'عنصر div له class="footer"',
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
        'في الصفحة عنصر audio',
        count('audio', 1),
      ),
      c(
        'html-21-controls',
        'The audio element has controls',
        'عنصر audio له خاصية controls',
        has('audio', 'controls', false),
      ),
      c(
        'html-21-sources',
        'An audio element holds at least two source elements',
        'عنصر audio فيه عنصرا source على الأقل',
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
        'في الصفحة عنصر video',
        count('video', 1),
      ),
      c(
        'html-22-controls',
        'The video element has controls',
        'عنصر video له خاصية controls',
        has('video', 'controls', false),
      ),
      c(
        'html-22-width',
        'The video element has a width attribute',
        'عنصر video له خاصية width',
        has('video', 'width'),
      ),
      c(
        'html-22-source',
        'A video element holds a source element',
        'عنصر video فيه عنصر source',
        count('source', 1, undefined, 'video'),
      ),
      c(
        'html-22-fallback',
        'The video element has fallback text',
        'عنصر video فيه نص بديل',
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
        'في الصفحة نموذج (form)',
        count('form', 1),
      ),
      c(
        'html-23-text-input',
        'A field has type="text"',
        'حقل له type="text"',
        inputType('text'),
      ),
      c(
        'html-23-email-input',
        'A field has type="email"',
        'حقل له type="email"',
        inputType('email'),
      ),
      c(
        'html-23-labels',
        'A form holds at least two labels',
        'نموذج فيه عنصرا label على الأقل',
        count('label', 2, undefined, 'form'),
      ),
      c(
        'html-23-label-for',
        'Every label has a for attribute',
        'كل label له خاصية for',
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
        'حقل عليه خاصية required',
        has('input', 'required', false),
      ),
      c(
        'html-24-placeholder',
        'A field has a placeholder',
        'حقل له نص placeholder',
        has('input', 'placeholder'),
      ),
      c(
        'html-24-value',
        'A field has a starting value',
        'حقل له قيمة أولية (value)',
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
        'للنموذج خاصية action',
        has('form', 'action'),
      ),
      c(
        'html-25-method-post',
        'The form has method="post"',
        'للنموذج method="post"',
        value('form', 'method', 'post'),
      ),
      c(
        'html-25-named-fields',
        'The form has at least two fields, and every field has a name (buttons do not count)',
        'في النموذج حقلان على الأقل، ولكل حقل اسم (name)، والأزرار لا تُحسب',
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
        'حقل له type="hidden"',
        inputType('hidden'),
      ),
      c(
        'html-26-color',
        'A field has type="color"',
        'حقل له type="color"',
        inputType('color'),
      ),
      c(
        'html-26-range',
        'A field has type="range"',
        'حقل له type="range"',
        inputType('range'),
      ),
      c(
        'html-26-number',
        'A field has type="number"',
        'حقل له type="number"',
        inputType('number'),
      ),
      c(
        'html-26-reset',
        'A field has type="reset"',
        'حقل له type="reset"',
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
        'حقل عليه خاصية readonly',
        has('input', 'readonly', false),
      ),
      c(
        'html-27-disabled',
        'A field is disabled',
        'حقل عليه خاصية disabled',
        has('input', 'disabled', false),
      ),
      c(
        'html-27-autofocus',
        'A field has autofocus',
        'حقل عليه خاصية autofocus',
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
        'حقلان على الأقل لهما type="radio"',
        inputType('radio', 2),
      ),
      c(
        'html-28-checkboxes',
        'At least two fields have type="checkbox"',
        'حقلان على الأقل لهما type="checkbox"',
        inputType('checkbox', 2),
      ),
      c(
        'html-28-checked',
        'A choice is checked at the start',
        'اختيار محدد من البداية (checked)',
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
        'في الصفحة قائمة select',
        count('select', 1),
      ),
      c(
        'html-29-options',
        'A select list has at least three options',
        'قائمة select فيها ثلاثة خيارات على الأقل',
        count('option', 3, undefined, 'select'),
      ),
      c(
        'html-29-textarea',
        'The page has a textarea',
        'في الصفحة عنصر textarea',
        count('textarea', 1),
      ),
      c(
        'html-29-rows',
        'The textarea has a rows attribute',
        'عنصر textarea له خاصية rows',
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
        'حقل له type="search"',
        inputType('search'),
      ),
      c(
        'html-30-url',
        'A field has type="url"',
        'حقل له type="url"',
        inputType('url'),
      ),
      c(
        'html-30-time',
        'A field has type="time"',
        'حقل له type="time"',
        inputType('time'),
      ),
      c(
        'html-30-datalist',
        'A datalist holds at least two options',
        'عنصر datalist فيه خياران على الأقل',
        count('option', 2, undefined, 'datalist'),
      ),
      c(
        'html-30-list',
        'A field is linked to a datalist (list attribute)',
        'حقل مرتبط بقائمة datalist (خاصية list)',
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
        'عنصر nav له خاصية aria-label',
        has('nav', 'aria-label'),
      ),
      c(
        'html-31-main',
        'The page has exactly one main element',
        'في الصفحة عنصر main واحد فقط',
        count('main', 1, 1),
      ),
      c(
        'html-31-button-label',
        'A button has an aria-label',
        'زر (button) له خاصية aria-label',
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
        'عنصر span له aria-hidden="true"',
        value('span', 'aria-hidden', 'true'),
      ),
      c(
        'html-32-link-label',
        'A link has an aria-label',
        'رابط له خاصية aria-label',
        has('a', 'aria-label'),
      ),
      c(
        'html-32-live-region',
        'A div has aria-live="polite"',
        'عنصر div له aria-live="polite"',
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
        'كل تاج تفتحه له تاج إغلاق، وبالترتيب الصحيح',
        { kind: 'tags-closed' },
      ),
    ],
  }));
