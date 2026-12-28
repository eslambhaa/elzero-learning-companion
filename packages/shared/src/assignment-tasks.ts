// On-platform exercises: the task a learner solves in the in-app editor, by
// assignment key (an itemKey of the content inventory). Each task is our own
// exercise for that assignment slot, written by Elzero Learning Companion
// from the group and lesson titles only (#9 rights rule): it is not Elzero's
// assignment text, and the page says so with assignmentTaskLabel. The link
// to the original assignment on its source stays on the page.
//
// A task has English and Arabic text and the starter code the editor opens
// with. Its criteria are the assignment's check definition in
// assignment-checks.ts (one per task, enforced by the tests). Keys are
// stable across releases. Reviewed in pull requests like the check catalog;
// pending the owner's content review. No migration holds this text.
import { z } from 'zod';
import { contentKeySchema } from './content-registry.js';
import { codeDraftFieldSchema } from './code-drafts.js';
import { cssAssignments } from './css-assignments.js';
import { jsAssignments } from './js-assignments.js';
import { reactAssignments } from './react-assignments.js';

export const assignmentTaskSchema = z
  .object({
    assignmentKey: contentKeySchema,
    en: z.string().min(1).max(1000),
    ar: z.string().min(1).max(1000),
    starter: z
      .object({
        html: codeDraftFieldSchema,
        css: codeDraftFieldSchema,
        script: codeDraftFieldSchema,
      })
      .strict(),
  })
  .strict();
export type AssignmentTask = z.infer<typeof assignmentTaskSchema>;

export const assignmentTaskCatalogSchema = z
  .object({
    version: z.literal(1),
    tasks: z
      .array(assignmentTaskSchema)
      .max(1000)
      .refine(
        (tasks) =>
          new Set(tasks.map((t) => t.assignmentKey)).size === tasks.length,
        'Repeated assignment key',
      ),
  })
  .strict();
export type AssignmentTaskCatalog = z.infer<typeof assignmentTaskCatalogSchema>;

// The fixed line shown with every task.
export const assignmentTaskLabel = {
  en: "Exercise written by Elzero Learning Companion. It is not Elzero's text.",
  ar: 'تمرين كتبه Elzero Learning Companion، وليس نص الزيرو.',
} as const;

// A starter page: our own skeleton, with a comment that says where to write.
const page = (title: string, body: string, head = '') =>
  [
    '<html lang="en">',
    '  <head>',
    `    <title>${title}</title>`,
    ...(head ? [head] : []),
    '  </head>',
    '  <body>',
    body,
    '  </body>',
    '</html>',
    '',
  ].join('\n');
const write = '    <!-- Write your solution here -->';
const html = (starter: string) => ({ html: starter, css: '', script: '' });
const key = (n: number) => `html.assignment-${String(n).padStart(2, '0')}`;
const task = (n: number, en: string, ar: string, starter: string) => ({
  assignmentKey: key(n),
  en,
  ar,
  starter: html(starter),
});

export const assignmentTaskCatalog: AssignmentTaskCatalog =
  assignmentTaskCatalogSchema.parse({
    version: 1,
    tasks: [
      // HTML, group 1 (lessons 1–5): Elements And Comments.
      task(
        1,
        'Build your first page: give it a title in the head, then add one h1 heading and a paragraph that introduces you in a sentence or two.',
        'ابنِ صفحتك الأولى: ضع لها عنوانًا (title) داخل الـ head، ثم أضف عنوانًا رئيسيًا h1 واحدًا وفقرة تعرّف فيها بنفسك في جملة أو جملتين.',
        [
          '<html lang="en">',
          '  <head>',
          '  </head>',
          '  <body>',
          write,
          '  </body>',
          '</html>',
          '',
        ].join('\n'),
      ),
      task(
        2,
        'Practise nesting: write at least two paragraphs about your favourite food, and make one important word inside a paragraph bold with a b element.',
        'تدرّب على التداخل: اكتب فقرتين على الأقل عن أكلتك المفضلة، واجعل كلمة مهمة داخل إحدى الفقرات عريضة باستخدام العنصر b.',
        [
          '<html lang="en">',
          '  <head>',
          '    <!-- Add the page title -->',
          '  </head>',
          '  <body>',
          write,
          '  </body>',
          '</html>',
          '',
        ].join('\n'),
      ),
      task(
        3,
        'Explain your page with comments: add an h1 and a paragraph, and write at least two HTML comments that say what each part of the page is for.',
        'اشرح صفحتك بالتعليقات: أضف عنوان h1 وفقرة، واكتب تعليقين HTML على الأقل يوضّحان وظيفة كل جزء من الصفحة.',
        // No placeholder comment: the check counts comments.
        page('Comments', ''),
      ),
      task(
        4,
        'The page below has three paragraphs. Hide the second one from the browser by turning it into an HTML comment, without deleting its text.',
        'في الصفحة التالية ثلاث فقرات. أخفِ الفقرة الثانية من المتصفح بتحويلها إلى تعليق HTML، دون أن تحذف نصها.',
        page(
          'Hide a paragraph',
          [
            '    <p>First paragraph: it stays.</p>',
            '    <p>Second paragraph: hide me with a comment.</p>',
            '    <p>Third paragraph: it stays.</p>',
          ].join('\n'),
        ),
      ),
      // HTML, group 2 (lessons 6–10): Heading And Attributes.
      task(
        5,
        'Outline an article with headings: one h1 for the article title, at least two h2 section headings, and at least one h3 under a section.',
        'ارسم هيكل مقال بالعناوين: عنوان h1 واحد لعنوان المقال، وعنوانان h2 على الأقل للأقسام، وعنوان h3 واحد على الأقل تحت أحد الأقسام.',
        page('Article outline', write),
      ),
      task(
        6,
        'Show every heading level: add one heading of each level from h1 to h6, each with its own text.',
        'اعرض كل مستويات العناوين: أضف عنوانًا من كل مستوى من h1 إلى h6، ولكل منها نص خاص.',
        page('Heading levels', '    <h1>Level 1</h1>\n' + write),
      ),
      task(
        7,
        'Write a short section: one h2 heading followed by at least three paragraphs of text.',
        'اكتب قسمًا قصيرًا: عنوان h2 واحد تليه ثلاث فقرات نصية على الأقل.',
        page('A short section', write),
      ),
      task(
        8,
        'Make an Arabic page: set the html element to lang="ar" and dir="rtl", then write a paragraph in Arabic.',
        'اصنع صفحة عربية: اجعل لعنصر html الخاصيتين lang="ar" وdir="rtl"، ثم اكتب فقرة باللغة العربية.',
        page('Arabic page', write),
      ),
      task(
        9,
        'Add tooltips: write at least two paragraphs and give one of them a title attribute that explains it when the mouse is over it.',
        'أضف تلميحات: اكتب فقرتين على الأقل، وأعطِ إحداهما خاصية title تشرحها عند مرور الماوس فوقها.',
        page('Tooltips', write),
      ),
      task(
        10,
        'Name your paragraphs: give one paragraph id="intro", and give two other paragraphs class="note".',
        'سمِّ فقراتك: أعطِ فقرة واحدة id="intro"، وأعطِ فقرتين أخريين class="note".',
        page(
          'Ids and classes',
          '    <p>Introduction</p>\n    <p>Note one</p>\n    <p>Note two</p>',
        ),
      ),
      task(
        11,
        'Mix languages: keep a lang attribute on the html element, add one h1, and write a paragraph in another language with its own lang attribute.',
        'امزج اللغات: احتفظ بخاصية lang على عنصر html، وأضف عنوان h1 واحدًا، واكتب فقرة بلغة أخرى لها خاصية lang خاصة بها.',
        page('Two languages', write),
      ),
      // HTML, group 3 (lessons 11–14): Link, Image, List.
      task(
        12,
        'Format a paragraph: inside one or more paragraphs, use strong for an important word, em for a stressed word and mark to highlight a word.',
        'نسّق فقرة: داخل فقرة أو أكثر استخدم strong لكلمة مهمة، وem لكلمة عليها تأكيد، وmark لتمييز كلمة.',
        page('Formatting', '    <p>Write a sentence and format it.</p>'),
      ),
      task(
        13,
        'Link it up: add a link that opens a website in a new tab (target="_blank"), and a link to #contact that jumps to an h2 heading with id="contact" on the same page.',
        'اربط الصفحة: أضف رابطًا يفتح موقعًا في نافذة جديدة (target="_blank")، ورابطًا إلى ‎#contact ينقلك إلى عنوان h2 له id="contact" في نفس الصفحة.',
        page('Links', write + '\n    <h2>Contact</h2>'),
      ),
      task(
        14,
        'Show a small gallery: add at least two images, each with a src path and alt text, and give at least one of them a width.',
        'اعرض معرضًا صغيرًا: أضف صورتين على الأقل، لكل منهما مسار src ونص بديل alt، وحدّد عرض (width) واحدة منهما على الأقل.',
        page('Gallery', '    <img src="images/one.png">\n' + write),
      ),
      task(
        15,
        'Make three lists: a shopping list (ul) with at least three items, the steps of a recipe (ol) with at least three steps, and a small glossary (dl) with a term and its description.',
        'اصنع ثلاث قوائم: قائمة مشتريات (ul) فيها ثلاثة عناصر على الأقل، وخطوات وصفة (ol) فيها ثلاث خطوات على الأقل، ومسرد صغير (dl) فيه مصطلح ووصفه.',
        page('Lists', write),
      ),
      // HTML, group 4 (lessons 15–18): Table, Div.
      task(
        16,
        'Build a timetable: a table with a caption, a thead row of at least three th cells, and a tbody with at least two rows.',
        'ابنِ جدول مواعيد: جدولًا له عنوان (caption)، وصف رأس داخل thead فيه ثلاث خلايا th على الأقل، وجسم tbody فيه صفّان على الأقل.',
        page('Timetable', '    <table>\n' + write + '\n    </table>'),
      ),
      task(
        17,
        'Split your text: write two short parts separated by a horizontal rule (hr), put a line break (br) inside a paragraph, and wrap one word of a paragraph in a span.',
        'قسّم النص: اكتب جزأين قصيرين يفصل بينهما خط أفقي (hr)، وضع سطرًا جديدًا (br) داخل فقرة، وأحِط كلمة من فقرة بعنصر span.',
        page('Separators', write),
      ),
      task(
        18,
        'Make a profile card: a div with class="card" that holds an h3 with a name and a paragraph about that person.',
        'اصنع بطاقة تعريف: عنصر div له class="card" يحتوي على عنوان h3 فيه اسم، وفقرة عن هذا الشخص.',
        page('Card', write),
      ),
      // HTML, group 5 (lessons 19–23): Audio, Video.
      task(
        19,
        'Lay out a page with semantic elements: a header, a nav with a few links, exactly one main for the content, and a footer.',
        'نظّم الصفحة بعناصر دلالية: header، وnav فيه بعض الروابط، وعنصر main واحد فقط للمحتوى، وfooter.',
        page('Semantic layout', write),
      ),
      task(
        20,
        'Build the same kind of layout with div elements and classes: a div with class="header", one with class="content" and one with class="footer".',
        'ابنِ نفس التخطيط بعناصر div وأسماء الأصناف: div له class="header"، وآخر له class="content"، وآخر له class="footer".',
        page(
          'Layout with classes',
          '    <div class="header">Header</div>\n' + write,
        ),
      ),
      task(
        21,
        'Add a podcast player: an audio element with controls that holds at least two source elements (for example one mp3 and one ogg file).',
        'أضف مشغّل بودكاست: عنصر audio عليه controls ويحتوي على عنصري source على الأقل (مثلًا ملف mp3 وملف ogg).',
        page('Podcast', write),
      ),
      task(
        22,
        'Add a video: a video element with controls and a width, at least one source element inside it, and a short fallback text for browsers that cannot play it.',
        'أضف فيديو: عنصر video عليه controls وله width، وبداخله عنصر source واحد على الأقل، ونص بديل قصير للمتصفحات التي لا تستطيع تشغيله.',
        page('Video', write),
      ),
      // HTML, group 6 (lessons 24–34): Form.
      task(
        23,
        'Build a sign-up form: a form with a text field for the name and an email field, each with a label that points to its field with the for attribute.',
        'ابنِ نموذج تسجيل: نموذج (form) فيه حقل نصي للاسم وحقل للبريد الإلكتروني، ولكل حقل label يشير إليه بالخاصية for.',
        page('Sign up', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        24,
        'Help the user fill the form: make one field required, give a field a placeholder hint, and give a field a starting value.',
        'ساعد المستخدم على ملء النموذج: اجعل حقلًا إجباريًا (required)، وأعطِ حقلًا نص تلميح (placeholder)، وأعطِ حقلًا قيمة أولية (value).',
        page(
          'Form hints',
          '    <form>\n      <input type="text">\n' + write + '\n    </form>',
        ),
      ),
      task(
        25,
        'Prepare a form to be sent: give the form an action and method="post", add at least two fields, and give every field a name.',
        'جهّز نموذجًا للإرسال: أعطِ النموذج خاصية action وmethod="post"، وأضف حقلين على الأقل، وأعطِ كل حقل اسمًا (name).',
        page('Send a form', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        26,
        'Try more input types: add fields of type hidden, color, range and number, and a reset field that clears the form.',
        'جرّب أنواعًا أخرى من الحقول: أضف حقولًا من نوع hidden وcolor وrange وnumber، وحقل reset يمسح النموذج.',
        page('Input types', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        27,
        'Control the fields: add one readonly field, one disabled field and one field with autofocus.',
        'تحكّم في الحقول: أضف حقلًا للقراءة فقط (readonly)، وحقلًا معطّلًا (disabled)، وحقلًا عليه autofocus.',
        page('Field states', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        28,
        'Ask with choices: add at least two radio buttons for one question and at least two checkboxes for another, with one choice checked at the start.',
        'اسأل بالاختيارات: أضف زرّي radio على الأقل لسؤال، ومربعي checkbox على الأقل لسؤال آخر، مع اختيار واحد محدد من البداية (checked).',
        page('Choices', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        29,
        'Collect feedback: a select list with at least three options and a textarea with a rows attribute for the message.',
        'اجمع الآراء: قائمة select فيها ثلاثة خيارات على الأقل، وعنصر textarea له خاصية rows لكتابة الرسالة.',
        page('Feedback', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        30,
        'Build a search form: fields of type search, url and time, and a datalist with at least two options that a field uses through its list attribute.',
        'ابنِ نموذج بحث: حقولًا من نوع search وurl وtime، وقائمة datalist فيها خياران على الأقل يستخدمها حقل عن طريق الخاصية list.',
        page('Search', '    <form>\n' + write + '\n    </form>'),
      ),
      // HTML, group 7 (lessons 35–37): iFrame, ARIA.
      task(
        31,
        'Make the page easier to use with a screen reader: give the nav an aria-label, use exactly one main element, and give an icon-only button an aria-label.',
        'اجعل الصفحة أسهل لقارئ الشاشة: أعطِ عنصر nav خاصية aria-label، واستخدم عنصر main واحدًا فقط، وأعطِ زرًا فيه أيقونة فقط خاصية aria-label.',
        page(
          'Accessible page',
          '    <nav>\n      <a href="#">Home</a>\n    </nav>\n' + write,
        ),
      ),
      task(
        32,
        'Describe the page to assistive technology: hide a decorative icon in a span with aria-hidden="true", give an icon-only link an aria-label, and add a div with aria-live="polite" for status messages.',
        'صِف الصفحة للتقنيات المساعدة: أخفِ أيقونة زخرفية داخل span بالخاصية aria-hidden="true"، وأعطِ رابطًا فيه أيقونة فقط خاصية aria-label، وأضف div له aria-live="polite" لرسائل الحالة.',
        page('ARIA', write),
      ),
      // CSS: the page is given and the learner writes the CSS.
      ...cssAssignments.map(({ assignmentKey, en, ar, starter }) => ({
        assignmentKey,
        en,
        ar,
        starter,
      })),
      // JavaScript: the learner writes a program.
      ...jsAssignments.map(({ assignmentKey, en, ar, starter }) => ({
        assignmentKey,
        en,
        ar,
        starter,
      })),
      // Reactjs: the learner writes components.
      ...reactAssignments.map(({ assignmentKey, en, ar, starter }) => ({
        assignmentKey,
        en,
        ar,
        starter,
      })),
    ],
  });

// The on-platform task of an assignment, or undefined (not on the platform
// yet: the page keeps the GitHub-link view).
export function taskFor(
  assignmentKey: string,
  catalog: AssignmentTaskCatalog = assignmentTaskCatalog,
): AssignmentTask | undefined {
  return catalog.tasks.find((t) => t.assignmentKey === assignmentKey);
}

// Whether the learner wrote anything: the code is not blank and is not just
// the starter, whatever the spaces and with or without the starter's own
// comments. It never judges the code: wrong code is still code.
export function wroteCode(
  starter: AssignmentTask['starter'],
  code: AssignmentTask['starter'],
): boolean {
  const hints = [
    ...(starter.html.match(/<!--[\s\S]*?-->/g) ?? []),
    ...(starter.css.match(/\/\*[\s\S]*?\*\//g) ?? []),
    ...(starter.script.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g) ?? []),
  ];
  const bare = ({ html, css, script }: AssignmentTask['starter']) =>
    hints
      .reduce(
        (text, hint) => text.split(hint).join(''),
        [html, css, script].join('\n'),
      )
      .replace(/\s+/g, '');
  return bare(code) !== '' && bare(code) !== bare(starter);
}
