// The CSS course's on-platform exercises: one per CSS assignment slot of the
// content inventory, in lesson order, with its task text, starter and check
// criteria. Each is our own exercise, written by Elzero Learning Companion
// from the group and lesson titles only (#9 rights rule): it is not Elzero's
// assignment text, and the page says so. The page (HTML) is given and the
// learner writes the CSS, unless the task asks for a class or an id. The
// reference solutions are test fixtures only (apps/web/test-fixtures), never
// shipped. Pending the owner's content review, like the HTML exercises.
//
// Plain data: assignment-tasks.ts and assignment-checks.ts parse it into the
// committed catalogs. Every criterion id starts with css-NN- (the assignment
// number), so no id is shared.
//
// In a text, {code} is a piece of code. The Arabic text isolates it, so its
// dots, hashes and colons stay in place in a right-to-left line.

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type CssAssignment = {
  assignmentKey: string;
  en: string;
  ar: string;
  starter: { html: string; css: string; script: string };
  criteria: RawCriterion[];
};

const english = (text: string) => text.replace(/[{}]/g, '');
const arabic = (text: string) =>
  text.replace(/\{/g, '\u2066').replace(/\}/g, '\u2069');

// What the browser computes for the colour names the tasks use.
const colors: Record<string, string> = {
  black: 'rgb(0, 0, 0)',
  blue: 'rgb(0, 0, 255)',
  crimson: 'rgb(220, 20, 60)',
  gold: 'rgb(255, 215, 0)',
  gray: 'rgb(128, 128, 128)',
  green: 'rgb(0, 128, 0)',
  navy: 'rgb(0, 0, 128)',
  orange: 'rgb(255, 165, 0)',
  purple: 'rgb(128, 0, 128)',
  red: 'rgb(255, 0, 0)',
  teal: 'rgb(0, 128, 128)',
  tomato: 'rgb(255, 99, 71)',
  white: 'rgb(255, 255, 255)',
  yellow: 'rgb(255, 255, 0)',
};

// A target: tag, .class, #id, ::pseudo and @n (the nth one on the page).
const targetPattern =
  /^([a-z][a-z0-9]*)?(?:\.([\w-]+))?(?:#([\w-]+))?(?:::([\w-]+))?(?:@(\d+))?$/;
const on = (target: string): Raw => {
  const [, tag, name, id, pseudo, nth] = targetPattern.exec(target)!;
  return {
    ...(tag && { tag }),
    ...(name && { class: name }),
    ...(id && { id }),
    ...(pseudo && { pseudo }),
    ...(nth && { nth: Number(nth) }),
  };
};
const computed = (target: string, property: string, rest: Raw): Raw => ({
  kind: 'css-computed',
  ...on(target),
  property,
  ...rest,
});
const rule = (rest: Raw): Raw => ({ kind: 'css-rule', ...rest });

const c = (id: string, en: string, ar: string, check: Raw): RawCriterion => ({
  id,
  en: english(en),
  ar: arabic(ar),
  check,
});
// The element has this declaration. Its computed value is the one written,
// or `property` and `value` when the browser computes another one.
const is = (
  id: string,
  target: string,
  shown: string,
  as?: { property?: string; value?: string | string[] },
): RawCriterion => {
  const colon = shown.indexOf(':');
  const property = as?.property ?? shown.slice(0, colon).trim();
  const value = as?.value ?? shown.slice(colon + 1).trim();
  const values = (Array.isArray(value) ? value : [value]).map(
    (v) => colors[v] ?? v,
  );
  const [bare, nth] = target.split('@');
  return c(
    id,
    `{${bare}}${nth ? ` number ${nth}` : ''} has {${shown}}`,
    `{${bare}}${nth ? ` رقم ${nth}` : ''} له {${shown}}`,
    computed(target, property, { values }),
  );
};

const css = '/* Write your CSS here */\n';
const lines = (...rows: string[]) => `${rows.join('\n')}\n`;
const a = (
  n: number,
  en: string,
  ar: string,
  html: string,
  criteria: RawCriterion[],
): CssAssignment => {
  const nn = String(n).padStart(2, '0');
  return {
    assignmentKey: `css.assignment-${nn}`,
    en: english(en),
    ar: arabic(ar),
    starter: { html, css, script: '' },
    criteria: criteria.map((one) => ({ ...one, id: `css-${nn}-${one.id}` })),
  };
};

export const cssAssignments: CssAssignment[] = [
  // Group 1, lessons 1–4: Elements And Naming.
  a(
    1,
    'Style elements by their tag name: make the {h1} heading blue and every paragraph ({p}) green.',
    'نسّق العناصر باسم التاج: اجعل عنوان {h1} أزرق ({blue})، واجعل كل الفقرات ({p}) خضراء ({green}).',
    lines(
      '<h1>My first styles</h1>',
      '<p>CSS gives the page its look.</p>',
      '<p>HTML gives it its structure.</p>',
    ),
    [is('h1', 'h1', 'color: blue'), is('p', 'p', 'color: green')],
  ),
  a(
    2,
    'Style elements by class: give every element with the class {note} a {yellow} background and {navy} text. The other paragraph keeps its own look.',
    'نسّق العناصر بالصنف: أعطِ كل عنصر له الصنف {note} خلفية {yellow} ونصًا {navy}. تبقى الفقرة الأخرى كما هي.',
    lines(
      '<p class="note">Bring your laptop.</p>',
      '<p>The lesson starts at five.</p>',
      '<p class="note">Bring a notebook.</p>',
    ),
    [
      is('background', '.note', 'background-color: yellow'),
      is('color', '.note', 'color: navy'),
      c(
        'other',
        'The paragraph without the class has no {yellow} background',
        'الفقرة التي ليس لها الصنف خلفيتها ليست {yellow}',
        computed('p@2', 'background-color', { not: [colors.yellow] }),
      ),
    ],
  ),
  a(
    3,
    'Style one element by its id: make {#main-title} {tomato} with a {font-size} of {40px}.',
    'نسّق عنصرًا واحدًا بالـ id: اجعل لون {#main-title} هو {tomato} وحجم خطه {40px}.',
    lines(
      '<h1 id="main-title">Welcome</h1>',
      '<h2>Another heading, left as it is</h2>',
    ),
    [
      is('color', '#main-title', 'color: tomato'),
      is('size', '#main-title', 'font-size: 40px'),
    ],
  ),
  a(
    4,
    'Choose clear names: in the HTML, give the {div} the class {user-card} and the heading inside it the class {user-name}. Then give {.user-card} a {white} text on a {teal} background, and make {.user-name} {gold}.',
    'اختر أسماء واضحة: في الـ HTML أعطِ عنصر {div} الصنف {user-card}، وأعطِ العنوان الذي بداخله الصنف {user-name}. ثم اجعل نص {.user-card} {white} على خلفية {teal}، ولون {.user-name} هو {gold}.',
    lines(
      '<div>',
      '  <h3>Mona Ali</h3>',
      '  <p>Front-end student</p>',
      '</div>',
    ),
    [
      is('card-color', 'div.user-card', 'color: white'),
      is('card-background', 'div.user-card', 'background-color: teal'),
      is('name-color', 'h3.user-name', 'color: gold'),
      c(
        'tags-closed',
        'Every tag you open has its closing tag, in the right order',
        'كل تاج تفتحه له تاج إغلاق، وبالترتيب الصحيح',
        { kind: 'tags-closed' },
      ),
    ],
  ),
  a(
    5,
    'Draw a box: give {.box} a {width} of {200px}, a {height} of {100px} and an {orange} background.',
    'ارسم صندوقًا: أعطِ {.box} عرضًا ({width}) قدره {200px} وارتفاعًا ({height}) قدره {100px} وخلفية {orange}.',
    lines('<div class="box"></div>'),
    [
      is('width', '.box', 'width: 200px'),
      is('height', '.box', 'height: 100px'),
      is('background', '.box', 'background-color: orange'),
    ],
  ),
  a(
    6,
    'One element can have two classes: write one rule that makes {.text} {purple}, and another that gives {.big} a {font-size} of {30px}.',
    'يمكن أن يكون للعنصر صنفان: اكتب قاعدة تجعل لون {.text} هو {purple}، وقاعدة أخرى تعطي {.big} حجم خط {30px}.',
    lines(
      '<p class="text">Normal text</p>',
      '<p class="text big">Big text</p>',
    ),
    [
      is('color', '.text', 'color: purple'),
      is('size', '.big', 'font-size: 30px'),
      c(
        'normal',
        'The first paragraph is not {30px}',
        'حجم خط الفقرة الأولى ليس {30px}',
        computed('p@1', 'font-size', { not: ['30px'] }),
      ),
    ],
  ),
  // Group 2, lessons 5–8: Background, Margin, Padding.
  a(
    7,
    'Give {.hero} a {navy} background colour and the background image {url("stars.png")}, shown once with {no-repeat}. The image file does not load here: the check reads your code.',
    'أعطِ {.hero} لون خلفية {navy} وصورة خلفية {url("stars.png")} تظهر مرة واحدة باستخدام {no-repeat}. ملف الصورة لا يُحمَّل هنا: الفحص يقرأ الكود.',
    lines(
      '<div class="hero" style="height: 150px">',
      '  <h1>Hello</h1>',
      '</div>',
    ),
    [
      is('color', '.hero', 'background-color: navy'),
      c(
        'image',
        '{.hero} has a background image {stars.png}',
        '{.hero} له صورة خلفية {stars.png}',
        computed('.hero', 'background-image', { contains: 'stars.png' }),
      ),
      is('repeat', '.hero', 'background-repeat: no-repeat'),
    ],
  ),
  a(
    8,
    'Control the background of {.cover}: put it in the center with {background-position}, make it fill the box with {background-size: cover}, and keep it still while scrolling with {background-attachment: fixed}.',
    'تحكّم في خلفية {.cover}: ضعها في المنتصف باستخدام {background-position}، واجعلها تملأ الصندوق باستخدام {background-size: cover}، وثبّتها أثناء التمرير باستخدام {background-attachment: fixed}.',
    lines('<div class="cover" style="height: 200px">Cover</div>'),
    [
      is('position', '.cover', 'background-position: center', {
        value: ['50% 50%', 'center center'],
      }),
      is('size', '.cover', 'background-size: cover'),
      is('attachment', '.cover', 'background-attachment: fixed'),
    ],
  ),
  a(
    9,
    'Add space inside {.card}: {20px} at the top and bottom, and {40px} on the left and right.',
    'أضف مساحة داخلية في {.card}: {20px} من أعلى ومن أسفل، و{40px} من اليمين ومن اليسار.',
    lines('<div class="card">Space inside the box</div>'),
    [
      is('top', '.card', 'padding-top: 20px'),
      is('bottom', '.card', 'padding-bottom: 20px'),
      is('left', '.card', 'padding-left: 40px'),
      is('right', '.card', 'padding-right: 40px'),
    ],
  ),
  a(
    10,
    'Add space outside the boxes: give {.first} a bottom margin of {50px}, and move {.second} with a left margin of {80px}.',
    'أضف مساحة خارج الصناديق: أعطِ {.first} هامشًا سفليًا قدره {50px}، وحرّك {.second} بهامش أيسر قدره {80px}.',
    lines(
      '<div class="first">First box</div>',
      '<div class="second">Second box</div>',
    ),
    [
      is('first', '.first', 'margin-bottom: 50px'),
      is('second', '.second', 'margin-left: 80px'),
    ],
  ),
  // Group 3, lessons 9–12: Border, Outline, Display.
  a(
    11,
    'Frame {.box} with a solid {red} border of {3px}, except the bottom one: make it {dashed}. Then add a {solid} outline around the box.',
    'أحِط {.box} بإطار ({border}) متصل لونه {red} وسُمكه {3px}، ما عدا الحد السفلي: اجعله {dashed}. ثم أضف {outline} من نوع {solid} حول الصندوق.',
    lines('<div class="box">A framed box</div>'),
    [
      is('style', '.box', 'border-top-style: solid'),
      is('width', '.box', 'border-top-width: 3px'),
      is('color', '.box', 'border-top-color: red'),
      is('bottom', '.box', 'border-bottom-style: dashed'),
      is('outline', '.box', 'outline-style: solid'),
    ],
  ),
  a(
    12,
    'Change how the boxes are shown: make every {.item} {inline-block} with a {width} of {90px}, remove {.gone} from the page with {display}, and hide {.ghost} but keep its place.',
    'غيّر طريقة ظهور الصناديق: اجعل كل {.item} من نوع {inline-block} وعرضه {90px}، واحذف {.gone} من العرض باستخدام {display}، وأخفِ {.ghost} مع بقاء مكانه محجوزًا.',
    lines(
      '<span class="item">One</span>',
      '<span class="item">Two</span>',
      '<p class="gone">I take no space.</p>',
      '<p class="ghost">I am hidden, my place is not.</p>',
      '<p>The end</p>',
    ),
    [
      is('item-display', '.item', 'display: inline-block'),
      is('item-width', '.item', 'width: 90px'),
      is('gone', '.gone', 'display: none'),
      is('ghost', '.ghost', 'visibility: hidden'),
      c(
        'ghost-place',
        '{.ghost} keeps its place: it is not {display: none}',
        '{.ghost} يحتفظ بمكانه: ليس {display: none}',
        computed('.ghost', 'display', { not: ['none'] }),
      ),
    ],
  ),
  // Group 4, lessons 13–16: Nesting, Dimensions, Overflow.
  a(
    13,
    'Group and nest your selectors: make {h2}, {h3} and {h4} {teal} with one rule, then make only the links inside {.menu} {crimson}.',
    'اجمع المحددات وداخِلها: اجعل {h2} و{h3} و{h4} بلون {teal} في قاعدة واحدة، ثم اجعل الروابط التي داخل {.menu} فقط بلون {crimson}.',
    lines(
      '<h2>Two</h2>',
      '<h3>Three</h3>',
      '<h4>Four</h4>',
      '<div class="menu">',
      '  <a href="#">Home</a>',
      '  <a href="#">About</a>',
      '</div>',
      '<a href="#" class="outside">Outside the menu</a>',
    ),
    [
      is('h2', 'h2', 'color: teal'),
      is('h3', 'h3', 'color: teal'),
      is('h4', 'h4', 'color: teal'),
      c(
        'group',
        'One rule groups selectors with a comma',
        'قاعدة واحدة تجمع أكثر من محدد بفاصلة',
        rule({ uses: 'group', property: 'color' }),
      ),
      is('menu-1', 'a@1', 'color: crimson'),
      is('menu-2', 'a@2', 'color: crimson'),
      c(
        'outside',
        'The link outside the menu is not {crimson}',
        'الرابط خارج القائمة ليس بلون {crimson}',
        computed('.outside', 'color', { not: [colors.crimson] }),
      ),
    ],
  ),
  a(
    14,
    'Keep long text inside its box: give {.box} a {width} of {250px} and a {height} of {80px}, let it scroll up and down only when it needs to with {overflow-y}, and hide what goes out sideways with {overflow-x}.',
    'أبقِ النص الطويل داخل الصندوق: أعطِ {.box} عرضًا {250px} وارتفاعًا {80px}، واجعله يتمرّر رأسيًا عند الحاجة فقط باستخدام {overflow-y}، وأخفِ ما يخرج أفقيًا باستخدام {overflow-x}.',
    lines(
      '<div class="box">',
      '  A long text that does not fit in the box. A long text that does not',
      '  fit in the box. A long text that does not fit in the box. A long text',
      '  that does not fit in the box. A long text that does not fit in the box.',
      '</div>',
    ),
    [
      c(
        'width',
        'The rule for {.box} has {width: 250px}',
        'قاعدة {.box} فيها {width: 250px}',
        rule({ property: 'width', contains: '250px' }),
      ),
      is('height', '.box', 'height: 80px'),
      is('y', '.box', 'overflow-y: auto'),
      is('x', '.box', 'overflow-x: hidden'),
    ],
  ),
  // Group 5, lessons 17–21: Text Formatting.
  a(
    15,
    'Give the heading {.title} {navy} text and a {text-shadow} of your choice.',
    'اجعل نص العنوان {.title} بلون {navy}، وأعطه ظلًا ({text-shadow}) من اختيارك.',
    lines('<h1 class="title">Shadow play</h1>'),
    [
      is('color', '.title', 'color: navy'),
      c(
        'shadow',
        '{.title} has a {text-shadow}',
        '{.title} له {text-shadow}',
        computed('.title', 'text-shadow', { not: ['none'] }),
      ),
    ],
  ),
  a(
    16,
    'Align the text: center {.one}, push {.two} to the right, and make both edges of {.three} straight with {justify}.',
    'حاذِ النص: ضع نص {.one} في المنتصف، وادفع نص {.two} إلى اليمين، واجعل حافتي {.three} مستقيمتين باستخدام {justify}.',
    lines(
      '<p class="one">In the center</p>',
      '<p class="two">On the right</p>',
      '<p class="three">',
      '  A paragraph long enough to fill more than one line, so that you can see',
      '  how the browser stretches the words to make both of its edges straight.',
      '</p>',
    ),
    [
      is('one', '.one', 'text-align: center'),
      is('two', '.two', 'text-align: right'),
      is('three', '.three', 'text-align: justify'),
    ],
  ),
  a(
    17,
    'Change how the words look: remove the line under the link, put a line through {.old}, and show {.shout} in capital letters without changing the HTML.',
    'غيّر شكل الكلمات: أزل الخط تحت الرابط، وضع خطًا في وسط {.old}، واعرض {.shout} بحروف كبيرة دون تغيير الـ HTML.',
    lines(
      '<a href="#">Read more</a>',
      '<p class="old">100 EGP</p>',
      '<p class="shout">new price today</p>',
    ),
    [
      is('link', 'a', 'text-decoration: none', {
        property: 'text-decoration-line',
      }),
      is('old', '.old', 'text-decoration: line-through', {
        property: 'text-decoration-line',
      }),
      is('shout', '.shout', 'text-transform: uppercase'),
    ],
  ),
  a(
    18,
    'Space the text of {.wide}: {5px} between the letters and a {line-height} of {40px}. Then keep {.short} on one line and end it with three dots when it is too long.',
    'باعِد نص {.wide}: {5px} بين الحروف وارتفاع سطر ({line-height}) قدره {40px}. ثم أبقِ {.short} في سطر واحد ينتهي بثلاث نقاط عندما يطول.',
    lines(
      '<p class="wide">Give me some space</p>',
      '<p class="short" style="width: 150px">',
      '  This sentence is much longer than its box.',
      '</p>',
    ),
    [
      is('letters', '.wide', 'letter-spacing: 5px'),
      is('line', '.wide', 'line-height: 40px'),
      is('one-line', '.short', 'white-space: nowrap'),
      c(
        'cut',
        '{.short} hides the text that goes out of the box',
        '{.short} يخفي النص الذي يخرج من الصندوق',
        computed('.short', 'overflow-x', { values: ['hidden', 'clip'] }),
      ),
      is('dots', '.short', 'text-overflow: ellipsis'),
    ],
  ),
  // Group 6, lessons 22–26: Inheritance, Typography.
  a(
    19,
    'See what is inherited: give {.parent} {purple} text and a solid border. The text colour reaches the paragraph by itself; the border does not, so give the paragraph {border: inherit}.',
    'شاهد ما يُورَّث: أعطِ {.parent} نصًا بلون {purple} وإطارًا {solid}. لون النص يصل إلى الفقرة وحده، أما الإطار فلا، لذلك أعطِ الفقرة {border: inherit}.',
    lines('<div class="parent">', '  <p>I am the child.</p>', '</div>'),
    [
      is('color', '.parent', 'color: purple'),
      is('border', '.parent', 'border-top-style: solid'),
      is('child-color', 'p', 'color: purple'),
      is('child-border', 'p', 'border-top-style: solid'),
      c(
        'inherit',
        'A rule takes the border with {inherit}',
        'قاعدة تأخذ الإطار باستخدام {inherit}',
        rule({ property: 'border-top-style', contains: 'inherit' }),
      ),
    ],
  ),
  a(
    20,
    'Set the fonts: give the {body} the font {Arial} with {sans-serif} as a fallback, set the {html} font size to {20px}, and make the {h1} {2rem}, which is twice that size.',
    'حدّد الخطوط: أعطِ {body} الخط {Arial} مع البديل {sans-serif}، واجعل حجم خط {html} هو {20px}، واجعل حجم {h1} هو {2rem} أي ضعف هذا الحجم.',
    lines('<h1>Two rem</h1>', '<p>The text of the page</p>'),
    [
      c(
        'arial',
        '{body} uses the font {Arial}',
        '{body} يستخدم الخط {Arial}',
        computed('body', 'font-family', { contains: 'arial' }),
      ),
      c(
        'fallback',
        '{body} has the fallback {sans-serif}',
        '{body} له الخط البديل {sans-serif}',
        computed('body', 'font-family', { contains: 'sans-serif' }),
      ),
      is('html', 'html', 'font-size: 20px'),
      is('h1', 'h1', 'font-size: 2rem', { value: '40px' }),
      c(
        'rem',
        'A rule sets a font size in {rem}',
        'قاعدة تحدد حجم الخط بوحدة {rem}',
        rule({ property: 'font-size', contains: 'rem' }),
      ),
    ],
  ),
  a(
    21,
    'Style the type: make {.quote} {italic}, {.name} {small-caps}, and {.strong} bold with {font-weight: 700}. Show the hand cursor ({pointer}) on {.button}.',
    'نسّق الخط: اجعل {.quote} مائلًا ({italic})، و{.name} بحروف {small-caps}، و{.strong} عريضًا باستخدام {font-weight: 700}. وأظهر مؤشر اليد ({pointer}) على {.button}.',
    lines(
      '<p class="quote">Practice makes progress.</p>',
      '<p class="name">Sara Hassan</p>',
      '<p class="strong">Do not skip this.</p>',
      '<div class="button">Click me</div>',
    ),
    [
      is('quote', '.quote', 'font-style: italic'),
      is('name', '.name', 'font-variant: small-caps', {
        property: 'font-variant-caps',
      }),
      is('strong', '.strong', 'font-weight: 700'),
      is('cursor', '.button', 'cursor: pointer'),
    ],
  ),
  // Group 7, lessons 27–29: Float, Opacity.
  a(
    22,
    'Build a small layout with {float}: put {.side} on the left and {.main} on the right, then make {.footer} start below both with {clear}.',
    'ابنِ تخطيطًا صغيرًا باستخدام {float}: ضع {.side} على اليسار و{.main} على اليمين، ثم اجعل {.footer} يبدأ أسفلهما باستخدام {clear}.',
    lines(
      '<div class="side">Side</div>',
      '<div class="main">Main</div>',
      '<div class="footer">Footer</div>',
    ),
    [
      is('side', '.side', 'float: left'),
      is('main', '.main', 'float: right'),
      is('footer', '.footer', 'clear: both'),
    ],
  ),
  a(
    23,
    'Let CSS do the maths: give {.content} the full width minus {200px} with {calc()}. Then make {.faded} half transparent with {opacity}.',
    'دع CSS يحسب: أعطِ {.content} العرض الكامل ناقص {200px} باستخدام {calc()}. ثم اجعل {.faded} نصف شفاف باستخدام {opacity}.',
    lines(
      '<div class="content">Content</div>',
      '<div class="faded">Half here</div>',
    ),
    [
      c(
        'calc',
        'A rule sets the {width} with {calc()} and {200px}',
        'قاعدة تحدد {width} باستخدام {calc()} و{200px}',
        rule({ property: 'width', contains: 'calc(100% - 200px)' }),
      ),
      is('opacity', '.faded', 'opacity: 0.5'),
    ],
  ),
  // Group 8, lessons 30–33: Position, List, Table.
  a(
    24,
    'Pin a badge to a card: make {.card} the reference with {position: relative}, then place {.badge} with {position: absolute}, {10px} from the top and {10px} from the right.',
    'ثبّت شارة على البطاقة: اجعل {.card} هو المرجع باستخدام {position: relative}، ثم ضع {.badge} باستخدام {position: absolute} على بُعد {10px} من أعلى و{10px} من اليمين.',
    lines(
      '<div class="card" style="height: 120px">',
      '  Product',
      '  <span class="badge">New</span>',
      '</div>',
    ),
    [
      is('card', '.card', 'position: relative'),
      is('badge', '.badge', 'position: absolute'),
      is('top', '.badge', 'top: 10px'),
      is('right', '.badge', 'right: 10px'),
    ],
  ),
  a(
    25,
    'Decide which box is on top: position both boxes, then give {.front} a {z-index} of {2} and {.back} a {z-index} of {1}.',
    'حدّد الصندوق الذي يظهر فوق الآخر: غيّر {position} للصندوقين، ثم أعطِ {.front} قيمة {z-index} تساوي {2}، وأعطِ {.back} قيمة {1}.',
    lines(
      '<div class="front">Front</div>',
      '<div class="back" style="margin-top: -10px">Back</div>',
    ),
    [
      c(
        'positioned',
        'Both boxes have a {position} other than {static}',
        'للصندوقين قيمة {position} غير {static}',
        computed('div', 'position', { not: ['static'] }),
      ),
      is('front', '.front', 'z-index: 2'),
      is('back', '.back', 'z-index: 1'),
    ],
  ),
  a(
    26,
    'Style the lists: remove the bullets of {.menu}, and give {.ideas} {square} bullets placed {inside} the items.',
    'نسّق القوائم: أزل النقاط من {.menu}، وأعطِ {.ideas} نقاطًا مربعة ({square}) موضوعة داخل العناصر ({inside}).',
    lines(
      '<ul class="menu">',
      '  <li>Home</li>',
      '  <li>About</li>',
      '</ul>',
      '<ul class="ideas">',
      '  <li>Read</li>',
      '  <li>Write</li>',
      '</ul>',
    ),
    [
      is('menu', '.menu', 'list-style-type: none'),
      is('ideas', '.ideas', 'list-style-type: square'),
      is('inside', '.ideas', 'list-style-position: inside'),
    ],
  ),
  a(
    27,
    'Tidy the table: merge the double borders with {border-collapse}, then give every {th} and {td} a solid border and {10px} of padding.',
    'رتّب الجدول: ادمج الحدود المزدوجة باستخدام {border-collapse}، ثم أعطِ كل {th} وكل {td} إطارًا {solid} ومساحة داخلية {10px}.',
    lines(
      '<table>',
      '  <tr><th>Course</th><th>Lessons</th></tr>',
      '  <tr><td>HTML</td><td>37</td></tr>',
      '  <tr><td>CSS</td><td>88</td></tr>',
      '</table>',
    ),
    [
      is('collapse', 'table', 'border-collapse: collapse'),
      is('th-border', 'th', 'border-top-style: solid'),
      is('td-border', 'td', 'border-top-style: solid'),
      is('th-padding', 'th', 'padding: 10px', { property: 'padding-left' }),
      is('td-padding', 'td', 'padding: 10px', { property: 'padding-left' }),
    ],
  ),
  // Group 9, lessons 34–37: Pseudo Classes, Pseudo Elements.
  a(
    28,
    'React to the mouse: give {.button} a {teal} background, and a different background while the mouse is over it with {:hover}.',
    'تفاعل مع الماوس: أعطِ {.button} خلفية {teal}، وخلفية مختلفة عند مرور الماوس فوقه باستخدام {:hover}.',
    lines('<a href="#" class="button">Start</a>'),
    [
      is('normal', '.button', 'background-color: teal'),
      c(
        'hover',
        'A {:hover} rule changes the background colour',
        'قاعدة {:hover} تغيّر لون الخلفية',
        rule({ state: 'hover', property: 'background-color' }),
      ),
    ],
  ),
  a(
    29,
    'Style parts of the text: make the first letter of {.story} {50px} with {::first-letter}, and give the text that the visitor selects a background of your choice with {::selection}.',
    'نسّق أجزاء من النص: اجعل حجم أول حرف في {.story} هو {50px} باستخدام {::first-letter}، وأعطِ النص الذي يحدده الزائر خلفية من اختيارك باستخدام {::selection}.',
    lines('<p class="story">Once upon a time, a page had no style.</p>'),
    [
      is('letter', '.story::first-letter', 'font-size: 50px'),
      c(
        'selection',
        'A {::selection} rule sets a background colour',
        'قاعدة {::selection} تحدد لون خلفية',
        rule({ state: 'selection', property: 'background-color' }),
      ),
    ],
  ),
  a(
    30,
    'Add text without touching the HTML: put a {red} star ({*}) after every {.required} label with {::after} and {content}.',
    'أضف نصًا دون تعديل الـ HTML: ضع نجمة ({*}) بلون {red} بعد كل {.required} باستخدام {::after} و{content}.',
    lines(
      '<label class="required">Name</label>',
      '<br>',
      '<label class="required">Email</label>',
      '<br>',
      '<label>Phone</label>',
    ),
    [
      is('star', '.required::after', 'content: *'),
      is('color', '.required::after', 'color: red'),
      c(
        'phone',
        'The label that is not required has no star',
        'الحقل غير المطلوب ليس بعده نجمة',
        computed('label::after@3', 'content', { not: ['*'] }),
      ),
    ],
  ),
  a(
    31,
    'Draw a line above the title with CSS only: give {.title::before} an empty {content}, make it a {block}, {60px} wide and {4px} high, with a {tomato} background.',
    'ارسم خطًا فوق العنوان بالـ CSS فقط: أعطِ {.title::before} محتوى ({content}) فارغًا، واجعله {block} بعرض {60px} وارتفاع {4px} وخلفية {tomato}.',
    lines('<h2 class="title">Our work</h2>'),
    [
      c(
        'content',
        '{.title::before} has a {content}',
        '{.title::before} له {content}',
        computed('.title::before', 'content', { not: ['none', 'normal'] }),
      ),
      is('display', '.title::before', 'display: block'),
      is('width', '.title::before', 'width: 60px'),
      is('height', '.title::before', 'height: 4px'),
      is('background', '.title::before', 'background-color: tomato'),
    ],
  ),
  // Group 10, lessons 38–41: Border Radius, Box Shadow.
  a(
    32,
    'Make a round avatar: give {.avatar} a {width} and a {height} of {120px}, then turn it into a circle with {border-radius}.',
    'اصنع صورة شخصية دائرية: أعطِ {.avatar} عرضًا وارتفاعًا {120px}، ثم حوّله إلى دائرة باستخدام {border-radius}.',
    lines('<div class="avatar" style="background: silver"></div>'),
    [
      is('width', '.avatar', 'width: 120px'),
      is('height', '.avatar', 'height: 120px'),
      c(
        'round',
        '{.avatar} is a circle ({border-radius: 50%})',
        '{.avatar} دائرة ({border-radius: 50%})',
        computed('.avatar', 'border-top-left-radius', { min: 50 }),
      ),
    ],
  ),
  a(
    33,
    'Lift a card off the page: give {.card} rounded corners of {12px} and a {box-shadow}. Then press {.pressed} into the page with an {inset} shadow.',
    'ارفع البطاقة عن الصفحة: أعطِ {.card} حواف مستديرة {12px} وظلًا ({box-shadow}). ثم اجعل {.pressed} يبدو مضغوطًا بظل داخلي ({inset}).',
    lines(
      '<div class="card" style="padding: 20px">Raised</div>',
      '<br>',
      '<div class="pressed" style="padding: 20px">Pressed</div>',
    ),
    [
      is('radius', '.card', 'border-radius: 12px', {
        property: 'border-top-left-radius',
      }),
      c(
        'shadow',
        '{.card} has a {box-shadow}',
        '{.card} له {box-shadow}',
        computed('.card', 'box-shadow', { not: ['none'] }),
      ),
      c(
        'inset',
        '{.pressed} has an {inset} shadow',
        '{.pressed} له ظل {inset}',
        computed('.pressed', 'box-shadow', { contains: 'inset' }),
      ),
    ],
  ),
  a(
    34,
    'Keep the real width at {300px}: give {.panel} a {width} of {300px}, {20px} of padding and a solid border of {5px}, then make the width include them with {box-sizing}.',
    'حافظ على العرض الحقيقي {300px}: أعطِ {.panel} عرضًا {300px} ومساحة داخلية {20px} وإطارًا {solid} سُمكه {5px}، ثم اجعل العرض يشملها باستخدام {box-sizing}.',
    lines('<div class="panel">Still 300px wide</div>'),
    [
      is('width', '.panel', 'width: 300px'),
      is('padding', '.panel', 'padding: 20px', { property: 'padding-left' }),
      is('border', '.panel', 'border-width: 5px', {
        property: 'border-left-width',
      }),
      is('sizing', '.panel', 'box-sizing: border-box'),
    ],
  ),
  // Group 11, lessons 42–45: Transitions, Variables.
  a(
    35,
    'Change smoothly: when the mouse is over {.box}, change its background colour, and make the change take at least {0.3s} with {transition}.',
    'غيّر بسلاسة: عند مرور الماوس فوق {.box} غيّر لون خلفيته، واجعل التغيير يستغرق {0.3s} على الأقل باستخدام {transition}.',
    lines(
      '<div class="box" style="width: 150px; height: 100px">Hover me</div>',
    ),
    [
      c(
        'hover',
        'A {:hover} rule changes the background colour',
        'قاعدة {:hover} تغيّر لون الخلفية',
        rule({ state: 'hover', property: 'background-color' }),
      ),
      c(
        'duration',
        '{.box} has a {transition} of {0.3s} or more',
        '{.box} له {transition} مدته {0.3s} أو أكثر',
        computed('.box', 'transition-duration', { min: 0.3 }),
      ),
    ],
  ),
  a(
    36,
    'Win against an inline style: the paragraph has {style="color: gray"} in the HTML. Without changing the HTML, make {.alert} {red} with {!important}. Then give both boxes a top and a bottom margin of {30px} and see how the two margins collapse into one.',
    'تغلّب على التنسيق المكتوب داخل العنصر: للفقرة {style="color: gray"} في الـ HTML. دون تغيير الـ HTML، اجعل {.alert} بلون {red} باستخدام {!important}. ثم أعطِ الصندوقين هامشًا علويًا وسفليًا {30px} ولاحظ كيف يندمج الهامشان في واحد.',
    lines(
      '<p class="alert" style="color: gray">Read me first</p>',
      '<div class="box">One</div>',
      '<div class="box">Two</div>',
    ),
    [
      is('color', '.alert', 'color: red'),
      c(
        'important',
        'A rule sets the colour with {!important}',
        'قاعدة تحدد اللون باستخدام {!important}',
        rule({ property: 'color', important: true }),
      ),
      is('top', '.box', 'margin-top: 30px'),
      is('bottom', '.box', 'margin-bottom: 30px'),
    ],
  ),
  a(
    37,
    'Name your colours once: declare at least two variables in {:root} (for example {--main-color}), then use them with {var()} for the background and the text of {.card}.',
    'سمِّ ألوانك مرة واحدة: عرّف متغيرين على الأقل داخل {:root} (مثل {--main-color})، ثم استخدمهما بـ {var()} لخلفية {.card} ولون نصه.',
    lines('<div class="card" style="padding: 20px">Themed card</div>'),
    [
      c(
        'variables',
        'Two variables are declared and used with {var()}',
        'متغيران على الأقل معرّفان ومستخدمان بـ {var()}',
        { kind: 'css-variables', min: 2 },
      ),
      c(
        'root',
        'There is a {:root} rule',
        'توجد قاعدة {:root}',
        rule({ state: 'root' }),
      ),
      c(
        'background',
        '{.card} has a background colour',
        '{.card} له لون خلفية',
        computed('.card', 'background-color', {
          not: ['rgba(0, 0, 0, 0)', 'transparent'],
        }),
      ),
    ],
  ),
  // Group 12, lessons 46–53: Flex Box.
  a(
    38,
    'Stack the items: make {.list} a flex container whose items go from top to bottom, and leave {15px} between them with {gap}.',
    'رصّ العناصر: اجعل {.list} حاوية {flex} تترتب عناصرها من أعلى إلى أسفل، واترك {15px} بينها باستخدام {gap}.',
    lines(
      '<div class="list">',
      '  <div>One</div>',
      '  <div>Two</div>',
      '  <div>Three</div>',
      '</div>',
    ),
    [
      is('display', '.list', 'display: flex'),
      is('direction', '.list', 'flex-direction: column'),
      is('gap', '.list', 'gap: 15px', { property: 'row-gap' }),
    ],
  ),
  a(
    39,
    'Build a header: make {.header} a flex container that pushes the logo and the links to its two ends with {justify-content}, and center them vertically with {align-items}.',
    'ابنِ رأس صفحة: اجعل {.header} حاوية {flex} تدفع الشعار والروابط إلى الطرفين باستخدام {justify-content}، ووسّطها رأسيًا باستخدام {align-items}.',
    lines(
      '<div class="header" style="height: 80px">',
      '  <strong>Logo</strong>',
      '  <div class="links">',
      '    <a href="#">Home</a>',
      '    <a href="#">Courses</a>',
      '  </div>',
      '</div>',
    ),
    [
      is('display', '.header', 'display: flex'),
      is('justify', '.header', 'justify-content: space-between'),
      is('align', '.header', 'align-items: center'),
    ],
  ),
  a(
    40,
    'Put the box in the exact middle of {.stage}, across and down, with Flexbox only.',
    'ضع الصندوق في منتصف {.stage} تمامًا، أفقيًا ورأسيًا، باستخدام Flexbox فقط.',
    lines(
      '<div class="stage" style="height: 200px; background: whitesmoke">',
      '  <div class="box">Middle</div>',
      '</div>',
    ),
    [
      is('display', '.stage', 'display: flex'),
      is('justify', '.stage', 'justify-content: center'),
      is('align', '.stage', 'align-items: center'),
    ],
  ),
  a(
    41,
    'Let the items use more than one line: make {.gallery} a flex container that wraps, and spread its lines over the height with {align-content: space-between}.',
    'اسمح للعناصر باستخدام أكثر من سطر: اجعل {.gallery} حاوية {flex} تلتف عناصرها، ووزّع أسطرها على الارتفاع باستخدام {align-content: space-between}.',
    lines(
      '<div class="gallery" style="width: 220px; height: 200px">',
      '  <div style="width: 100px">1</div>',
      '  <div style="width: 100px">2</div>',
      '  <div style="width: 100px">3</div>',
      '  <div style="width: 100px">4</div>',
      '</div>',
    ),
    [
      is('display', '.gallery', 'display: flex'),
      is('wrap', '.gallery', 'flex-wrap: wrap'),
      is('content', '.gallery', 'align-content: space-between'),
    ],
  ),
  a(
    42,
    'Share the space: make {.row} a flex container, let {.main} grow to take the free space with {flex-grow: 1}, stop {.side} from shrinking with {flex-shrink: 0}, and show {.side} first with {order: -1}.',
    'وزّع المساحة: اجعل {.row} حاوية {flex}، ودع {.main} يكبر ليأخذ المساحة الفارغة باستخدام {flex-grow: 1}، وامنع {.side} من الانكماش باستخدام {flex-shrink: 0}، واعرض {.side} أولًا باستخدام {order: -1}.',
    lines(
      '<div class="row">',
      '  <div class="main">Main</div>',
      '  <div class="side" style="width: 120px">Side</div>',
      '</div>',
    ),
    [
      is('display', '.row', 'display: flex'),
      is('grow', '.main', 'flex-grow: 1'),
      is('shrink', '.side', 'flex-shrink: 0'),
      is('order', '.side', 'order: -1'),
    ],
  ),
  a(
    43,
    'Treat one item differently: in the flex container {.team}, start every {.member} at {100px} with {flex-basis}, and move only {.leader} to the bottom with {align-self}.',
    'عامِل عنصرًا واحدًا بشكل مختلف: داخل حاوية {flex} وهي {.team}، اجعل كل {.member} يبدأ من {100px} باستخدام {flex-basis}، وحرّك {.leader} وحده إلى الأسفل باستخدام {align-self}.',
    lines(
      '<div class="team" style="height: 150px">',
      '  <div class="member">Omar</div>',
      '  <div class="member leader">Hana</div>',
      '  <div class="member">Ali</div>',
      '</div>',
    ),
    [
      is('display', '.team', 'display: flex'),
      is('basis', '.member', 'flex-basis: 100px'),
      is('leader', '.leader', 'align-self: flex-end', {
        // Chromium computes flow-end for it.
        value: ['flex-end', 'end', 'flow-end'],
      }),
      c(
        'others',
        'The first member is not moved to the bottom',
        'العضو الأول لا يتحرك إلى الأسفل',
        computed('.member@1', 'align-self', {
          not: ['flex-end', 'end', 'flow-end'],
        }),
      ),
    ],
  ),
  // Group 13, lessons 54–56: Filters, Gradient.
  a(
    44,
    'Use filters: make {.photo} black and white with {grayscale()}, and bring its colours back when the mouse is over it.',
    'استخدم الفلاتر: اجعل {.photo} بالأبيض والأسود باستخدام {grayscale()}، وأعِد ألوانها عند مرور الماوس فوقها.',
    lines(
      '<div class="photo" style="width: 200px; height: 120px; background: tomato"></div>',
    ),
    [
      c(
        'grayscale',
        '{.photo} has a {grayscale()} filter',
        '{.photo} له فلتر {grayscale()}',
        computed('.photo', 'filter', { contains: 'grayscale(' }),
      ),
      c(
        'hover',
        'A {:hover} rule changes the {filter}',
        'قاعدة {:hover} تغيّر {filter}',
        rule({ state: 'hover', property: 'filter' }),
      ),
    ],
  ),
  a(
    45,
    'Blend two colours: give {.banner} a {linear-gradient()} background. Then make {.disabled} ignore the mouse with {pointer-events}, and give the input a {red} typing cursor with {caret-color}.',
    'امزج لونين: أعطِ {.banner} خلفية {linear-gradient()}. ثم اجعل {.disabled} يتجاهل الماوس باستخدام {pointer-events}، وأعطِ حقل الكتابة مؤشرًا بلون {red} باستخدام {caret-color}.',
    lines(
      '<div class="banner" style="height: 100px"></div>',
      '<a href="#" class="disabled">You cannot click me</a>',
      '<br>',
      '<input type="text" value="Type here">',
    ),
    [
      c(
        'gradient',
        '{.banner} has a {linear-gradient()} background',
        '{.banner} له خلفية {linear-gradient()}',
        computed('.banner', 'background-image', {
          contains: 'linear-gradient(',
        }),
      ),
      is('events', '.disabled', 'pointer-events: none'),
      is('caret', 'input', 'caret-color: red'),
    ],
  ),
  // Group 14, lessons 57–64: Grid.
  a(
    46,
    'Make three equal columns: turn {.grid} into a grid container with three columns of {1fr} each.',
    'اصنع ثلاثة أعمدة متساوية: حوّل {.grid} إلى حاوية {grid} فيها ثلاثة أعمدة، كل منها {1fr}.',
    lines(
      '<div class="grid">',
      '  <div>1</div>',
      '  <div>2</div>',
      '  <div>3</div>',
      '  <div>4</div>',
      '  <div>5</div>',
      '  <div>6</div>',
      '</div>',
    ),
    [
      is('display', '.grid', 'display: grid'),
      c(
        'columns',
        '{.grid} has three columns',
        '{.grid} فيه ثلاثة أعمدة',
        computed('.grid', 'grid-template-columns', { tracks: 3 }),
      ),
      c(
        'fr',
        'A rule sets the columns with {fr}',
        'قاعدة تحدد الأعمدة بوحدة {fr}',
        rule({ property: 'grid-template-columns', contains: 'fr' }),
      ),
    ],
  ),
  a(
    47,
    'Set the rows too: give {.grid} two columns, a first row of {100px} and a second row of {50px}, with {20px} between the rows and {10px} between the columns.',
    'حدّد الصفوف أيضًا: أعطِ {.grid} عمودين، وصفًا أول ارتفاعه {100px} وصفًا ثانيًا ارتفاعه {50px}، مع {20px} بين الصفوف و{10px} بين الأعمدة.',
    lines(
      '<div class="grid">',
      '  <div>1</div>',
      '  <div>2</div>',
      '  <div>3</div>',
      '  <div>4</div>',
      '</div>',
    ),
    [
      c(
        'columns',
        '{.grid} has two columns',
        '{.grid} فيه عمودان',
        computed('.grid', 'grid-template-columns', { tracks: 2 }),
      ),
      is('rows', '.grid', 'grid-template-rows: 100px 50px'),
      is('row-gap', '.grid', 'row-gap: 20px'),
      is('column-gap', '.grid', 'column-gap: 10px'),
    ],
  ),
  a(
    48,
    'Place the whole grid: {.grid} has two columns of {80px} in a bigger box. Center the columns with {justify-content}, and center the rows with {align-content}.',
    'ضع الشبكة كلها في مكانها: في {.grid} عمودان عرض كل منهما {80px} داخل صندوق أكبر. وسّط الأعمدة باستخدام {justify-content}، ووسّط الصفوف باستخدام {align-content}.',
    lines(
      '<div class="grid" style="height: 200px; background: whitesmoke">',
      '  <div>1</div>',
      '  <div>2</div>',
      '  <div>3</div>',
      '  <div>4</div>',
      '</div>',
    ),
    [
      is('display', '.grid', 'display: grid'),
      is('columns', '.grid', 'grid-template-columns: 80px 80px'),
      is('justify', '.grid', 'justify-content: center'),
      is('align', '.grid', 'align-content: center'),
    ],
  ),
  a(
    49,
    'Draw the page with names: give {.page} the areas {"head head"}, {"side main"} and {"foot foot"} with {grid-template-areas}, then send {.head}, {.side}, {.main} and {.foot} to their areas with {grid-area}.',
    'ارسم الصفحة بالأسماء: أعطِ {.page} المناطق {"head head"} و{"side main"} و{"foot foot"} باستخدام {grid-template-areas}، ثم أرسل {.head} و{.side} و{.main} و{.foot} إلى مناطقها باستخدام {grid-area}.',
    lines(
      '<div class="page">',
      '  <div class="head">Header</div>',
      '  <div class="side">Side</div>',
      '  <div class="main">Main</div>',
      '  <div class="foot">Footer</div>',
      '</div>',
    ),
    [
      is('display', '.page', 'display: grid'),
      is(
        'areas',
        '.page',
        'grid-template-areas: head head side main foot foot',
      ),
      is('head', '.head', 'grid-area: head', { property: 'grid-row-start' }),
      is('side', '.side', 'grid-area: side', { property: 'grid-row-start' }),
      is('main', '.main', 'grid-area: main', { property: 'grid-row-start' }),
      is('foot', '.foot', 'grid-area: foot', { property: 'grid-row-start' }),
    ],
  ),
  a(
    50,
    'Build a responsive gallery with no media query: fill {.gallery} with as many columns as fit, each at least {120px}, with {repeat()}, {auto-fill} and {minmax()}. Then let {.wide} cover two columns with {span 2}.',
    'ابنِ معرضًا متجاوبًا دون media query: املأ {.gallery} بأكبر عدد من الأعمدة، كل منها {120px} على الأقل، باستخدام {repeat()} و{auto-fill} و{minmax()}. ثم اجعل {.wide} يغطي عمودين باستخدام {span 2}.',
    lines(
      '<div class="gallery">',
      '  <div class="wide">Wide</div>',
      '  <div>2</div>',
      '  <div>3</div>',
      '  <div>4</div>',
      '  <div>5</div>',
      '</div>',
    ),
    [
      is('display', '.gallery', 'display: grid'),
      c(
        'fill',
        'A rule repeats the columns with {auto-fill} or {auto-fit}',
        'قاعدة تكرّر الأعمدة باستخدام {auto-fill} أو {auto-fit}',
        rule({ property: 'grid-template-columns', contains: 'repeat(auto-fi' }),
      ),
      c(
        'minmax',
        'Each column is at least {120px} with {minmax()}',
        'كل عمود {120px} على الأقل باستخدام {minmax()}',
        rule({ property: 'grid-template-columns', contains: 'minmax(120px' }),
      ),
      c(
        'span',
        '{.wide} covers two columns with {span 2}',
        '{.wide} يغطي عمودين باستخدام {span 2}',
        computed('.wide', 'grid-column', { contains: 'span 2' }),
      ),
    ],
  ),
  // Group 15, lessons 65–67: Scale, Rotate, Translate.
  a(
    51,
    'Zoom a card: when the mouse is over {.card}, make it bigger with {transform: scale()}, and make the change smooth with {transition}.',
    'كبّر البطاقة: عند مرور الماوس فوق {.card} كبّرها باستخدام {transform: scale()}، واجعل التغيير سلسًا باستخدام {transition}.',
    lines(
      '<div class="card" style="width: 150px; margin: 40px; padding: 20px; background: gold">',
      '  Hover me',
      '</div>',
    ),
    [
      c(
        'hover',
        'A {:hover} rule has {transform: scale()}',
        'قاعدة {:hover} فيها {transform: scale()}',
        rule({ state: 'hover', property: 'transform', contains: 'scale' }),
      ),
      c(
        'smooth',
        '{.card} has a {transition}',
        '{.card} له {transition}',
        computed('.card', 'transition-duration', { min: 0.01 }),
      ),
    ],
  ),
  a(
    52,
    'Turn the boxes: rotate {.quarter} by {90deg}, and rotate {.tilted} by {-10deg}.',
    'أدِر الصناديق: أدِر {.quarter} بمقدار {90deg}، وأدِر {.tilted} بمقدار {-10deg}.',
    lines(
      '<div class="quarter" style="width: 100px">Quarter turn</div>',
      '<div class="tilted" style="width: 100px">Tilted</div>',
    ),
    [
      c(
        'quarter',
        'A rule has {rotate(90deg)}',
        'قاعدة فيها {rotate(90deg)}',
        rule({ property: 'transform', contains: 'rotate(90deg)' }),
      ),
      c(
        'quarter-box',
        '{.quarter} has a {transform}',
        '{.quarter} له {transform}',
        computed('.quarter', 'transform', { not: ['none'] }),
      ),
      c(
        'tilted',
        'A rule has {rotate(-10deg)}',
        'قاعدة فيها {rotate(-10deg)}',
        rule({ property: 'transform', contains: 'rotate(-10deg)' }),
      ),
      c(
        'tilted-box',
        '{.tilted} has a {transform}',
        '{.tilted} له {transform}',
        computed('.tilted', 'transform', { not: ['none'] }),
      ),
    ],
  ),
  a(
    53,
    'Center a box of any size: place {.box} at {top: 50%} and {left: 50%} of {.stage} with {position: absolute}, then pull it back by half its own size with {translate(-50%, -50%)}.',
    'وسّط صندوقًا بأي حجم: ضع {.box} عند {top: 50%} و{left: 50%} من {.stage} باستخدام {position: absolute}، ثم أرجعه بنصف حجمه باستخدام {translate(-50%, -50%)}.',
    lines(
      '<div class="stage" style="position: relative; height: 200px">',
      '  <div class="box">Centered</div>',
      '</div>',
    ),
    [
      is('position', '.box', 'position: absolute'),
      c(
        'top',
        'A rule has {top: 50%}',
        'قاعدة فيها {top: 50%}',
        rule({ property: 'top', contains: '50%' }),
      ),
      c(
        'left',
        'A rule has {left: 50%}',
        'قاعدة فيها {left: 50%}',
        rule({ property: 'left', contains: '50%' }),
      ),
      c(
        'translate',
        'A rule has {translate(-50%, -50%)}',
        'قاعدة فيها {translate(-50%, -50%)}',
        rule({ property: 'transform', contains: 'translate(-50%, -50%)' }),
      ),
      c(
        'moved',
        '{.box} has a {transform}',
        '{.box} له {transform}',
        computed('.box', 'transform', { not: ['none'] }),
      ),
    ],
  ),
  // Group 16, lessons 68–73: Skew, Matrix, 3D Transform.
  a(
    54,
    'Slant a label: skew {.label} by {-20deg} on the X axis, and turn the text inside it back by {20deg}, so that the box is slanted and the words are straight.',
    'أمِل الملصق: استخدم {skewX(-20deg)} على {.label}، وأرجِع النص الذي بداخله باستخدام {skewX(20deg)}، ليكون الصندوق مائلًا والكلمات مستقيمة.',
    lines(
      '<div class="label" style="width: 150px; background: gold">',
      '  <div class="text">Sale</div>',
      '</div>',
    ),
    [
      c(
        'label',
        '{.label} has a {transform}',
        '{.label} له {transform}',
        computed('.label', 'transform', { not: ['none'] }),
      ),
      c(
        'label-skew',
        'A rule skews by {-20deg}',
        'قاعدة تُميل بمقدار {-20deg}',
        rule({ property: 'transform', contains: '(-20deg' }),
      ),
      c(
        'text',
        '{.text} has a {transform}',
        '{.text} له {transform}',
        computed('.text', 'transform', { not: ['none'] }),
      ),
      c(
        'text-skew',
        'A rule skews back by {20deg}',
        'قاعدة ترجع بمقدار {20deg}',
        rule({ property: 'transform', contains: '(20deg' }),
      ),
    ],
  ),
  a(
    55,
    'Write a whole transform in one function: use {matrix()} on {.box} to double its size and move it {30px} to the right and {10px} down.',
    'اكتب التحويل كله في دالة واحدة: استخدم {matrix()} على {.box} لمضاعفة حجمه وتحريكه {30px} إلى اليمين و{10px} إلى الأسفل.',
    lines(
      '<div class="box" style="width: 60px; margin: 60px; background: gold">',
      '  Box',
      '</div>',
    ),
    [
      is('matrix', '.box', 'transform: matrix(2, 0, 0, 2, 30, 10)'),
      c(
        'function',
        'A rule uses the {matrix()} function',
        'قاعدة تستخدم الدالة {matrix()}',
        rule({ property: 'transform', contains: 'matrix(' }),
      ),
    ],
  ),
  a(
    56,
    'Change the turning point: rotate {.hand} by {45deg} around its left end with {transform-origin}.',
    'غيّر نقطة الدوران: أدِر {.hand} بمقدار {45deg} حول طرفه الأيسر باستخدام {transform-origin}.',
    lines(
      '<div class="hand" style="width: 100px; height: 10px; background: navy"></div>',
    ),
    [
      c(
        'rotate',
        'A rule has {rotate(45deg)}',
        'قاعدة فيها {rotate(45deg)}',
        rule({ property: 'transform', contains: 'rotate(45deg)' }),
      ),
      c(
        'origin',
        '{.hand} turns around its left end',
        '{.hand} يدور حول طرفه الأيسر',
        computed('.hand', 'transform-origin', { min: 0, max: 0 }),
      ),
    ],
  ),
  a(
    57,
    'Add depth: give {.scene} a {perspective} of {600px}, then turn {.card} by {45deg} around the Y axis with {rotateY()}.',
    'أضف عمقًا: أعطِ {.scene} قيمة {perspective} تساوي {600px}، ثم أدِر {.card} بمقدار {45deg} حول المحور Y باستخدام {rotateY()}.',
    lines(
      '<div class="scene">',
      '  <div class="card" style="width: 150px; height: 100px; background: gold">',
      '    3D',
      '  </div>',
      '</div>',
    ),
    [
      is('perspective', '.scene', 'perspective: 600px'),
      c(
        'rotate',
        'A rule has {rotateY(45deg)}',
        'قاعدة فيها {rotateY(45deg)}',
        rule({ property: 'transform', contains: 'rotateY(45deg)' }),
      ),
      c(
        'card',
        '{.card} is turned in 3D',
        '{.card} يدور في ثلاثة أبعاد',
        computed('.card', 'transform', { contains: 'matrix3d(' }),
      ),
    ],
  ),
  a(
    58,
    'Build a flipping card: keep the 3D space of {.flip} with {transform-style: preserve-3d}, hide the back of both faces ({.face}) with {backface-visibility}, start {.back} turned by {180deg}, and turn {.flip} when the mouse is over it.',
    'ابنِ بطاقة تنقلب: احفظ الفراغ ثلاثي الأبعاد في {.flip} باستخدام {transform-style: preserve-3d}، وأخفِ ظهر الوجهين ({.face}) باستخدام {backface-visibility}، واجعل {.back} يبدأ مقلوبًا بمقدار {180deg}، وأدِر {.flip} عند مرور الماوس فوقه.',
    lines(
      '<div class="flip" style="position: relative; width: 160px; height: 100px">',
      '  <div class="face front" style="position: absolute; inset: 0">Front</div>',
      '  <div class="face back" style="position: absolute; inset: 0">Back</div>',
      '</div>',
    ),
    [
      is('space', '.flip', 'transform-style: preserve-3d'),
      is('faces', '.face', 'backface-visibility: hidden'),
      c(
        'back',
        '{.back} starts turned over',
        '{.back} يبدأ مقلوبًا',
        computed('.back', 'transform', { contains: 'matrix3d(' }),
      ),
      c(
        'hover',
        'A {:hover} rule has a {transform}',
        'قاعدة {:hover} فيها {transform}',
        rule({ state: 'hover', property: 'transform' }),
      ),
    ],
  ),
  // Group 17, lessons 74–77: Animation.
  a(
    59,
    'Write your first animation: create {@keyframes} that change the background colour in at least two steps, then play them on {.box} for {3s}.',
    'اكتب أول حركة لك: أنشئ {@keyframes} تغيّر لون الخلفية في خطوتين على الأقل، ثم شغّلها على {.box} لمدة {3s}.',
    lines('<div class="box" style="width: 120px; height: 120px"></div>'),
    [
      c(
        'keyframes',
        '{@keyframes} with two steps change the background colour',
        '{@keyframes} من خطوتين تغيّر لون الخلفية',
        { kind: 'css-keyframes', steps: 2, property: 'background-color' },
      ),
      c(
        'playing',
        '{.box} plays your {@keyframes}',
        '{.box} يشغّل {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'box' },
      ),
      is('duration', '.box', 'animation-duration: 3s'),
    ],
  ),
  a(
    60,
    'Build a loading spinner: rotate {.spinner} forever with {@keyframes}, {animation-iteration-count: infinite} and a {linear} timing function.',
    'ابنِ دائرة تحميل: أدِر {.spinner} بلا توقف باستخدام {@keyframes} و{animation-iteration-count: infinite} ودالة التوقيت {linear}.',
    lines(
      '<div class="spinner" style="width: 60px; height: 60px; border: 6px solid silver; border-top-color: teal; border-radius: 50%"></div>',
    ),
    [
      c(
        'keyframes',
        '{@keyframes} change the {transform}',
        '{@keyframes} تغيّر {transform}',
        { kind: 'css-keyframes', property: 'transform' },
      ),
      c(
        'playing',
        '{.spinner} plays your {@keyframes}',
        '{.spinner} يشغّل {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'spinner' },
      ),
      is('forever', '.spinner', 'animation-iteration-count: infinite'),
      is('linear', '.spinner', 'animation-timing-function: linear'),
    ],
  ),
  a(
    61,
    'Bounce a ball: move {.ball} with {@keyframes}, play it forward then back with {animation-direction: alternate}, start it after {1s}, and stop it while the mouse is over it with {animation-play-state}.',
    'اجعل الكرة ترتد: حرّك {.ball} باستخدام {@keyframes}، وشغّلها ذهابًا وإيابًا باستخدام {animation-direction: alternate}، وابدأها بعد {1s}، وأوقفها عند مرور الماوس فوقها باستخدام {animation-play-state}.',
    lines(
      '<div class="ball" style="width: 50px; height: 50px; background: tomato; border-radius: 50%"></div>',
    ),
    [
      c(
        'playing',
        '{.ball} plays your {@keyframes}',
        '{.ball} يشغّل {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'ball' },
      ),
      is('direction', '.ball', 'animation-direction: alternate'),
      is('delay', '.ball', 'animation-delay: 1s'),
      c(
        'pause',
        'A {:hover} rule has {animation-play-state: paused}',
        'قاعدة {:hover} فيها {animation-play-state: paused}',
        rule({
          state: 'hover',
          property: 'animation-play-state',
          contains: 'paused',
        }),
      ),
    ],
  ),
  // Group 18, lessons 78–82: Selectors. No class to lean on: the selector
  // does the work, and the last check of each keeps the HTML as it is.
  a(
    62,
    'Choose direct children only: make the paragraphs that are direct children of {.box} {red} with the {>} selector. The nested paragraph keeps its colour.',
    'اختر الأبناء المباشرين فقط: اجعل الفقرات التي هي أبناء مباشرون لـ {.box} بلون {red} باستخدام المحدد {>}. تبقى الفقرة المتداخلة بلونها.',
    lines(
      '<div class="box">',
      '  <p>Direct child</p>',
      '  <div><p>Nested deeper</p></div>',
      '  <p>Direct child</p>',
      '</div>',
    ),
    [
      is('first', 'p@1', 'color: red'),
      is('last', 'p@3', 'color: red'),
      c(
        'nested',
        'The nested paragraph is not {red}',
        'الفقرة المتداخلة ليست بلون {red}',
        computed('p@2', 'color', { not: [colors.red] }),
      ),
      c(
        'child',
        'A selector uses {>}',
        'محدد يستخدم {>}',
        rule({ uses: 'child' }),
      ),
    ],
  ),
  a(
    63,
    'Choose by neighbour: make the paragraph right after the {h2} {teal} with the {+} selector, and give every {li} that comes after {.start} an {orange} background with the {~} selector.',
    'اختر بالجوار: اجعل الفقرة التي تلي {h2} مباشرة بلون {teal} باستخدام المحدد {+}، وأعطِ كل {li} يأتي بعد {.start} خلفية {orange} باستخدام المحدد {~}.',
    lines(
      '<h2>News</h2>',
      '<p>Right after the heading</p>',
      '<p>Another paragraph</p>',
      '<ul>',
      '  <li>Zero</li>',
      '  <li class="start">Start</li>',
      '  <li>One</li>',
      '  <li>Two</li>',
      '</ul>',
    ),
    [
      is('next', 'p@1', 'color: teal'),
      c(
        'other',
        'The second paragraph is not {teal}',
        'الفقرة الثانية ليست بلون {teal}',
        computed('p@2', 'color', { not: [colors.teal] }),
      ),
      is('after-1', 'li@3', 'background-color: orange'),
      is('after-2', 'li@4', 'background-color: orange'),
      c(
        'before',
        'The first item has no {orange} background',
        'العنصر الأول ليست خلفيته {orange}',
        computed('li@1', 'background-color', { not: [colors.orange] }),
      ),
      c(
        'selectors',
        'A selector uses {~}',
        'محدد يستخدم {~}',
        rule({ uses: 'sibling' }),
      ),
    ],
  ),
  a(
    64,
    'Choose by attribute: give the {email} input a {yellow} background, and make every link that opens in a new tab ({target="_blank"}) {green}. Add no class to the HTML.',
    'اختر بالخاصية: أعطِ حقل {email} خلفية {yellow}، واجعل كل رابط يفتح في نافذة جديدة ({target="_blank"}) بلون {green}. لا تضف أي صنف إلى الـ HTML.',
    lines(
      '<input type="text">',
      '<input type="email">',
      '<br>',
      '<a href="#">Same tab</a>',
      '<a href="#" target="_blank">New tab</a>',
    ),
    [
      is('email', 'input@2', 'background-color: yellow'),
      c(
        'text',
        'The text input has no {yellow} background',
        'حقل النص ليست خلفيته {yellow}',
        computed('input@1', 'background-color', { not: [colors.yellow] }),
      ),
      is('blank', 'a@2', 'color: green'),
      c(
        'same',
        'The other link is not {green}',
        'الرابط الآخر ليس بلون {green}',
        computed('a@1', 'color', { not: [colors.green] }),
      ),
      c(
        'attribute',
        'A selector uses {[ ]}',
        'محدد يستخدم {[ ]}',
        rule({ uses: 'attribute' }),
      ),
    ],
  ),
  a(
    65,
    'Stripe a list: give every even {li} a {gold} background with {:nth-child()}, and make the first and the last items bold with {:first-child} and {:last-child}.',
    'لوّن القائمة بالتبادل: أعطِ كل {li} ترتيبه زوجي خلفية {gold} باستخدام {:nth-child()}، واجعل العنصر الأول والأخير بخط عريض باستخدام {:first-child} و{:last-child}.',
    lines(
      '<ul>',
      '  <li>One</li>',
      '  <li>Two</li>',
      '  <li>Three</li>',
      '  <li>Four</li>',
      '  <li>Five</li>',
      '</ul>',
    ),
    [
      is('second', 'li@2', 'background-color: gold'),
      is('fourth', 'li@4', 'background-color: gold'),
      c(
        'third',
        'The third item has no {gold} background',
        'العنصر الثالث ليست خلفيته {gold}',
        computed('li@3', 'background-color', { not: [colors.gold] }),
      ),
      is('first', 'li@1', 'font-weight: bold', { value: '700' }),
      is('last', 'li@5', 'font-weight: bold', { value: '700' }),
      c(
        'nth',
        'A selector uses {:nth-child()}',
        'محدد يستخدم {:nth-child()}',
        rule({ state: 'nth-child' }),
      ),
    ],
  ),
  a(
    66,
    'Choose everything but one: give every {.card} except {.active} an {opacity} of {0.5} with {:not()}.',
    'اختر الكل ما عدا واحدًا: أعطِ كل {.card} ما عدا {.active} قيمة {opacity} تساوي {0.5} باستخدام {:not()}.',
    lines(
      '<div class="card">One</div>',
      '<div class="card active">Two</div>',
      '<div class="card">Three</div>',
    ),
    [
      is('first', '.card@1', 'opacity: 0.5'),
      is('active', '.active', 'opacity: 1'),
      is('third', '.card@3', 'opacity: 0.5'),
      c(
        'not',
        'A selector uses {:not()}',
        'محدد يستخدم {:not()}',
        rule({ state: 'not' }),
      ),
    ],
  ),
  a(
    67,
    'Show the state of a form: make the label right after a checked box {green} with {:checked}, and give the disabled field a {gray} background with {:disabled}.',
    'أظهر حالة النموذج: اجعل التسمية ({label}) التي تلي المربع المختار بلون {green} باستخدام {:checked}، وأعطِ الحقل المعطّل خلفية {gray} باستخدام {:disabled}.',
    lines(
      '<input type="checkbox" id="a" checked>',
      '<label for="a">HTML</label>',
      '<br>',
      '<input type="checkbox" id="b">',
      '<label for="b">CSS</label>',
      '<br>',
      '<input type="text" value="Locked" disabled>',
    ),
    [
      is('checked', 'label@1', 'color: green'),
      c(
        'unchecked',
        'The label of the empty box is not {green}',
        'تسمية المربع غير المختار ليست بلون {green}',
        computed('label@2', 'color', { not: [colors.green] }),
      ),
      is('disabled', 'input@3', 'background-color: gray'),
      c(
        'states',
        'A selector uses {:checked}',
        'محدد يستخدم {:checked}',
        rule({ state: 'checked' }),
      ),
    ],
  ),
  a(
    68,
    'Choose by type and by content: make the first paragraph of {.article} {purple} with {:first-of-type} (a heading comes before it), and hide the boxes that have nothing inside with {:empty}.',
    'اختر بالنوع وبالمحتوى: اجعل أول فقرة في {.article} بلون {purple} باستخدام {:first-of-type} (قبلها عنوان)، وأخفِ الصناديق التي ليس بداخلها شيء باستخدام {:empty}.',
    lines(
      '<div class="article">',
      '  <h2>Title</h2>',
      '  <p>The first paragraph</p>',
      '  <p>The second paragraph</p>',
      '</div>',
      '<div class="box">Full</div>',
      '<div class="box"></div>',
    ),
    [
      is('first', 'p@1', 'color: purple'),
      c(
        'second',
        'The second paragraph is not {purple}',
        'الفقرة الثانية ليست بلون {purple}',
        computed('p@2', 'color', { not: [colors.purple] }),
      ),
      is('empty', '.box@2', 'display: none'),
      c(
        'full',
        'The full box still shows',
        'الصندوق الممتلئ ما زال ظاهرًا',
        computed('.box@1', 'display', { not: ['none'] }),
      ),
      c(
        'of-type',
        'A selector uses {:first-of-type}',
        'محدد يستخدم {:first-of-type}',
        rule({ state: 'first-of-type' }),
      ),
    ],
  ),
  a(
    69,
    'Guide the typing: change the border colour of the input when the visitor types in it with {:focus}, remove its outline there, and make the hint text {crimson} with {::placeholder}.',
    'أرشد من يكتب: غيّر لون إطار الحقل عندما يكتب فيه الزائر باستخدام {:focus}، وأزل الـ {outline} في هذه الحالة، واجعل نص التلميح بلون {crimson} باستخدام {::placeholder}.',
    lines('<input type="text" placeholder="Your name">'),
    [
      c(
        'border',
        'A {:focus} rule changes the border colour',
        'قاعدة {:focus} تغيّر لون الإطار',
        rule({ state: 'focus', property: 'border-top-color' }),
      ),
      c(
        'outline',
        'A {:focus} rule removes the outline',
        'قاعدة {:focus} تزيل {outline}',
        rule({ state: 'focus', property: 'outline-style', contains: 'none' }),
      ),
      c(
        'placeholder',
        'A {::placeholder} rule sets the colour {crimson}',
        'قاعدة {::placeholder} تحدد اللون {crimson}',
        rule({ state: 'placeholder', property: 'color', contains: 'crimson' }),
      ),
    ],
  ),
  // Group 19, lessons 83–85: Media Queries.
  a(
    70,
    'Hide a part on small screens: write a media query for screens up to {600px} wide ({max-width}) that hides {.sidebar}.',
    'أخفِ جزءًا على الشاشات الصغيرة: اكتب media query للشاشات التي عرضها حتى {600px} ({max-width}) تخفي {.sidebar}.',
    lines(
      '<div class="sidebar">Sidebar</div>',
      '<div class="content">Content</div>',
    ),
    [
      c(
        'media',
        'There is a media query with {max-width}',
        'توجد media query فيها {max-width}',
        { kind: 'css-media', feature: 'max-width' },
      ),
      c(
        'display',
        'A rule inside it sets {display}',
        'قاعدة بداخلها تحدد {display}',
        { kind: 'css-media', feature: 'max-width', property: 'display' },
      ),
    ],
  ),
  a(
    71,
    'Start from the phone: write the phone styles first, with the items of {.cards} under each other in one grid column. Then add a media query for {768px} and wider ({min-width}) that gives {.cards} more columns.',
    'ابدأ من الهاتف: اكتب تنسيق الهاتف أولًا، وعناصر {.cards} تحت بعضها في عمود grid واحد. ثم أضف media query للشاشات التي عرضها {768px} فأكثر ({min-width}) تعطي {.cards} أعمدة أكثر.',
    lines(
      '<div class="cards">',
      '  <div>One</div>',
      '  <div>Two</div>',
      '  <div>Three</div>',
      '</div>',
    ),
    [
      is('grid', '.cards', 'display: grid'),
      c(
        'media',
        'There is a media query with {min-width}',
        'توجد media query فيها {min-width}',
        { kind: 'css-media', feature: 'min-width' },
      ),
      c(
        'columns',
        'A rule inside it sets the grid columns',
        'قاعدة بداخلها تحدد أعمدة الـ grid',
        {
          kind: 'css-media',
          feature: 'min-width',
          property: 'grid-template-columns',
        },
      ),
    ],
  ),
  a(
    72,
    'Follow the visitor: turn the menu ({.menu}) into a flex row, stack its links in a column on screens up to {500px}, and give the page a dark background when the visitor prefers dark colours ({prefers-color-scheme}).',
    'اتبع اختيار الزائر: اجعل القائمة ({.menu}) صف {flex}، ورصّ روابطها في عمود على الشاشات حتى {500px}، وأعطِ الصفحة خلفية داكنة عندما يفضّل الزائر الألوان الداكنة ({prefers-color-scheme}).',
    lines(
      '<div class="menu">',
      '  <a href="#">Home</a>',
      '  <a href="#">Courses</a>',
      '  <a href="#">About</a>',
      '</div>',
    ),
    [
      is('flex', '.menu', 'display: flex'),
      c(
        'stack',
        'A {max-width} media query sets the {flex-direction}',
        'media query فيها {max-width} تحدد {flex-direction}',
        { kind: 'css-media', feature: 'max-width', property: 'flex-direction' },
      ),
      c(
        'dark',
        'A {prefers-color-scheme} media query sets a background colour',
        'media query فيها {prefers-color-scheme} تحدد لون الخلفية',
        {
          kind: 'css-media',
          feature: 'prefers-color-scheme',
          property: 'background-color',
        },
      ),
    ],
  ),
  // Group 20, lessons 86–88: Global Values.
  a(
    73,
    'Start your own small framework: write three reusable classes, {.d-flex} for a flex container, {.p-20} for {20px} of padding on all sides, and {.c-white} for {white} text. The HTML already uses them.',
    'ابدأ إطار عمل صغيرًا خاصًا بك: اكتب ثلاثة أصناف يمكن إعادة استخدامها، {.d-flex} لحاوية {flex}، و{.p-20} لمساحة داخلية {20px} من كل الجهات، و{.c-white} لنص {white}. الـ HTML يستخدمها بالفعل.',
    lines(
      '<div class="d-flex p-20" style="background: teal">',
      '  <span class="c-white">Built</span>',
      '  <span class="c-white p-20">from classes</span>',
      '</div>',
    ),
    [
      is('flex', '.d-flex', 'display: flex'),
      is('padding-top', '.p-20', 'padding-top: 20px'),
      is('padding-left', '.p-20', 'padding-left: 20px'),
      is('white', '.c-white', 'color: white'),
    ],
  ),
  a(
    74,
    'Use the global values: the browser gives the {h2}, the link and the line styles of its own. In your CSS, bring the {h2} back to the default size with {font-size: initial}, let the link take the colour of its parent with {color: inherit}, and clear the border of {.plain} with {border: unset}.',
    'استخدم القيم العامة: يعطي المتصفح {h2} والرابط والخط الأفقي تنسيقًا من عنده. في الـ CSS أعِد {h2} إلى الحجم الافتراضي باستخدام {font-size: initial}، ودع الرابط يأخذ لون العنصر الأب باستخدام {color: inherit}، وامسح إطار {.plain} باستخدام {border: unset}.',
    lines(
      '<div style="color: purple">',
      '  <h2>A heading as big as normal text</h2>',
      '  <a href="#">A link with the colour of its parent</a>',
      '  <hr class="plain">',
      '</div>',
    ),
    [
      is('initial', 'h2', 'font-size: initial', { value: '16px' }),
      is('inherit', 'a', 'color: inherit', { value: 'purple' }),
      is('unset', '.plain', 'border: unset', {
        property: 'border-top-style',
        value: 'none',
      }),
    ],
  ),
];
