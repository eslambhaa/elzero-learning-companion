// The Reactjs course's on-platform exercises: one per React assignment slot
// of the content inventory (8, for lessons 1 to 10; the later groups of the
// course have no assignments in the inventory yet), with its task text,
// starter and check criteria. Each is our own exercise, written by Elzero
// Learning Companion from the group and lesson titles only (#9 rights rule):
// it is not Elzero's assignment text, and the page says so. The reference
// solutions are test fixtures only (apps/web/test-fixtures), never shipped.
// Pending the owner's content review, like the HTML exercises.
//
// Plain data: assignment-tasks.ts and assignment-checks.ts parse it into the
// committed catalogs. Assignments 5 and 6 keep the criterion ids of their
// first release (#125 125b); every other id starts with react-NN-.
//
// In a text, «code» is a piece of code; the Arabic text isolates it. The
// check renders a component once, so no exercise needs a click or an effect.

import { arabicText, englishText } from './exercise-text.js';

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type ReactAssignment = {
  assignmentKey: string;
  en: string;
  ar: string;
  starter: { html: string; css: string; script: string };
  criteria: RawCriterion[];
};

const renders = (
  id: string,
  component: string,
  props: Raw,
  check: Raw,
  en: string,
  ar: string,
): RawCriterion => ({
  id,
  en: englishText(en),
  ar: arabicText(ar),
  check: { kind: 'react-render', component, props, check },
});
const count = (tag: string, n: number, within?: string): Raw => ({
  kind: 'element-count',
  tag,
  min: n,
  max: n,
  ...(within && { within }),
});
const is = (rest: Raw): Raw => ({ kind: 'element-is', ...rest });

const lines = (...rows: string[]) => `${rows.join('\n')}\n`;
const write = '// Write your code here';
const a = (
  n: number,
  en: string,
  ar: string,
  script: string,
  criteria: RawCriterion[],
): ReactAssignment => ({
  assignmentKey: `reactjs.assignment-0${n}`,
  en: englishText(en),
  ar: arabicText(ar),
  starter: { html: '', css: '', script },
  criteria: criteria.map((one) => ({
    ...one,
    id: /^react-/.test(one.id) ? one.id : `react-0${n}-${one.id}`,
  })),
});

export const reactAssignments: ReactAssignment[] = [
  // Group 1, lessons 1–6: Introduction And Setup.
  a(
    1,
    'Your first React app: «App» is the component that React shows first. Make it return an «h1» with the text «Hello React».',
    'اكتب أول React app لك: «App» هو الـ component الذي يظهر أولًا في الصفحة. اجعله يُرجع «h1» نصه «Hello React».',
    lines(
      'export default function App() {',
      `  ${write}`,
      '  return null;',
      '}',
    ),
    [
      renders(
        'one-h1',
        'App',
        {},
        count('h1', 1),
        '«App» renders one «h1»',
        '«App» يعرض «h1» واحدًا فقط',
      ),
      renders(
        'text',
        'App',
        {},
        is({ tag: 'h1', text: 'Hello React' }),
        'The «h1» says «Hello React»',
        'نص الـ «h1» هو «Hello React»',
      ),
    ],
  ),
  a(
    2,
    'Use what a package gives you: import «Fragment» from the «react» package, and use it in «App» to return two elements next to each other: an «h1» with «My packages» and a «p» with «react and react-dom». Do not wrap them in a «div».',
    'استخدم «Fragment»: أضف «import» لـ «Fragment» من الـ package «react»، ثم استخدمه في «App» لتُرجع اثنين من الـ elements بدون parent إضافي: «h1» نصه «My packages»، و«p» نصها «react and react-dom». لا تستخدم «div» حولهما.',
    lines(
      '// Import from the package here',
      '',
      'export default function App() {',
      `  ${write}`,
      '  return null;',
      '}',
    ),
    [
      renders(
        'h1',
        'App',
        {},
        is({ tag: 'h1', text: 'My packages' }),
        'The «h1» says «My packages»',
        'نص الـ «h1» هو «My packages»',
      ),
      renders(
        'p',
        'App',
        {},
        is({ tag: 'p', text: 'react and react-dom' }),
        'The «p» says «react and react-dom»',
        'نص الـ «p» هو «react and react-dom»',
      ),
      renders(
        'no-div',
        'App',
        {},
        is({ tag: 'div', count: 0 }),
        'There is no «div» around them',
        'لا يوجد «div» حول الـ elements',
      ),
    ],
  ),
  a(
    3,
    'Repair «App.jsx»: the page of this project is empty, because the component has the wrong name and never returns its elements. Name it «App», with a capital letter, make it return the «main» element, and export it as the default.',
    'أصلح الكود في «App.jsx»: الصفحة فارغة لأن اسم الـ component مكتوب بحرف صغير، ولأنه لا يستخدم «return». اجعل اسمه «App» بحرف كبير، واجعله يُرجع الـ «main»، ثم أضف له «export default».',
    lines(
      'function app() {',
      '  <main>',
      '    <h1>My project</h1>',
      '  </main>;',
      '}',
    ),
    [
      renders(
        'main',
        'App',
        {},
        count('main', 1),
        '«App» renders one «main»',
        '«App» يعرض «main» واحدًا فقط',
      ),
      renders(
        'inside',
        'App',
        {},
        count('h1', 1, 'main'),
        'The «h1» is inside «main»',
        'الـ «h1» موجود داخل «main»',
      ),
      renders(
        'text',
        'App',
        {},
        is({ tag: 'h1', text: 'My project' }),
        'The «h1» says «My project»',
        'نص الـ «h1» هو «My project»',
      ),
    ],
  ),
  a(
    4,
    'Clean up the example that a new project starts with: remove the button, change the heading to «My first app», and list three files of the project in a «ul», in this order: «package.json», «index.html», «src/main.jsx».',
    'عدّل المثال الذي يبدأ به أي مشروع React جديد: احذف الـ «button»، واجعل نص الـ «h1» هو «My first app». ثم اعرض في «ul» أسماء ثلاثة من ملفات المشروع بهذا الترتيب: «package.json» ثم «index.html» ثم «src/main.jsx».',
    lines(
      "import { useState } from 'react';",
      '',
      'export default function App() {',
      '  const [count, setCount] = useState(0);',
      '',
      '  return (',
      '    <>',
      '      <h1>Get started</h1>',
      '      <button onClick={() => setCount(count + 1)}>Count is {count}</button>',
      '    </>',
      '  );',
      '}',
    ),
    [
      renders(
        'no-button',
        'App',
        {},
        is({ tag: 'button', count: 0 }),
        'The button is gone',
        'الـ «button» لم يعد موجودًا',
      ),
      renders(
        'h1',
        'App',
        {},
        is({ tag: 'h1', text: 'My first app' }),
        'The «h1» says «My first app»',
        'نص الـ «h1» هو «My first app»',
      ),
      renders(
        'three',
        'App',
        {},
        count('li', 3, 'ul'),
        'The «ul» has three «li» elements',
        'في الـ «ul» ثلاثة elements من نوع «li»',
      ),
      renders(
        'first',
        'App',
        {},
        is({ tag: 'li', nth: 1, text: 'package.json' }),
        'The first one says «package.json»',
        'نص أول «li» هو «package.json»',
      ),
      renders(
        'last',
        'App',
        {},
        is({ tag: 'li', nth: 3, text: 'src/main.jsx' }),
        'The third one says «src/main.jsx»',
        'نص ثالث «li» هو «src/main.jsx»',
      ),
    ],
  ),
  // Group 2, lessons 7–10: JSX And Components.
  a(
    5,
    'Put JavaScript inside JSX: «Greeting» gets a «name». Return one «h1» that says "«Hello, »" and then the name, so the name «Sara» gives «Hello, Sara».',
    'استخدم JavaScript داخل الـ JSX: الـ component «Greeting» يستقبل prop اسمها «name». اجعله يُرجع «h1» واحدًا نصه «Hello, » ثم الاسم. مثلًا، إذا كان الاسم «Sara» يظهر «Hello, Sara».',
    lines('function Greeting({ name }) {', `  ${write}`, '  return null;', '}'),
    [
      {
        id: 'react-greeting-one-h1',
        en: 'Greeting with a name renders one h1 heading',
        ar: arabicText('الـ component «Greeting» يعرض «h1» واحدًا فقط'),
        check: {
          kind: 'react-render',
          component: 'Greeting',
          props: { name: 'Sara' },
          check: { kind: 'element-count', tag: 'h1', min: 1, max: 1 },
        },
      },
      {
        id: 'react-greeting-h1-text',
        en: 'The h1 heading of Greeting has text',
        ar: arabicText('الـ «h1» في «Greeting» فيه نص'),
        check: {
          kind: 'react-render',
          component: 'Greeting',
          props: { name: 'Sara' },
          check: { kind: 'element-text', tag: 'h1' },
        },
      },
      renders(
        'react-greeting-sara',
        'Greeting',
        { name: 'Sara' },
        is({ tag: 'h1', text: 'Hello, Sara' }),
        'With the name «Sara» it says «Hello, Sara»',
        'إذا كان الاسم «Sara» يظهر «Hello, Sara»',
      ),
      renders(
        'react-greeting-omar',
        'Greeting',
        { name: 'Omar' },
        is({ tag: 'h1', text: 'Hello, Omar' }),
        'With the name «Omar» it says «Hello, Omar»',
        'إذا كان الاسم «Omar» يظهر «Hello, Omar»',
      ),
    ],
  ),
  a(
    6,
    'Turn an array into JSX: «ItemList» gets an array called «items». Return a «ul» with one «li» for each item, using «map()», and give every «li» a «key».',
    'اعرض array باستخدام «map()»: الـ component «ItemList» يستقبل array اسمها «items». اجعله يُرجع «ul» فيه «li» لكل item، وأضف «key» إلى كل «li».',
    lines(
      'function ItemList({ items }) {',
      `  ${write}`,
      '  return null;',
      '}',
    ),
    [
      {
        id: 'react-item-list-three-items',
        en: 'ItemList with three items renders three li elements in a ul',
        ar: arabicText(
          'إذا كان في «items» ثلاث قيم، يعرض «ItemList» ثلاثة elements من نوع «li» داخل «ul»',
        ),
        check: {
          kind: 'react-render',
          component: 'ItemList',
          props: { items: ['Tea', 'Milk', 'Bread'] },
          check: {
            kind: 'element-count',
            tag: 'li',
            min: 3,
            max: 3,
            within: 'ul',
          },
        },
      },
      renders(
        'react-item-list-first',
        'ItemList',
        { items: ['Tea', 'Milk', 'Bread'] },
        is({ tag: 'li', nth: 1, text: 'Tea' }),
        'The first «li» says «Tea»',
        'نص أول «li» هو «Tea»',
      ),
      renders(
        'react-item-list-two',
        'ItemList',
        { items: ['HTML', 'CSS'] },
        is({ tag: 'li', count: 2 }),
        'With two items it renders two «li» elements',
        'إذا كان في «items» قيمتان، يعرض اثنين من الـ «li»',
      ),
    ],
  ),
  a(
    7,
    'Read an object inside JSX: «ProductCard» shows «product». Return a «div» holding an «img» with the image as «src» and the name as «alt», an «h2» with the name, and a «p» with the class «price» that shows the price after the discount, like «450 EGP». Take every value from the object.',
    'استخدم object داخل الـ JSX: الـ component «ProductCard» يعرض بيانات «product». اجعله يُرجع «div» بداخله: «img» لها «src» فيه الـ image و«alt» فيه الـ name، ثم «h2» فيه الـ name، ثم «p» لها الـ class «price» وفيها السعر بعد طرح الـ discount، مثل «450 EGP». خذ كل القيم من الـ object.',
    lines(
      'const product = {',
      "  name: 'Headphones',",
      "  image: 'headphones.png',",
      '  price: 500,',
      '  discount: 50,',
      '};',
      '',
      'function ProductCard() {',
      `  ${write}`,
      '  return null;',
      '}',
    ),
    [
      renders(
        'src',
        'ProductCard',
        {},
        is({ tag: 'img', attribute: 'src', value: 'headphones.png' }),
        'The image has «src="headphones.png"»',
        'الصورة لها «src="headphones.png"»',
      ),
      renders(
        'alt',
        'ProductCard',
        {},
        is({ tag: 'img', attribute: 'alt', value: 'Headphones' }),
        'The image has «alt="Headphones"»',
        'الصورة لها «alt="Headphones"»',
      ),
      renders(
        'name',
        'ProductCard',
        {},
        is({ tag: 'h2', text: 'Headphones' }),
        'The «h2» says «Headphones»',
        'نص الـ «h2» هو «Headphones»',
      ),
      renders(
        'price',
        'ProductCard',
        {},
        is({ tag: 'p', class: 'price', text: '450 EGP' }),
        '«p.price» says «450 EGP»',
        'نص «p.price» هو «450 EGP»',
      ),
    ],
  ),
  a(
    8,
    'Build a page from separate components: «Header» returns a «header» with an «h1» that says «My shop», «Footer» returns a «footer» with a «p» that says «Thank you», and «App» shows «Header», then a «main» with any text, then «Footer». In a project each component gets a file of its own; here all three are in one file, so they need no «import».',
    'قسّم الصفحة إلى components: الـ component «Header» يُرجع «header» فيه «h1» نصه «My shop». والـ component «Footer» يُرجع «footer» فيه «p» نصها «Thank you». والـ component «App» يعرض «Header»، ثم «main» فيه أي نص، ثم «Footer». في المشروع الحقيقي يكون كل component في ملف منفصل، لكن هنا اكتبها كلها في ملف واحد، فلن تحتاج إلى «import».',
    lines(write),
    [
      renders(
        'header',
        'Header',
        {},
        count('h1', 1, 'header'),
        '«Header» renders a «header» with one «h1»',
        '«Header» يعرض «header» فيه «h1» واحد فقط',
      ),
      renders(
        'title',
        'Header',
        {},
        is({ tag: 'h1', text: 'My shop' }),
        'Its «h1» says «My shop»',
        'نص الـ «h1» هو «My shop»',
      ),
      renders(
        'footer',
        'Footer',
        {},
        count('p', 1, 'footer'),
        '«Footer» renders a «footer» with one «p»',
        '«Footer» يعرض «footer» فيه «p» واحدة فقط',
      ),
      renders(
        'thanks',
        'Footer',
        {},
        is({ tag: 'p', text: 'Thank you' }),
        'Its «p» says «Thank you»',
        'نص الـ «p» هو «Thank you»',
      ),
      renders(
        'app-header',
        'App',
        {},
        count('header', 1),
        '«App» shows the header once',
        '«App» يعرض «header» مرة واحدة',
      ),
      renders(
        'app-main',
        'App',
        {},
        { kind: 'element-text', tag: 'main' },
        '«App» has a «main» with text',
        '«App» فيه «main» وبداخله نص',
      ),
      renders(
        'app-footer',
        'App',
        {},
        count('footer', 1),
        '«App» shows the footer once',
        '«App» يعرض «footer» مرة واحدة',
      ),
    ],
  ),
];
