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
import { arabicText } from './exercise-text.js';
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
  ar: 'هذا التمرين من كتابة Elzero Learning Companion، وليس من نص الزيرو.',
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
  ar: arabicText(ar),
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
        'أنشئ أول صفحة لك: ضع «title» داخل الـ «head»، ثم أضف إلى الصفحة «h1» واحدًا، وفقرة («p») تعرّف فيها بنفسك في جملة أو جملتين.',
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
        'جرّب الـ nested elements: اكتب فقرتين («p») على الأقل عن أكلتك المفضلة، ثم اختر كلمة مهمة في إحدى الفقرات واجعلها داخل الـ element «b» لتظهر بخط bold.',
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
        'استخدم الـ comments لشرح الكود: أضف «h1» وفقرة («p»)، ثم اكتب اثنين على الأقل من الـ HTML comments، يشرح كل منهما وظيفة جزء من الصفحة.',
        // No placeholder comment: the check counts comments.
        page('Comments', ''),
      ),
      task(
        4,
        'The page below has three paragraphs. Hide the second one from the browser by turning it into an HTML comment, without deleting its text.',
        'في الصفحة التالية ثلاث فقرات. حوّل الفقرة الثانية إلى HTML comment حتى لا تظهر في المتصفح، دون أن تحذف نصها.',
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
        'رتّب مقالًا باستخدام الـ headings: «h1» واحد لاسم المقال، واثنان على الأقل من نوع «h2» لأقسام المقال، و«h3» واحد على الأقل تحت أحد الأقسام.',
        page('Article outline', write),
      ),
      task(
        6,
        'Show every heading level: add one heading of each level from h1 to h6, each with its own text.',
        'استخدم كل أنواع الـ headings: أضف heading من كل نوع من «h1» إلى «h6»، واكتب نصًا مختلفًا في كل منها.',
        page('Heading levels', '    <h1>Level 1</h1>\n' + write),
      ),
      task(
        7,
        'Write a short section: one h2 heading followed by at least three paragraphs of text.',
        'اكتب جزءًا قصيرًا من صفحة: «h2» واحد، وبعده ثلاث فقرات («p») على الأقل.',
        page('A short section', write),
      ),
      task(
        8,
        'Make an Arabic page: set the html element to lang="ar" and dir="rtl", then write a paragraph in Arabic.',
        'أنشئ صفحة باللغة العربية: أضف إلى الـ element «html» الـ attributes التالية: «lang="ar"» و«dir="rtl"»، ثم اكتب فقرة («p») بالعربية.',
        page('Arabic page', write),
      ),
      task(
        9,
        'Add tooltips: write at least two paragraphs and give one of them a title attribute that explains it when the mouse is over it.',
        'استخدم الـ attribute «title»: اكتب فقرتين («p») على الأقل، وأضف إلى إحداهما «title» فيه نص يشرحها. يظهر هذا النص عندما يمر الـ mouse فوق الفقرة.',
        page('Tooltips', write),
      ),
      task(
        10,
        'Name your paragraphs: give one paragraph id="intro", and give two other paragraphs class="note".',
        'استخدم «id» و«class»: اجعل لفقرة واحدة «id="intro"»، واجعل لفقرتين أخريين «class="note"».',
        page(
          'Ids and classes',
          '    <p>Introduction</p>\n    <p>Note one</p>\n    <p>Note two</p>',
        ),
      ),
      task(
        11,
        'Mix languages: keep a lang attribute on the html element, add one h1, and write a paragraph in another language with its own lang attribute.',
        'استخدم أكثر من لغة في الصفحة: اترك الـ attribute «lang» الموجود في الـ element «html»، وأضف «h1» واحدًا، ثم اكتب فقرة («p») بلغة أخرى، وأضف إليها «lang» خاصًا بها.',
        page('Two languages', write),
      ),
      // HTML, group 3 (lessons 11–14): Link, Image, List.
      task(
        12,
        'Format a paragraph: inside one or more paragraphs, use strong for an important word, em for a stressed word and mark to highlight a word.',
        'نسّق النص داخل الفقرات: استخدم «strong» لكلمة مهمة، و«em» لكلمة تريد التأكيد عليها، و«mark» لكلمة تريد تمييزها بلون.',
        page('Formatting', '    <p>Write a sentence and format it.</p>'),
      ),
      task(
        13,
        'Link it up: add a link that opens a website in a new tab (target="_blank"), and a link to #contact that jumps to an h2 heading with id="contact" on the same page.',
        'أضف رابطين: الأول يفتح أي موقع في tab جديدة باستخدام «target="_blank"». والثاني له «href="#contact"»، وينقل المستخدم إلى «h2» في الصفحة نفسها له «id="contact"».',
        page('Links', write + '\n    <h2>Contact</h2>'),
      ),
      task(
        14,
        'Show a small gallery: add at least two images, each with a src path and alt text, and give at least one of them a width.',
        'أضف صورتين على الأقل: يجب أن يكون لكل صورة «src» فيه مسار الصورة، و«alt» فيه وصف لها. وحدّد «width» لصورة واحدة على الأقل.',
        page('Gallery', '    <img src="images/one.png">\n' + write),
      ),
      task(
        15,
        'Make three lists: a shopping list (ul) with at least three items, the steps of a recipe (ol) with at least three steps, and a small glossary (dl) with a term and its description.',
        'اكتب ثلاث قوائم من أنواع مختلفة: «ul» لقائمة مشتريات فيها ثلاثة «li» على الأقل، و«ol» لخطوات تحضير أكلة فيها ثلاثة «li» على الأقل، و«dl» لشرح كلمة: الكلمة في «dt» وشرحها في «dd».',
        page('Lists', write),
      ),
      // HTML, group 4 (lessons 15–18): Table, Div.
      task(
        16,
        'Build a timetable: a table with a caption, a thead row of at least three th cells, and a tbody with at least two rows.',
        'اكتب جدولًا للمواعيد: أضف إلى الـ «table» اسمًا في «caption»، ثم «thead» فيه صف («tr») يحتوي على ثلاثة «th» على الأقل، ثم «tbody» فيه صفّان («tr») على الأقل.',
        page('Timetable', '    <table>\n' + write + '\n    </table>'),
      ),
      task(
        17,
        'Split your text: write two short parts separated by a horizontal rule (hr), put a line break (br) inside a paragraph, and wrap one word of a paragraph in a span.',
        'قسّم النص: اكتب جزأين قصيرين وضع بينهما «hr»، واستخدم «br» لبدء سطر جديد داخل فقرة، وضع كلمة من فقرة داخل «span».',
        page('Separators', write),
      ),
      task(
        18,
        'Make a profile card: a div with class="card" that holds an h3 with a name and a paragraph about that person.',
        'اكتب profile card: أنشئ «div» له «class="card"»، وبداخله «h3» فيه اسم شخص، وفقرة («p») عن هذا الشخص.',
        page('Card', write),
      ),
      // HTML, group 5 (lessons 19–23): Audio, Video.
      task(
        19,
        'Lay out a page with semantic elements: a header, a nav with a few links, exactly one main for the content, and a footer.',
        'قسّم الصفحة باستخدام الـ semantic elements: «header»، ثم «nav» فيه بعض الروابط، ثم «main» واحد فقط لمحتوى الصفحة، ثم «footer».',
        page('Semantic layout', write),
      ),
      task(
        20,
        'Build the same kind of layout with div elements and classes: a div with class="header", one with class="content" and one with class="footer".',
        'اكتب الـ layout نفسه باستخدام «div» وclasses: «div» له «class="header"»، و«div» له «class="content"»، و«div» له «class="footer"».',
        page(
          'Layout with classes',
          '    <div class="header">Header</div>\n' + write,
        ),
      ),
      task(
        21,
        'Add a podcast player: an audio element with controls that holds at least two source elements (for example one mp3 and one ogg file).',
        'شغّل ملفًا صوتيًا في الصفحة: أضف «audio» له الـ attribute «controls»، وبداخله اثنان على الأقل من نوع «source»، مثل ملف mp3 وملف ogg.',
        page('Podcast', write),
      ),
      task(
        22,
        'Add a video: a video element with controls and a width, at least one source element inside it, and a short fallback text for browsers that cannot play it.',
        'أضف فيديو إلى الصفحة: أضف «video» له «controls» و«width»، وبداخله «source» واحد على الأقل. واكتب بداخله أيضًا نصًا قصيرًا يظهر إذا كان المتصفح لا يدعم تشغيل الفيديو.',
        page('Video', write),
      ),
      // HTML, group 6 (lessons 24–34): Form.
      task(
        23,
        'Build a sign-up form: a form with a text field for the name and an email field, each with a label that points to its field with the for attribute.',
        'اكتب form للتسجيل: أضف «form» فيه «input» للاسم نوعه «text»، و«input» للـ email نوعه «email». ولكل «input» أضف «label» مرتبطًا به باستخدام الـ attribute «for».',
        page('Sign up', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        24,
        'Help the user fill the form: make one field required, give a field a placeholder hint, and give a field a starting value.',
        'سهّل على المستخدم ملء الـ form: اجعل أحد الـ inputs مطلوبًا باستخدام «required»، وأضف «placeholder» إلى «input»، وضع قيمة تظهر من البداية في «input» باستخدام «value».',
        page(
          'Form hints',
          '    <form>\n      <input type="text">\n' + write + '\n    </form>',
        ),
      ),
      task(
        25,
        'Prepare a form to be sent: give the form an action and method="post", add at least two fields, and give every field a name.',
        'جهّز الـ form للإرسال: أضف إلى الـ «form» الـ attribute «action» و«method="post"»، ثم ضع بداخله اثنين على الأقل من الـ inputs، ولكل منهما «name».',
        page('Send a form', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        26,
        'Try more input types: add fields of type hidden, color, range and number, and a reset field that clears the form.',
        'جرّب أنواعًا أخرى من الـ «input»: استخدم «hidden» و«color» و«range» و«number»، ثم أضف «input» نوعه «reset» ليعيد الـ form إلى قيمه الأولى.',
        page('Input types', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        27,
        'Control the fields: add one readonly field, one disabled field and one field with autofocus.',
        'تحكّم في الـ inputs: أضف «input» له «readonly» حتى لا يغيّر المستخدم قيمته، و«input» له «disabled» حتى لا يمكن استخدامه، و«input» له «autofocus» ليكون جاهزًا للكتابة عند فتح الصفحة.',
        page('Field states', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        28,
        'Ask with choices: add at least two radio buttons for one question and at least two checkboxes for another, with one choice checked at the start.',
        'اكتب أسئلة باختيارات: اثنان على الأقل من نوع «radio» لسؤال، واثنان على الأقل من نوع «checkbox» لسؤال آخر. واجعل أحد الاختيارات محددًا من البداية باستخدام «checked».',
        page('Choices', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        29,
        'Collect feedback: a select list with at least three options and a textarea with a rows attribute for the message.',
        'اطلب رأي المستخدم: أضف «select» فيه ثلاثة «option» على الأقل، و«textarea» لكتابة الرسالة له الـ attribute «rows».',
        page('Feedback', '    <form>\n' + write + '\n    </form>'),
      ),
      task(
        30,
        'Build a search form: fields of type search, url and time, and a datalist with at least two options that a field uses through its list attribute.',
        'اكتب form للبحث: أضف «input» من كل نوع من الأنواع التالية: «search» و«url» و«time». ثم أضف «datalist» فيه اثنان على الأقل من نوع «option»، واربطه بـ «input» باستخدام الـ attribute «list».',
        page('Search', '    <form>\n' + write + '\n    </form>'),
      ),
      // HTML, group 7 (lessons 35–37): iFrame, ARIA.
      task(
        31,
        'Make the page easier to use with a screen reader: give the nav an aria-label, use exactly one main element, and give an icon-only button an aria-label.',
        'اجعل الصفحة أسهل لمن يستخدم screen reader: أضف «aria-label» إلى الـ «nav»، واستخدم «main» واحدًا فقط، وأضف «aria-label» إلى «button» ليس فيه إلا icon.',
        page(
          'Accessible page',
          '    <nav>\n      <a href="#">Home</a>\n    </nav>\n' + write,
        ),
      ),
      task(
        32,
        'Describe the page to assistive technology: hide a decorative icon in a span with aria-hidden="true", give an icon-only link an aria-label, and add a div with aria-live="polite" for status messages.',
        'استخدم الـ ARIA attributes: ضع icon للزينة داخل «span» له «aria-hidden="true"» حتى لا يقرأها الـ screen reader، وأضف «aria-label» إلى رابط ليس فيه إلا icon، ثم أضف «div» له «aria-live="polite"» لتظهر فيه رسائل الحالة.',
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
