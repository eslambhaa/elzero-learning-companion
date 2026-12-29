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
    'استخدم اسم الـ tag كـ selector: اجعل لون الـ {h1} هو {blue}، ولون كل الفقرات ({p}) هو {green}.',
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
    'استخدم الـ class كـ selector: اجعل خلفية كل element له الـ class {note} هي {yellow}، ولون نصه {navy}. لا تغيّر الفقرة الأخرى.',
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
        'الفقرة التي ليس لها الـ class ليست خلفيتها {yellow}',
        computed('p@2', 'background-color', { not: [colors.yellow] }),
      ),
    ],
  ),
  a(
    3,
    'Style one element by its id: make {#main-title} {tomato} with a {font-size} of {40px}.',
    'استخدم الـ id لتنسيق element واحد فقط: اجعل لون {#main-title} هو {tomato}، و{font-size} له {40px}.',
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
    'اختر أسماء واضحة للـ classes: في الـ HTML، أضف الـ class {user-card} إلى الـ {div}، والـ class {user-name} إلى الـ heading الذي بداخله. ثم في الـ CSS، اجعل نص {.user-card} بلون {white} على خلفية {teal}، ونص {.user-name} بلون {gold}.',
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
        'كل tag تفتحه له closing tag، وبالترتيب الصحيح',
        { kind: 'tags-closed' },
      ),
    ],
  ),
  a(
    5,
    'Draw a box: give {.box} a {width} of {200px}, a {height} of {100px} and an {orange} background.',
    'ارسم box: اجعل {width} لـ {.box} هو {200px}، و{height} هو {100px}، والخلفية {orange}.',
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
    'يمكن أن يكون للـ element الواحد أكثر من class: اكتب rule تجعل لون {.text} هو {purple}، وrule أخرى تجعل {font-size} لـ {.big} هو {30px}.',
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
        'الفقرة الأولى ليس لها {font-size: 30px}',
        computed('p@1', 'font-size', { not: ['30px'] }),
      ),
    ],
  ),
  // Group 2, lessons 5–8: Background, Margin, Padding.
  a(
    7,
    'Give {.hero} a {navy} background colour and the background image {url("stars.png")}, shown once with {no-repeat}. The image file does not load here: the check reads your code.',
    'اجعل لون خلفية {.hero} هو {navy}، ثم أضف إليها صورة باستخدام {background-image: url("stars.png")}، واجعل الصورة تظهر مرة واحدة باستخدام {no-repeat}. لن تظهر الصورة هنا، لأن الفحص يقرأ الكود فقط.',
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
        '{.hero} له {background-image} فيها {stars.png}',
        computed('.hero', 'background-image', { contains: 'stars.png' }),
      ),
      is('repeat', '.hero', 'background-repeat: no-repeat'),
    ],
  ),
  a(
    8,
    'Control the background of {.cover}: put it in the center with {background-position}, make it fill the box with {background-size: cover}, and keep it still while scrolling with {background-attachment: fixed}.',
    'تحكّم في صورة خلفية {.cover}: ضعها في المنتصف باستخدام {background-position}، واجعلها تغطي الـ box كله باستخدام {background-size: cover}، وثبّتها أثناء الـ scroll باستخدام {background-attachment: fixed}.',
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
    'أضف {padding} إلى {.card}: القيمة {20px} من أعلى ومن أسفل، و{40px} من اليمين ومن اليسار.',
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
    'أضف {margin} حول الـ boxes: اجعل {margin-bottom} لـ {.first} هو {50px}، و{margin-left} لـ {.second} هو {80px}.',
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
    'أضف {border} إلى {.box}: نوعه {solid} ولونه {red} وسُمكه {3px}، لكن اجعل نوع الـ {border-bottom} هو {dashed}. ثم أضف {outline} نوعه {solid}.',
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
    'جرّب قيم {display} المختلفة: اجعل كل {.item} بقيمة {inline-block} و{width} يساوي {90px}. واجعل {.gone} يختفي تمامًا باستخدام {display}، واجعل {.ghost} يختفي مع بقاء مكانه فارغًا.',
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
        'مكان {.ghost} ما زال محجوزًا: ليس له {display: none}',
        computed('.ghost', 'display', { not: ['none'] }),
      ),
    ],
  ),
  // Group 4, lessons 13–16: Nesting, Dimensions, Overflow.
  a(
    13,
    'Group and nest your selectors: make {h2}, {h3} and {h4} {teal} with one rule, then make only the links inside {.menu} {crimson}.',
    'استخدم الـ grouping والـ nesting: اجعل لون {h2} و{h3} و{h4} هو {teal} في rule واحدة، ثم اجعل لون الروابط الموجودة داخل {.menu} فقط هو {crimson}.',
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
        'توجد rule واحدة فيها أكثر من selector، وبينها فاصلة',
        rule({ uses: 'group', property: 'color' }),
      ),
      is('menu-1', 'a@1', 'color: crimson'),
      is('menu-2', 'a@2', 'color: crimson'),
      c(
        'outside',
        'The link outside the menu is not {crimson}',
        'الرابط الموجود خارج {.menu} ليس لونه {crimson}',
        computed('.outside', 'color', { not: [colors.crimson] }),
      ),
    ],
  ),
  a(
    14,
    'Keep long text inside its box: give {.box} a {width} of {250px} and a {height} of {80px}, let it scroll up and down only when it needs to with {overflow-y}, and hide what goes out sideways with {overflow-x}.',
    'تعامل مع الـ overflow: اجعل {width} لـ {.box} هو {250px} و{height} هو {80px}. ثم استخدم {overflow-y} ليظهر الـ scroll الرأسي عند الحاجة فقط، واستخدم {overflow-x} لإخفاء ما يخرج من الـ box أفقيًا.',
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
        'توجد rule لـ {.box} فيها {width: 250px}',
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
    'اجعل لون نص {.title} هو {navy}، وأضف إليه {text-shadow} من اختيارك.',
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
    'استخدم {text-align}: اجعل نص {.one} في المنتصف، ونص {.two} على اليمين، واستخدم {justify} مع {.three} لتتساوى بداية السطور ونهايتها.',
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
    'غيّر شكل النص: احذف الـ underline من الرابط، وأضف {line-through} إلى {.old}، واعرض نص {.shout} بحروف كبيرة (uppercase) دون أن تغيّر الـ HTML.',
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
    'تحكّم في المسافات: اجعل {letter-spacing} لـ {.wide} هو {5px} و{line-height} هو {40px}. ثم اجعل نص {.short} يظهر في سطر واحد، وينتهي بثلاث نقاط (ellipsis) إذا كان أطول من الـ box.',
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
        '{.short} يخفي الجزء الذي يخرج من الـ box',
        computed('.short', 'overflow-x', { values: ['hidden', 'clip'] }),
      ),
      is('dots', '.short', 'text-overflow: ellipsis'),
    ],
  ),
  // Group 6, lessons 22–26: Inheritance, Typography.
  a(
    19,
    'See what is inherited: give {.parent} {purple} text and a solid border. The text colour reaches the paragraph by itself; the border does not, so give the paragraph {border: inherit}.',
    'جرّب الـ inheritance: اجعل لون نص {.parent} هو {purple}، وأضف إليه {border} نوعه {solid}. ستأخذ الفقرة لون النص من الـ parent تلقائيًا، لكنها لن تأخذ الـ {border}، لذلك أضف إليها {border: inherit}.',
    lines('<div class="parent">', '  <p>I am the child.</p>', '</div>'),
    [
      is('color', '.parent', 'color: purple'),
      is('border', '.parent', 'border-top-style: solid'),
      is('child-color', 'p', 'color: purple'),
      is('child-border', 'p', 'border-top-style: solid'),
      c(
        'inherit',
        'A rule takes the border with {inherit}',
        'توجد rule فيها {border} بقيمة {inherit}',
        rule({ property: 'border-top-style', contains: 'inherit' }),
      ),
    ],
  ),
  a(
    20,
    'Set the fonts: give the {body} the font {Arial} with {sans-serif} as a fallback, set the {html} font size to {20px}, and make the {h1} {2rem}, which is twice that size.',
    'حدّد الـ {font-family} والـ {font-size}: اجعل خط {body} هو {Arial}، ومعه {sans-serif} كـ fallback. ثم اجعل {font-size} للـ {html} هو {20px}، وللـ {h1} هو {2rem}، أي ضعف حجم الـ {html}.',
    lines('<h1>Two rem</h1>', '<p>The text of the page</p>'),
    [
      c(
        'arial',
        '{body} uses the font {Arial}',
        'خط {body} هو {Arial}',
        computed('body', 'font-family', { contains: 'arial' }),
      ),
      c(
        'fallback',
        '{body} has the fallback {sans-serif}',
        '{body} له {sans-serif} كـ fallback',
        computed('body', 'font-family', { contains: 'sans-serif' }),
      ),
      is('html', 'html', 'font-size: 20px'),
      is('h1', 'h1', 'font-size: 2rem', { value: '40px' }),
      c(
        'rem',
        'A rule sets a font size in {rem}',
        'توجد rule تحدد {font-size} بوحدة {rem}',
        rule({ property: 'font-size', contains: 'rem' }),
      ),
    ],
  ),
  a(
    21,
    'Style the type: make {.quote} {italic}, {.name} {small-caps}, and {.strong} bold with {font-weight: 700}. Show the hand cursor ({pointer}) on {.button}.',
    'جرّب الـ font properties: اجعل {font-style} لـ {.quote} هو {italic}، و{font-variant} لـ {.name} هو {small-caps}، و{font-weight} لـ {.strong} هو {700}. واجعل الـ {cursor} على {.button} هو {pointer}.',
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
    'ابنِ layout صغيرًا باستخدام {float}: ضع {.side} على اليسار و{.main} على اليمين، ثم استخدم {clear} مع {.footer} ليظهر أسفلهما.',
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
    'استخدم {calc()} لتجعل {width} لـ {.content} يساوي العرض الكامل ({100%}) ناقص {200px}. ثم اجعل {.faded} نصف شفاف باستخدام {opacity}.',
    lines(
      '<div class="content">Content</div>',
      '<div class="faded">Half here</div>',
    ),
    [
      c(
        'calc',
        'A rule sets the {width} with {calc()} and {200px}',
        'توجد rule تحدد {width} باستخدام {calc()} و{200px}',
        rule({ property: 'width', contains: 'calc(100% - 200px)' }),
      ),
      is('opacity', '.faded', 'opacity: 0.5'),
    ],
  ),
  // Group 8, lessons 30–33: Position, List, Table.
  a(
    24,
    'Pin a badge to a card: make {.card} the reference with {position: relative}, then place {.badge} with {position: absolute}, {10px} from the top and {10px} from the right.',
    'ضع badge في ركن الـ card: أضف {position: relative} إلى {.card}، ثم أضف {position: absolute} إلى {.badge}، واجعله على بُعد {10px} من أعلى و{10px} من اليمين.',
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
    'حدّد أي box يظهر فوق الآخر: غيّر قيمة {position} للـ boxes، ثم اجعل {z-index} لـ {.front} هو {2}، ولـ {.back} هو {1}.',
    lines(
      '<div class="front">Front</div>',
      '<div class="back" style="margin-top: -10px">Back</div>',
    ),
    [
      c(
        'positioned',
        'Both boxes have a {position} other than {static}',
        'قيمة {position} للـ boxes ليست {static}',
        computed('div', 'position', { not: ['static'] }),
      ),
      is('front', '.front', 'z-index: 2'),
      is('back', '.back', 'z-index: 1'),
    ],
  ),
  a(
    26,
    'Style the lists: remove the bullets of {.menu}, and give {.ideas} {square} bullets placed {inside} the items.',
    'نسّق القوائم: احذف النقاط من {.menu}، واجعل {list-style-type} لـ {.ideas} هو {square}، و{list-style-position} هو {inside}.',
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
    'نسّق الجدول: استخدم {border-collapse} لدمج الـ borders المتجاورة، ثم أضف {border} نوعه {solid} و{padding} يساوي {10px} إلى كل {th} وكل {td}.',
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
    'استخدم {:hover}: اجعل خلفية {.button} هي {teal}، ثم غيّرها إلى لون آخر عندما يمر الـ mouse فوقه.',
    lines('<a href="#" class="button">Start</a>'),
    [
      is('normal', '.button', 'background-color: teal'),
      c(
        'hover',
        'A {:hover} rule changes the background colour',
        'توجد rule فيها {:hover} تغيّر لون الخلفية',
        rule({ state: 'hover', property: 'background-color' }),
      ),
    ],
  ),
  a(
    29,
    'Style parts of the text: make the first letter of {.story} {50px} with {::first-letter}, and give the text that the visitor selects a background of your choice with {::selection}.',
    'نسّق أجزاء من النص: استخدم {::first-letter} لتجعل {font-size} لأول حرف في {.story} هو {50px}، واستخدم {::selection} لتغيير لون الخلفية عندما يحدد المستخدم النص.',
    lines('<p class="story">Once upon a time, a page had no style.</p>'),
    [
      is('letter', '.story::first-letter', 'font-size: 50px'),
      c(
        'selection',
        'A {::selection} rule sets a background colour',
        'توجد rule فيها {::selection} تحدد لون الخلفية',
        rule({ state: 'selection', property: 'background-color' }),
      ),
    ],
  ),
  a(
    30,
    'Add text without touching the HTML: put a {red} star ({*}) after every {.required} label with {::after} and {content}.',
    'أضف محتوى من الـ CSS دون أن تغيّر الـ HTML: استخدم {::after} مع {content} لإضافة نجمة ({*}) لونها {red} بعد كل {.required}.',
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
        'لا توجد نجمة بعد الـ label الذي ليس له {.required}',
        computed('label::after@3', 'content', { not: ['*'] }),
      ),
    ],
  ),
  a(
    31,
    'Draw a line above the title with CSS only: give {.title::before} an empty {content}, make it a {block}, {60px} wide and {4px} high, with a {tomato} background.',
    'ارسم خطًا قبل الـ heading من الـ CSS فقط: أضف {content} فارغًا إلى {.title::before}، ثم استخدم معه {display: block} و{width: 60px} و{height: 4px}، واجعل خلفيته {tomato}.',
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
    'اصنع صورة avatar دائرية: اجعل {width} و{height} لـ {.avatar} هما {120px}، ثم حوّله إلى دائرة باستخدام {border-radius}.',
    lines('<div class="avatar" style="background: silver"></div>'),
    [
      is('width', '.avatar', 'width: 120px'),
      is('height', '.avatar', 'height: 120px'),
      c(
        'round',
        '{.avatar} is a circle ({border-radius: 50%})',
        '{.avatar} على شكل دائرة ({border-radius: 50%})',
        computed('.avatar', 'border-top-left-radius', { min: 50 }),
      ),
    ],
  ),
  a(
    33,
    'Lift a card off the page: give {.card} rounded corners of {12px} and a {box-shadow}. Then press {.pressed} into the page with an {inset} shadow.',
    'أضف ظلًا إلى الـ card: اجعل {border-radius} لـ {.card} هو {12px}، وأضف إليه {box-shadow}. ثم أضف {box-shadow} من نوع {inset} إلى {.pressed} ليظهر الظل بداخله.',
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
        '{.pressed} له {box-shadow} من نوع {inset}',
        computed('.pressed', 'box-shadow', { contains: 'inset' }),
      ),
    ],
  ),
  a(
    34,
    'Keep the real width at {300px}: give {.panel} a {width} of {300px}, {20px} of padding and a solid border of {5px}, then make the width include them with {box-sizing}.',
    'اجعل العرض النهائي {300px} بالضبط: اجعل {width} لـ {.panel} هو {300px} و{padding} هو {20px}، وأضف إليه {border} نوعه {solid} وسُمكه {5px}. ثم استخدم {box-sizing} ليدخل الـ {padding} والـ {border} ضمن العرض.',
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
    'استخدم {transition}: غيّر لون خلفية {.box} عندما يمر الـ mouse فوقه، واجعل التغيير يحدث تدريجيًا خلال {0.3s} على الأقل.',
    lines(
      '<div class="box" style="width: 150px; height: 100px">Hover me</div>',
    ),
    [
      c(
        'hover',
        'A {:hover} rule changes the background colour',
        'توجد rule فيها {:hover} تغيّر لون الخلفية',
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
    'استخدم {!important}: الفقرة {.alert} لها inline style هو {style="color: gray"}. اجعل لونها {red} من الـ CSS دون أن تغيّر الـ HTML. ثم اجعل الـ {margin} للـ boxes من أعلى ومن أسفل {30px}، ولاحظ الـ margin collapse: المسافة بينهما {30px} وليست {60px}.',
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
        'توجد rule تحدد اللون باستخدام {!important}',
        rule({ property: 'color', important: true }),
      ),
      is('top', '.box', 'margin-top: 30px'),
      is('bottom', '.box', 'margin-bottom: 30px'),
    ],
  ),
  a(
    37,
    'Name your colours once: declare at least two variables in {:root} (for example {--main-color}), then use them with {var()} for the background and the text of {.card}.',
    'استخدم الـ CSS variables: عرّف اثنين على الأقل من الـ variables داخل {:root}، مثل {--main-color}، ثم استخدمهما مع {var()} لخلفية {.card} ولون نصه.',
    lines('<div class="card" style="padding: 20px">Themed card</div>'),
    [
      c(
        'variables',
        'Two variables are declared and used with {var()}',
        'يوجد على الأقل اثنان من الـ variables، وكلاهما مستخدم مع {var()}',
        { kind: 'css-variables', min: 2 },
      ),
      c(
        'root',
        'There is a {:root} rule',
        'توجد rule لـ {:root}',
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
    'رتّب الـ elements باستخدام Flexbox: اجعل {.list} flex container، واجعل الـ items تترتب من أعلى إلى أسفل، واترك بينها {15px} باستخدام {gap}.',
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
    'ابنِ header للصفحة: اجعل {.header} flex container، وضع الـ logo في طرف والروابط في الطرف الآخر باستخدام {justify-content}، ثم ضعهما في المنتصف رأسيًا باستخدام {align-items}.',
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
    'ضع الـ box في منتصف {.stage} أفقيًا ورأسيًا، باستخدام Flexbox فقط.',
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
    'اسمح للـ items بالنزول إلى سطر جديد: اجعل {.gallery} flex container، واستخدم {flex-wrap}، ثم وزّع السطور على الارتفاع باستخدام {align-content: space-between}.',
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
    'وزّع المساحة داخل {.row}: اجعله flex container، ثم استخدم {flex-grow: 1} مع {.main} ليأخذ المساحة الفارغة، و{flex-shrink: 0} مع {.side} حتى لا يصغر، و{order: -1} ليظهر {.side} أولًا.',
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
    'تحكّم في item واحد فقط: اجعل {.team} flex container، واجعل {flex-basis} لكل {.member} هو {100px}، ثم انقل {.leader} وحده إلى الأسفل باستخدام {align-self}.',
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
        'الـ {.member} الأول لم ينتقل إلى الأسفل',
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
    'استخدم {filter}: اجعل {.photo} بالأبيض والأسود باستخدام {grayscale()}، ثم أعِد إليها ألوانها عندما يمر الـ mouse فوقها.',
    lines(
      '<div class="photo" style="width: 200px; height: 120px; background: tomato"></div>',
    ),
    [
      c(
        'grayscale',
        '{.photo} has a {grayscale()} filter',
        '{.photo} له {filter} فيه {grayscale()}',
        computed('.photo', 'filter', { contains: 'grayscale(' }),
      ),
      c(
        'hover',
        'A {:hover} rule changes the {filter}',
        'توجد rule فيها {:hover} تغيّر {filter}',
        rule({ state: 'hover', property: 'filter' }),
      ),
    ],
  ),
  a(
    45,
    'Blend two colours: give {.banner} a {linear-gradient()} background. Then make {.disabled} ignore the mouse with {pointer-events}, and give the input a {red} typing cursor with {caret-color}.',
    'أضف إلى {.banner} خلفية فيها لونان باستخدام {linear-gradient()}. ثم استخدم {pointer-events} حتى لا يستجيب {.disabled} للـ mouse، واستخدم {caret-color} لتجعل لون مؤشر الكتابة داخل الـ {input} هو {red}.',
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
        '{.banner} له {background-image} فيها {linear-gradient()}',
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
    'اصنع ثلاثة أعمدة متساوية: اجعل {.grid} grid container، وحدّد له ثلاثة أعمدة عرض كل منها {1fr}.',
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
        'في {.grid} ثلاثة أعمدة',
        computed('.grid', 'grid-template-columns', { tracks: 3 }),
      ),
      c(
        'fr',
        'A rule sets the columns with {fr}',
        'توجد rule تحدد الأعمدة بوحدة {fr}',
        rule({ property: 'grid-template-columns', contains: 'fr' }),
      ),
    ],
  ),
  a(
    47,
    'Set the rows too: give {.grid} two columns, a first row of {100px} and a second row of {50px}, with {20px} between the rows and {10px} between the columns.',
    'حدّد الأعمدة والصفوف: اجعل في {.grid} عمودين وصفين، ارتفاع الصف الأول {100px} والثاني {50px}. ثم اترك {20px} بين الصفوف و{10px} بين الأعمدة.',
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
        'في {.grid} عمودان',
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
    'ضع الـ grid كله في منتصف الـ container: في {.grid} عمودان عرض كل منهما {80px}، والـ container أكبر منهما. ضع الأعمدة في المنتصف باستخدام {justify-content}، والصفوف باستخدام {align-content}.',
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
    'ابنِ layout الصفحة بالأسماء: حدّد في {.page} الـ areas التالية باستخدام {grid-template-areas}: {"head head"} ثم {"side main"} ثم {"foot foot"}. بعد ذلك ضع كل element من {.head} و{.side} و{.main} و{.foot} في الـ area الخاصة به باستخدام {grid-area}.',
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
    'ابنِ responsive gallery بدون media query: املأ {.gallery} بأكبر عدد ممكن من الأعمدة، عرض كل منها {120px} على الأقل، باستخدام {repeat()} و{auto-fill} و{minmax()}. ثم اجعل {.wide} يأخذ مكان عمودين باستخدام {span 2}.',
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
        'توجد rule تكرر الأعمدة باستخدام {auto-fill} أو {auto-fit}',
        rule({ property: 'grid-template-columns', contains: 'repeat(auto-fi' }),
      ),
      c(
        'minmax',
        'Each column is at least {120px} with {minmax()}',
        'عرض كل عمود {120px} على الأقل باستخدام {minmax()}',
        rule({ property: 'grid-template-columns', contains: 'minmax(120px' }),
      ),
      c(
        'span',
        '{.wide} covers two columns with {span 2}',
        '{.wide} يأخذ مكان عمودين باستخدام {span 2}',
        computed('.wide', 'grid-column', { contains: 'span 2' }),
      ),
    ],
  ),
  // Group 15, lessons 65–67: Scale, Rotate, Translate.
  a(
    51,
    'Zoom a card: when the mouse is over {.card}, make it bigger with {transform: scale()}, and make the change smooth with {transition}.',
    'كبّر الـ card: استخدم {transform: scale()} لتكبير {.card} عندما يمر الـ mouse فوقها، واستخدم {transition} ليحدث التكبير تدريجيًا.',
    lines(
      '<div class="card" style="width: 150px; margin: 40px; padding: 20px; background: gold">',
      '  Hover me',
      '</div>',
    ),
    [
      c(
        'hover',
        'A {:hover} rule has {transform: scale()}',
        'توجد rule فيها {:hover} و{transform: scale()}',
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
    'استخدم {rotate()}: أدِر {.quarter} بزاوية {90deg}، وأدِر {.tilted} بزاوية {-10deg}.',
    lines(
      '<div class="quarter" style="width: 100px">Quarter turn</div>',
      '<div class="tilted" style="width: 100px">Tilted</div>',
    ),
    [
      c(
        'quarter',
        'A rule has {rotate(90deg)}',
        'توجد rule فيها {rotate(90deg)}',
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
        'توجد rule فيها {rotate(-10deg)}',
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
    'ضع box في المنتصف مهما كان حجمه: استخدم {position: absolute} مع {top: 50%} و{left: 50%} لوضع {.box} داخل {.stage}، ثم استخدم {translate(-50%, -50%)} لإرجاعه بمقدار نصف حجمه.',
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
        'توجد rule فيها {top: 50%}',
        rule({ property: 'top', contains: '50%' }),
      ),
      c(
        'left',
        'A rule has {left: 50%}',
        'توجد rule فيها {left: 50%}',
        rule({ property: 'left', contains: '50%' }),
      ),
      c(
        'translate',
        'A rule has {translate(-50%, -50%)}',
        'توجد rule فيها {translate(-50%, -50%)}',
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
    'استخدم {skewX()}: أضف {skewX(-20deg)} إلى {.label} ليصبح شكله مائلًا، ثم أضف {skewX(20deg)} إلى النص الذي بداخله ليعود النص مستقيمًا.',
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
        'توجد rule فيها {skewX(-20deg)}',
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
        'توجد rule فيها {skewX(20deg)}',
        rule({ property: 'transform', contains: '(20deg' }),
      ),
    ],
  ),
  a(
    55,
    'Write a whole transform in one function: use {matrix()} on {.box} to double its size and move it {30px} to the right and {10px} down.',
    'اجمع أكثر من {transform} في function واحدة: استخدم {matrix()} مع {.box} لتضاعف حجمه، وتحركه {30px} إلى اليمين و{10px} إلى الأسفل.',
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
        'توجد rule تستخدم {matrix()}',
        rule({ property: 'transform', contains: 'matrix(' }),
      ),
    ],
  ),
  a(
    56,
    'Change the turning point: rotate {.hand} by {45deg} around its left end with {transform-origin}.',
    'غيّر نقطة الدوران: أدِر {.hand} بزاوية {45deg}، واستخدم {transform-origin} ليدور حول طرفه الأيسر.',
    lines(
      '<div class="hand" style="width: 100px; height: 10px; background: navy"></div>',
    ),
    [
      c(
        'rotate',
        'A rule has {rotate(45deg)}',
        'توجد rule فيها {rotate(45deg)}',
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
    'اصنع شكلًا 3D: اجعل {perspective} لـ {.scene} هو {600px}، ثم أدِر {.card} بزاوية {45deg} حول محور Y باستخدام {rotateY()}.',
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
        'توجد rule فيها {rotateY(45deg)}',
        rule({ property: 'transform', contains: 'rotateY(45deg)' }),
      ),
      c(
        'card',
        '{.card} is turned in 3D',
        '{.card} له {transform} من نوع 3D',
        computed('.card', 'transform', { contains: 'matrix3d(' }),
      ),
    ],
  ),
  a(
    58,
    'Build a flipping card: keep the 3D space of {.flip} with {transform-style: preserve-3d}, hide the back of both faces ({.face}) with {backface-visibility}, start {.back} turned by {180deg}, and turn {.flip} when the mouse is over it.',
    'ابنِ card تنقلب على ظهرها: أضف {transform-style: preserve-3d} إلى {.flip}، واستخدم {backface-visibility} مع {.face} لإخفاء ظهر كل وجه. ثم اجعل {.back} مقلوبًا من البداية بزاوية {180deg}، وأدِر {.flip} عندما يمر الـ mouse فوقه.',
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
        '{.back} مقلوب من البداية',
        computed('.back', 'transform', { contains: 'matrix3d(' }),
      ),
      c(
        'hover',
        'A {:hover} rule has a {transform}',
        'توجد rule فيها {:hover} و{transform}',
        rule({ state: 'hover', property: 'transform' }),
      ),
    ],
  ),
  // Group 17, lessons 74–77: Animation.
  a(
    59,
    'Write your first animation: create {@keyframes} that change the background colour in at least two steps, then play them on {.box} for {3s}.',
    'اكتب أول animation: اكتب {@keyframes} تغيّر لون الخلفية في خطوتين على الأقل، ثم شغّلها على {.box} لمدة {3s}.',
    lines('<div class="box" style="width: 120px; height: 120px"></div>'),
    [
      c(
        'keyframes',
        '{@keyframes} with two steps change the background colour',
        'توجد {@keyframes} فيها خطوتان على الأقل وتغيّر لون الخلفية',
        { kind: 'css-keyframes', steps: 2, property: 'background-color' },
      ),
      c(
        'playing',
        '{.box} plays your {@keyframes}',
        '{.box} يستخدم الـ {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'box' },
      ),
      is('duration', '.box', 'animation-duration: 3s'),
    ],
  ),
  a(
    60,
    'Build a loading spinner: rotate {.spinner} forever with {@keyframes}, {animation-iteration-count: infinite} and a {linear} timing function.',
    'اصنع loading spinner: اكتب {@keyframes} تدير {.spinner}، واجعلها تتكرر دون توقف باستخدام {animation-iteration-count: infinite}، واجعل {animation-timing-function} هي {linear}.',
    lines(
      '<div class="spinner" style="width: 60px; height: 60px; border: 6px solid silver; border-top-color: teal; border-radius: 50%"></div>',
    ),
    [
      c(
        'keyframes',
        '{@keyframes} change the {transform}',
        'توجد {@keyframes} تغيّر {transform}',
        { kind: 'css-keyframes', property: 'transform' },
      ),
      c(
        'playing',
        '{.spinner} plays your {@keyframes}',
        '{.spinner} يستخدم الـ {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'spinner' },
      ),
      is('forever', '.spinner', 'animation-iteration-count: infinite'),
      is('linear', '.spinner', 'animation-timing-function: linear'),
    ],
  ),
  a(
    61,
    'Bounce a ball: move {.ball} with {@keyframes}, play it forward then back with {animation-direction: alternate}, start it after {1s}, and stop it while the mouse is over it with {animation-play-state}.',
    'اصنع كرة تتحرك ذهابًا وإيابًا: حرّك {.ball} باستخدام {@keyframes} و{animation-direction: alternate}، واجعل الـ animation تبدأ بعد {1s}. ثم أوقفها عندما يمر الـ mouse فوق الكرة باستخدام {animation-play-state}.',
    lines(
      '<div class="ball" style="width: 50px; height: 50px; background: tomato; border-radius: 50%"></div>',
    ),
    [
      c(
        'playing',
        '{.ball} plays your {@keyframes}',
        '{.ball} يستخدم الـ {@keyframes} التي كتبتها',
        { kind: 'css-animated', class: 'ball' },
      ),
      is('direction', '.ball', 'animation-direction: alternate'),
      is('delay', '.ball', 'animation-delay: 1s'),
      c(
        'pause',
        'A {:hover} rule has {animation-play-state: paused}',
        'توجد rule فيها {:hover} و{animation-play-state: paused}',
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
    'استخدم الـ child selector ({>}): اجعل لون الفقرات التي هي direct children لـ {.box} هو {red}. أما الفقرة الـ nested داخل element آخر فلا يتغير لونها.',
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
        'الفقرة الـ nested ليس لونها {red}',
        computed('p@2', 'color', { not: [colors.red] }),
      ),
      c(
        'child',
        'A selector uses {>}',
        'يوجد selector يستخدم {>}',
        rule({ uses: 'child' }),
      ),
    ],
  ),
  a(
    63,
    'Choose by neighbour: make the paragraph right after the {h2} {teal} with the {+} selector, and give every {li} that comes after {.start} an {orange} background with the {~} selector.',
    'استخدم الـ sibling selectors: استخدم {+} لتجعل لون الفقرة التي تأتي بعد {h2} مباشرة هو {teal}، واستخدم {~} لتجعل خلفية كل {li} يأتي بعد {.start} هي {orange}.',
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
        'الفقرة الثانية ليس لونها {teal}',
        computed('p@2', 'color', { not: [colors.teal] }),
      ),
      is('after-1', 'li@3', 'background-color: orange'),
      is('after-2', 'li@4', 'background-color: orange'),
      c(
        'before',
        'The first item has no {orange} background',
        'الـ {li} الأول ليست خلفيته {orange}',
        computed('li@1', 'background-color', { not: [colors.orange] }),
      ),
      c(
        'selectors',
        'A selector uses {~}',
        'يوجد selector يستخدم {~}',
        rule({ uses: 'sibling' }),
      ),
    ],
  ),
  a(
    64,
    'Choose by attribute: give the {email} input a {yellow} background, and make every link that opens in a new tab ({target="_blank"}) {green}. Add no class to the HTML.',
    'استخدم الـ attribute selectors: اجعل خلفية الـ {input} الذي نوعه {email} هي {yellow}، واجعل لون كل رابط له {target="_blank"} هو {green}. لا تضف أي class إلى الـ HTML.',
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
        'الـ {input} الذي نوعه {text} ليست خلفيته {yellow}',
        computed('input@1', 'background-color', { not: [colors.yellow] }),
      ),
      is('blank', 'a@2', 'color: green'),
      c(
        'same',
        'The other link is not {green}',
        'الرابط الآخر ليس لونه {green}',
        computed('a@1', 'color', { not: [colors.green] }),
      ),
      c(
        'attribute',
        'A selector uses {[ ]}',
        'يوجد selector يستخدم {[ ]}',
        rule({ uses: 'attribute' }),
      ),
    ],
  ),
  a(
    65,
    'Stripe a list: give every even {li} a {gold} background with {:nth-child()}, and make the first and the last items bold with {:first-child} and {:last-child}.',
    'لوّن الـ items بالتبادل: استخدم {:nth-child()} لتجعل خلفية كل {li} ترتيبه زوجي هي {gold}. ثم استخدم {:first-child} و{:last-child} لتجعل نص أول {li} وآخر {li} بخط {bold}.',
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
        'الـ {li} الثالث ليست خلفيته {gold}',
        computed('li@3', 'background-color', { not: [colors.gold] }),
      ),
      is('first', 'li@1', 'font-weight: bold', { value: '700' }),
      is('last', 'li@5', 'font-weight: bold', { value: '700' }),
      c(
        'nth',
        'A selector uses {:nth-child()}',
        'يوجد selector يستخدم {:nth-child()}',
        rule({ state: 'nth-child' }),
      ),
    ],
  ),
  a(
    66,
    'Choose everything but one: give every {.card} except {.active} an {opacity} of {0.5} with {:not()}.',
    'استخدم {:not()}: اجعل {opacity} لكل {.card} هو {0.5}، ما عدا {.active}.',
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
        'يوجد selector يستخدم {:not()}',
        rule({ state: 'not' }),
      ),
    ],
  ),
  a(
    67,
    'Show the state of a form: make the label right after a checked box {green} with {:checked}, and give the disabled field a {gray} background with {:disabled}.',
    'نسّق الـ form حسب حالتها: استخدم {:checked} لتجعل لون الـ {label} الذي يأتي بعد الـ checkbox المختار هو {green}، واستخدم {:disabled} لتجعل خلفية الـ {input} المعطّل هي {gray}.',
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
        'الـ {label} الذي بعد الـ checkbox غير المختار ليس لونه {green}',
        computed('label@2', 'color', { not: [colors.green] }),
      ),
      is('disabled', 'input@3', 'background-color: gray'),
      c(
        'states',
        'A selector uses {:checked}',
        'يوجد selector يستخدم {:checked}',
        rule({ state: 'checked' }),
      ),
    ],
  ),
  a(
    68,
    'Choose by type and by content: make the first paragraph of {.article} {purple} with {:first-of-type} (a heading comes before it), and hide the boxes that have nothing inside with {:empty}.',
    'استخدم {:first-of-type} لتجعل لون أول فقرة في {.article} هو {purple}، مع أن قبلها heading. ثم استخدم {:empty} لإخفاء الـ boxes التي ليس بداخلها أي شيء.',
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
        'الفقرة الثانية ليس لونها {purple}',
        computed('p@2', 'color', { not: [colors.purple] }),
      ),
      is('empty', '.box@2', 'display: none'),
      c(
        'full',
        'The full box still shows',
        'الـ box الذي فيه محتوى ما زال ظاهرًا',
        computed('.box@1', 'display', { not: ['none'] }),
      ),
      c(
        'of-type',
        'A selector uses {:first-of-type}',
        'يوجد selector يستخدم {:first-of-type}',
        rule({ state: 'first-of-type' }),
      ),
    ],
  ),
  a(
    69,
    'Guide the typing: change the border colour of the input when the visitor types in it with {:focus}, remove its outline there, and make the hint text {crimson} with {::placeholder}.',
    'نسّق الـ {input} أثناء الكتابة: استخدم {:focus} لتغيير {border-color} وإزالة الـ {outline}، واستخدم {::placeholder} لتجعل لون الـ placeholder هو {crimson}.',
    lines('<input type="text" placeholder="Your name">'),
    [
      c(
        'border',
        'A {:focus} rule changes the border colour',
        'توجد rule فيها {:focus} تغيّر {border-color}',
        rule({ state: 'focus', property: 'border-top-color' }),
      ),
      c(
        'outline',
        'A {:focus} rule removes the outline',
        'توجد rule فيها {:focus} تزيل {outline}',
        rule({ state: 'focus', property: 'outline-style', contains: 'none' }),
      ),
      c(
        'placeholder',
        'A {::placeholder} rule sets the colour {crimson}',
        'توجد rule فيها {::placeholder} تجعل اللون {crimson}',
        rule({ state: 'placeholder', property: 'color', contains: 'crimson' }),
      ),
    ],
  ),
  // Group 19, lessons 83–85: Media Queries.
  a(
    70,
    'Hide a part on small screens: write a media query for screens up to {600px} wide ({max-width}) that hides {.sidebar}.',
    'أخفِ جزءًا من الصفحة على الشاشات الصغيرة: اكتب media query تستخدم {max-width: 600px} وتخفي {.sidebar}.',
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
        'توجد بداخلها rule تحدد {display}',
        { kind: 'css-media', feature: 'max-width', property: 'display' },
      ),
    ],
  ),
  a(
    71,
    'Start from the phone: write the phone styles first, with the items of {.cards} under each other in one grid column. Then add a media query for {768px} and wider ({min-width}) that gives {.cards} more columns.',
    'ابدأ بالموبايل (mobile first): رتّب الـ items في {.cards} باستخدام grid من عمود واحد. ثم اكتب media query تستخدم {min-width: 768px} وتجعل في {.cards} أكثر من عمود.',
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
        'توجد بداخلها rule تحدد أعمدة الـ grid',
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
    'استخدم أكثر من media query: اجعل {.menu} flex container لتظهر الروابط في صف واحد، ثم اجعلها تترتب في عمود على الشاشات التي عرضها {500px} أو أقل. وأضف {prefers-color-scheme} لتجعل خلفية الصفحة داكنة إذا كان المستخدم يفضّل الـ dark mode.',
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
        'توجد media query فيها {max-width} تحدد {flex-direction}',
        { kind: 'css-media', feature: 'max-width', property: 'flex-direction' },
      ),
      c(
        'dark',
        'A {prefers-color-scheme} media query sets a background colour',
        'توجد media query فيها {prefers-color-scheme} تحدد لون الخلفية',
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
    'ابدأ framework صغيرًا خاصًا بك: اكتب ثلاثة classes يمكن استخدامها في أي مكان: {.d-flex} تجعل {display} هو {flex}، و{.p-20} تضيف {padding} بقيمة {20px} من كل الجهات، و{.c-white} تجعل لون النص {white}. الـ HTML يستخدمها بالفعل.',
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
    'استخدم الـ global values: المتصفح له default style للـ {h2} والرابط و{hr}. استخدم {font-size: initial} لتعيد حجم {h2} إلى القيمة الأصلية، و{color: inherit} ليأخذ الرابط لون الـ parent، و{border: unset} لتزيل الـ border من {.plain}.',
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
