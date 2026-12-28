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

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type ReactAssignment = {
  assignmentKey: string;
  en: string;
  ar: string;
  starter: { html: string; css: string; script: string };
  criteria: RawCriterion[];
};

const english = (text: string) => text.replace(/[«»]/g, '');
const arabic = (text: string) =>
  text.replace(/«/g, '\u2066').replace(/»/g, '\u2069');

const renders = (
  id: string,
  component: string,
  props: Raw,
  check: Raw,
  en: string,
  ar: string,
): RawCriterion => ({
  id,
  en: english(en),
  ar: arabic(ar),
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
  en: english(en),
  ar: arabic(ar),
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
    'أول تطبيق React لك: «App» هو المكوّن الذي يعرضه React أولًا. اجعله يُرجع عنوان «h1» نصه «Hello React».',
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
        '«App» يعرض «h1» واحدًا',
      ),
      renders(
        'text',
        'App',
        {},
        is({ tag: 'h1', text: 'Hello React' }),
        'The «h1» says «Hello React»',
        'الـ «h1» نصه «Hello React»',
      ),
    ],
  ),
  a(
    2,
    'Use what a package gives you: import «Fragment» from the «react» package, and use it in «App» to return two elements next to each other: an «h1» with «My packages» and a «p» with «react and react-dom». Do not wrap them in a «div».',
    'استخدم ما تقدمه الحزمة: استورد «Fragment» من حزمة «react»، واستخدمه في «App» لإرجاع عنصرين متجاورين: «h1» نصه «My packages» و«p» نصها «react and react-dom». لا تضعهما داخل «div».',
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
        'الـ «h1» نصه «My packages»',
      ),
      renders(
        'p',
        'App',
        {},
        is({ tag: 'p', text: 'react and react-dom' }),
        'The «p» says «react and react-dom»',
        'الـ «p» نصها «react and react-dom»',
      ),
      renders(
        'no-div',
        'App',
        {},
        is({ tag: 'div', count: 0 }),
        'There is no «div» around them',
        'لا يوجد «div» حولهما',
      ),
    ],
  ),
  a(
    3,
    'Repair «App.jsx»: the page of this project is empty, because the component has the wrong name and never returns its elements. Name it «App», with a capital letter, make it return the «main» element, and export it as the default.',
    'أصلِح «App.jsx»: صفحة هذا المشروع فارغة لأن اسم المكوّن خطأ ولأنه لا يُرجع عناصره. سمِّه «App» بحرف كبير، واجعله يُرجع عنصر «main»، وصدّره كـ default.',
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
        '«App» يعرض «main» واحدًا',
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
        'الـ «h1» نصه «My project»',
      ),
    ],
  ),
  a(
    4,
    'Clean up the example that a new project starts with: remove the button, change the heading to «My first app», and list three files of the project in a «ul», in this order: «package.json», «index.html», «src/main.jsx».',
    'نظّف المثال الذي يبدأ به أي مشروع جديد: احذف الزر، وغيّر العنوان إلى «My first app»، واعرض ثلاثة من ملفات المشروع في «ul» بهذا الترتيب: «package.json» ثم «index.html» ثم «src/main.jsx».',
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
        'الزر لم يعد موجودًا',
      ),
      renders(
        'h1',
        'App',
        {},
        is({ tag: 'h1', text: 'My first app' }),
        'The «h1» says «My first app»',
        'الـ «h1» نصه «My first app»',
      ),
      renders(
        'three',
        'App',
        {},
        count('li', 3, 'ul'),
        'The «ul» has three «li» elements',
        'في الـ «ul» ثلاثة عناصر «li»',
      ),
      renders(
        'first',
        'App',
        {},
        is({ tag: 'li', nth: 1, text: 'package.json' }),
        'The first one says «package.json»',
        'الأول نصه «package.json»',
      ),
      renders(
        'last',
        'App',
        {},
        is({ tag: 'li', nth: 3, text: 'src/main.jsx' }),
        'The third one says «src/main.jsx»',
        'الثالث نصه «src/main.jsx»',
      ),
    ],
  ),
  // Group 2, lessons 7–10: JSX And Components.
  a(
    5,
    'Put JavaScript inside JSX: «Greeting» gets a «name». Return one «h1» that says «Hello, » and then the name, so the name «Sara» gives «Hello, Sara».',
    'ضع JavaScript داخل JSX: المكوّن «Greeting» يستقبل «name». أرجِع «h1» واحدًا يقول «Hello, » ثم الاسم، فيعطي الاسم «Sara» النص «Hello, Sara».',
    lines('function Greeting({ name }) {', `  ${write}`, '  return null;', '}'),
    [
      {
        id: 'react-greeting-one-h1',
        en: 'Greeting with a name renders one h1 heading',
        ar: 'المكوّن Greeting مع اسم يعرض عنوان h1 واحدًا',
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
        ar: 'عنوان h1 في المكوّن Greeting فيه نص',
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
        'مع الاسم «Sara» يقول «Hello, Sara»',
      ),
      renders(
        'react-greeting-omar',
        'Greeting',
        { name: 'Omar' },
        is({ tag: 'h1', text: 'Hello, Omar' }),
        'With the name «Omar» it says «Hello, Omar»',
        'مع الاسم «Omar» يقول «Hello, Omar»',
      ),
    ],
  ),
  a(
    6,
    'Turn an array into JSX: «ItemList» gets an array called «items». Return a «ul» with one «li» for each item, using «map()», and give every «li» a «key».',
    'حوّل المصفوفة إلى JSX: المكوّن «ItemList» يستقبل مصفوفة اسمها «items». أرجِع «ul» فيها «li» لكل عنصر باستخدام «map()»، وأعطِ كل «li» خاصية «key».',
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
        ar: 'المكوّن ItemList مع ثلاثة عناصر يعرض ثلاثة عناصر li داخل ul',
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
        'أول «li» نصها «Tea»',
      ),
      renders(
        'react-item-list-two',
        'ItemList',
        { items: ['HTML', 'CSS'] },
        is({ tag: 'li', count: 2 }),
        'With two items it renders two «li» elements',
        'مع عنصرين يعرض عنصرين «li»',
      ),
    ],
  ),
  a(
    7,
    'Read an object inside JSX: «ProductCard» shows «product». Return a «div» holding an «img» with the image as «src» and the name as «alt», an «h2» with the name, and a «p» with the class «price» that shows the price after the discount, like «450 EGP». Take every value from the object.',
    'اقرأ كائنًا داخل JSX: المكوّن «ProductCard» يعرض «product». أرجِع «div» بداخله «img» لها الصورة في «src» والاسم في «alt»، و«h2» فيها الاسم، و«p» لها الصنف «price» تعرض السعر بعد الخصم مثل «450 EGP». خذ كل القيم من الكائن.',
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
        'الـ «h2» نصه «Headphones»',
      ),
      renders(
        'price',
        'ProductCard',
        {},
        is({ tag: 'p', class: 'price', text: '450 EGP' }),
        '«p.price» says «450 EGP»',
        '«p.price» نصها «450 EGP»',
      ),
    ],
  ),
  a(
    8,
    'Build a page from separate components: «Header» returns a «header» with an «h1» that says «My shop», «Footer» returns a «footer» with a «p» that says «Thank you», and «App» shows «Header», then a «main» with any text, then «Footer». In a project each component gets a file of its own; here all three are in one file, so they need no «import».',
    'ابنِ صفحة من مكوّنات منفصلة: «Header» يُرجع «header» فيه «h1» نصه «My shop»، و«Footer» يُرجع «footer» فيه «p» نصها «Thank you»، و«App» يعرض «Header» ثم «main» فيه أي نص ثم «Footer». في المشروع يكون لكل مكوّن ملف خاص به، أما هنا فالثلاثة في ملف واحد ولا تحتاج إلى «import».',
    lines(write),
    [
      renders(
        'header',
        'Header',
        {},
        count('h1', 1, 'header'),
        '«Header» renders a «header» with one «h1»',
        '«Header» يعرض «header» فيه «h1» واحد',
      ),
      renders(
        'title',
        'Header',
        {},
        is({ tag: 'h1', text: 'My shop' }),
        'Its «h1» says «My shop»',
        'الـ «h1» نصه «My shop»',
      ),
      renders(
        'footer',
        'Footer',
        {},
        count('p', 1, 'footer'),
        '«Footer» renders a «footer» with one «p»',
        '«Footer» يعرض «footer» فيه «p» واحدة',
      ),
      renders(
        'thanks',
        'Footer',
        {},
        is({ tag: 'p', text: 'Thank you' }),
        'Its «p» says «Thank you»',
        'الـ «p» نصها «Thank you»',
      ),
      renders(
        'app-header',
        'App',
        {},
        count('header', 1),
        '«App» shows the header once',
        '«App» يعرض الـ header مرة واحدة',
      ),
      renders(
        'app-main',
        'App',
        {},
        { kind: 'element-text', tag: 'main' },
        '«App» has a «main» with text',
        '«App» فيه «main» وبه نص',
      ),
      renders(
        'app-footer',
        'App',
        {},
        count('footer', 1),
        '«App» shows the footer once',
        '«App» يعرض الـ footer مرة واحدة',
      ),
    ],
  ),
];
