// The JavaScript course's on-platform exercises: one per JavaScript
// assignment slot of the content inventory, in lesson order, with its task
// text, starter and check criteria. Each is our own exercise, written by
// Elzero Learning Companion from the group and lesson titles only (#9 rights
// rule): it is not Elzero's assignment text, and the page says so. The
// reference solutions are test fixtures only (apps/web/test-fixtures), never
// shipped. Pending the owner's content review, like the HTML exercises.
//
// Plain data: assignment-tasks.ts and assignment-checks.ts parse it into the
// committed catalogs. Every criterion id starts with js-NNN- (the assignment
// number), so no id is shared; assignments 1 to 3 keep the ids of their
// first release (#125).
//
// In a text, «code» is a piece of code. The Arabic text isolates it, so its
// brackets, quotes and dots stay in place in a right-to-left line.
//
// An exercise on lessons before functions keeps the program flat; from the
// If Condition lessons on, a function the starter opens lets the check try
// more than one input.

type Raw = Record<string, unknown>;
type RawCriterion = { id: string; en: string; ar: string; check: Raw };
export type JsAssignment = {
  assignmentKey: string;
  en: string;
  ar: string;
  starter: { html: string; css: string; script: string };
  // The program gets a page built from the starter's HTML.
  page?: true;
  criteria: RawCriterion[];
};

const english = (text: string) => text.replace(/[«»]/g, '');
const arabic = (text: string) =>
  text.replace(/«/g, '\u2066').replace(/»/g, '\u2069');

// A value as the learner would write it.
const shown = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(shown).join(', ')}]`;
  if (value !== null && typeof value === 'object')
    return `{ ${Object.entries(value)
      .map(([k, v]) => `${k}: ${shown(v)}`)
      .join(', ')} }`;
  return JSON.stringify(value);
};
const c = (id: string, en: string, ar: string, check: Raw): RawCriterion => ({
  id,
  en: english(en),
  ar: arabic(ar),
  check,
});
const invoked = (name: string, args: unknown[]) =>
  `${name}(${args.map(shown).join(', ')})`;

// name(...args) returns expect.
const call = (id: string, name: string, args: unknown[], expect: unknown) =>
  c(
    id,
    `«${invoked(name, args)}» returns «${shown(expect)}»`,
    `«${invoked(name, args)}» تُرجع «${shown(expect)}»`,
    { kind: 'js-call', name, args, expect },
  );
const resolves = (id: string, name: string, args: unknown[], expect: unknown) =>
  c(
    id,
    `The promise of «${invoked(name, args)}» gives «${shown(expect)}»`,
    `الـ promise من «${invoked(name, args)}» يعطي «${shown(expect)}»`,
    { kind: 'js-resolves', name, args, expect },
  );
// A top-level variable.
const value = (name: string, expect: unknown) =>
  c(
    name.toLowerCase(),
    `«${name}» is «${shown(expect)}»`,
    `قيمة «${name}» هي «${shown(expect)}»`,
    { kind: 'js-value', name, expect },
  );
// The program's console.log lines, all of them, in order.
const logs = (...expectLines: string[]) => {
  const all = expectLines.join(' | ');
  return c(
    'output',
    `The console shows, one per line: «${all}»`,
    `تظهر في الـ console، كل واحدة في سطر: «${all}»`,
    { kind: 'js-console', expectLines, match: 'trimmed' },
  );
};
const usesNames: Record<string, string> = {
  '=>': 'arrow',
  '...': 'spread',
  '`': 'template',
  '?': 'ternary',
  '??': 'nullish',
  '||': 'or',
  '&&': 'and',
  '**': 'power',
  '#': 'private',
  '%': 'remainder',
};
const uses = (word: string, ...or: string[]) =>
  c(
    `uses-${usesNames[word] ?? word.replace('.', '').toLowerCase()}`,
    `The code uses «${[word, ...or].join(' / ')}»`,
    `الكود يستخدم «${[word, ...or].join(' / ')}»`,
    { kind: 'js-uses', words: [word, ...or] },
  );
// new name(...args), then the calls; `read` names a property.
const made = (
  id: string,
  name: string,
  args: unknown[],
  calls: [string, ...unknown[]][],
  expect: unknown,
  property?: string,
) => {
  const code = [
    `new ${invoked(name, args)}`,
    ...calls.map(([method, ...rest]) => invoked(method, rest)),
    ...(property ? [property] : []),
  ].join('.');
  const steps =
    calls.length > 1 || (calls.length === 1 && property !== undefined);
  return c(
    id,
    steps
      ? `«${code}», step by step, gives «${shown(expect)}»`
      : `«${code}» gives «${shown(expect)}»`,
    steps
      ? `«${code}» خطوة بخطوة تعطي «${shown(expect)}»`
      : `«${code}» تعطي «${shown(expect)}»`,
    {
      kind: 'js-instance',
      name,
      args,
      calls: calls.map(([method, ...rest]) => ({ method, args: rest })),
      ...(property && { property }),
      expect,
    },
  );
};
// What the page holds: a target as tag, .class, #id and @n (the nth one).
const targetPattern =
  /^([a-z][a-z0-9]*)?(?:\.([\w-]+))?(?:#([\w-]+))?(?:@(\d+))?$/;
const on = (target: string): Raw => {
  const [, tag, name, id, nth] = targetPattern.exec(target)!;
  return {
    ...(tag && { tag }),
    ...(name && { class: name }),
    ...(id && { id }),
    ...(nth && { nth: Number(nth) }),
  };
};
const page = (
  id: string,
  target: string,
  rest: Raw,
  en: string,
  ar: string,
  ...events: [type: string, target: string, value?: string][]
) =>
  c(id, en, ar, {
    kind: 'js-page',
    ...(events.length && {
      events: events.map(([type, at, typed]) => ({
        type,
        ...on(at),
        ...(typed !== undefined && { value: typed }),
      })),
    }),
    ...on(target),
    ...rest,
  });

const lines = (...rows: string[]) => `${rows.join('\n')}\n`;
const write = '// Write your code here';
const plain = (n: number) =>
  `javascript.assignment-${String(n).padStart(3, '0')}`;
const a = (
  n: number,
  en: string,
  ar: string,
  script: string,
  criteria: RawCriterion[],
  html?: string,
): JsAssignment => ({
  assignmentKey: plain(n),
  en: english(en),
  ar: arabic(ar),
  starter: { html: html ?? '', css: '', script },
  ...(html !== undefined && { page: true as const }),
  criteria: criteria.map((one) => ({
    ...one,
    id: n <= 3 ? one.id : `js-${String(n).padStart(3, '0')}-${one.id}`,
  })),
});
// A function the starter opens for the learner.
const open = (...heads: string[]) =>
  lines(...heads.map((head) => `function ${head} {\n  ${write}\n}`));

export const jsAssignments: JsAssignment[] = [
  // Group 1, lessons 1–9: Introduction.
  a(
    1,
    'Print your first values: use «console.log()» to show «10», then «20», each on its own line.',
    'اطبع أول قيم لك: استخدم «console.log()» لعرض «10» ثم «20»، كل رقم في سطر.',
    lines(write),
    [
      c(
        'js-logs-ten-then-twenty',
        'Prints 10, then 20, each on its own line',
        'يطبع 10 ثم 20، كل رقم في سطر',
        {
          kind: 'js-console',
          expectLines: ['10', '20'],
          match: 'trimmed',
        },
      ),
    ],
  ),
  a(
    2,
    'Bring a line back: the function below should add two numbers, but its only line is a comment, so it does nothing. Turn the comment into code.',
    'أعِد السطر إلى العمل: الدالة التالية يفترض أن تجمع رقمين، لكن سطرها الوحيد تعليق فلا تفعل شيئًا. حوّل التعليق إلى كود.',
    lines('function sum(a, b) {', '  // return a + b;', '}'),
    [
      c(
        'js-sum-two-numbers',
        'sum(2, 3) returns 5',
        'الدالة sum(2, 3) تُرجع 5',
        { kind: 'js-call', name: 'sum', args: [2, 3], expect: 5 },
      ),
      c('js-sum-negative', 'sum(-4, 4) returns 0', 'الدالة sum(-4, 4) تُرجع 0', {
        kind: 'js-call',
        name: 'sum',
        args: [-4, 4],
        expect: 0,
      }),
    ],
  ),
  a(
    3,
    'Read code and comments: this function checks an age, but the line that refuses anything other than a number is inside a multi-line comment, and the old last line hides the right answer. Bring the first one back, and turn the old one into a comment.',
    'اقرأ الكود والتعليقات: هذه الدالة تفحص العمر، لكن السطر الذي يرفض أي شيء غير الأرقام موجود داخل تعليق متعدد الأسطر، والسطر القديم يخفي الإجابة الصحيحة. أعِد الأول إلى العمل، وحوّل السطر القديم إلى تعليق.',
    lines(
      'function checkAge(age) {',
      '  /*',
      '  if (typeof age !== "number") throw new Error("Age must be a number");',
      '  */',
      '  return "old answer";',
      '  return age >= 18 ? "adult" : "child";',
      '}',
    ),
    [
      c(
        'js-check-age-adult',
        'checkAge(20) returns "adult"',
        'الدالة checkAge(20) تُرجع "adult"',
        { kind: 'js-call', name: 'checkAge', args: [20], expect: 'adult' },
      ),
      c(
        'js-check-age-child',
        'checkAge(9) returns "child"',
        'الدالة checkAge(9) تُرجع "child"',
        { kind: 'js-call', name: 'checkAge', args: [9], expect: 'child' },
      ),
      c(
        'js-check-age-not-number',
        'checkAge("ten") throws an error',
        'الدالة checkAge("ten") ترمي خطأ',
        { kind: 'js-throws', name: 'checkAge', args: ['ten'] },
      ),
    ],
  ),
  a(
    4,
    'Write on the page: use «document.write()» to add an «h1» heading with the text «Hello JavaScript», then a paragraph («p») with any text.',
    'اكتب على الصفحة: استخدم «document.write()» لإضافة عنوان «h1» نصه «Hello JavaScript»، ثم فقرة («p») بأي نص.',
    lines(write),
    [
      page(
        'h1',
        'h1',
        { text: 'Hello JavaScript' },
        'The page has an «h1» with «Hello JavaScript»',
        'في الصفحة عنوان «h1» نصه «Hello JavaScript»',
      ),
      page(
        'p',
        'p',
        { count: 1 },
        'The page has one paragraph',
        'في الصفحة فقرة واحدة',
      ),
    ],
    '',
  ),
  a(
    5,
    'Show different kinds of values in the console, each in its own «console.log()»: the text «JavaScript», the number «2027», then the list «[1, 2, 3]».',
    'اعرض أنواعًا مختلفة من القيم في الـ console، كل قيمة في «console.log()» خاصة بها: النص «JavaScript»، ثم الرقم «2027»، ثم القائمة «[1, 2, 3]».',
    lines(write),
    [logs('JavaScript', '2027', '[1, 2, 3]')],
  ),
  a(
    6,
    'Reach an element from your script: change the text of the heading with the id «title» to «Changed by JavaScript», using «document.getElementById()» and «innerHTML».',
    'صِل إلى عنصر من الكود: غيّر نص العنوان الذي له «id» قيمته «title» إلى «Changed by JavaScript» باستخدام «document.getElementById()» و«innerHTML».',
    lines(write),
    [
      page(
        'title',
        'h1#title',
        { text: 'Changed by JavaScript' },
        'The heading says «Changed by JavaScript»',
        'العنوان يقول «Changed by JavaScript»',
      ),
      page(
        'other',
        'p',
        { text: 'This paragraph stays as it is.' },
        'The paragraph did not change',
        'الفقرة لم تتغير',
      ),
    ],
    lines(
      '<h1 id="title">Old title</h1>',
      '<p>This paragraph stays as it is.</p>',
    ),
  ),
  // Group 2, lessons 10–17: Data Types And Variables.
  a(
    7,
    'Ask for the type: print the «typeof» of each of these values, in this order: «"Sara"», «25», «true», «[1, 2]», «undefined», «null».',
    'اسأل عن النوع: اطبع «typeof» لكل قيمة من هذه القيم بهذا الترتيب: «"Sara"»، «25»، «true»، «[1, 2]»، «undefined»، «null».',
    lines(write),
    [
      logs('string', 'number', 'boolean', 'object', 'undefined', 'object'),
      uses('typeof'),
    ],
  ),
  a(
    8,
    'Choose the right keyword: create «country» with the value «"Egypt"», which never changes, and «age» with the value «20». Then change «age» to «21».',
    'اختر الكلمة المناسبة: أنشئ «country» بالقيمة «"Egypt"» ولا تتغير أبدًا، و«age» بالقيمة «20». ثم غيّر «age» إلى «21».',
    lines(write),
    [value('country', 'Egypt'), value('age', 21), uses('const'), uses('let')],
  ),
  a(
    9,
    'Escape the special characters: print «She said: "I\'m learning"» with its quotes, then print «One» and «Two» on two lines with a single «console.log()» and «\\n».',
    'تعامل مع الرموز الخاصة: اطبع «She said: "I\'m learning"» بعلامات التنصيص التي فيها، ثم اطبع «One» و«Two» في سطرين باستخدام «console.log()» واحدة و«\\n».',
    lines(write),
    [
      c(
        'output',
        'Prints the sentence with its quotes, then two lines from one «console.log()»',
        'يطبع الجملة بعلامات التنصيص، ثم سطرين من «console.log()» واحدة',
        {
          kind: 'js-console',
          expectLines: ['She said: "I\'m learning"', 'One\nTwo'],
          match: 'trimmed',
        },
      ),
    ],
  ),
  a(
    10,
    'Build a sentence with a template literal: from the three variables, create «message» with the value «Mona finished 5 of 8 lessons». Do not type the name or the numbers again.',
    'ابنِ جملة باستخدام template literal: من المتغيرات الثلاثة أنشئ «message» بالقيمة «Mona finished 5 of 8 lessons». لا تكتب الاسم أو الأرقام مرة أخرى.',
    lines(
      'const student = "Mona";',
      'const done = 5;',
      'const all = 8;',
      write,
    ),
    [value('message', 'Mona finished 5 of 8 lessons'), uses('`')],
  ),
  // Group 3, lessons 18–22: Operators.
  a(
    11,
    'Calculate with «a» and «b»: print their sum, their difference, their product, then the remainder of dividing «a» by «b».',
    'احسب باستخدام «a» و«b»: اطبع مجموعهما، ثم الفرق بينهما، ثم حاصل ضربهما، ثم باقي قسمة «a» على «b».',
    lines('const a = 17;', 'const b = 5;', write),
    [logs('22', '12', '85', '2'), uses('%')],
  ),
  a(
    12,
    'Turn text into numbers with the unary operators: «price» is a string. Create «total», which is the price as a number plus «50», and «discount», which is the price as a negative number.',
    'حوّل النص إلى رقم باستخدام المعاملات الأحادية: «price» نص. أنشئ «total» وهي السعر كرقم زائد «50»، و«discount» وهي السعر كرقم سالب.',
    lines('const price = "100";', write),
    [value('total', 150), value('discount', -100)],
  ),
  a(
    13,
    'See type coercion at work: create «joined» from «"10" + 5», «difference» from «"10" - 5» and «counted» from «true + 1». Then print the «typeof» of «joined» and of «difference».',
    'شاهد التحويل التلقائي للأنواع: أنشئ «joined» من «"10" + 5»، و«difference» من «"10" - 5»، و«counted» من «true + 1». ثم اطبع «typeof» لكل من «joined» و«difference».',
    lines(write),
    [
      value('joined', '105'),
      value('difference', 5),
      value('counted', 2),
      logs('string', 'number'),
    ],
  ),
  a(
    14,
    'Update a variable with the assignment operators: starting from «10», add «5», multiply by «2», subtract «4», then divide by «2». Print «points» after every step.',
    'حدّث متغيرًا باستخدام معاملات الإسناد: بدءًا من «10» أضف «5»، ثم اضرب في «2»، ثم اطرح «4»، ثم اقسم على «2». اطبع «points» بعد كل خطوة.',
    lines('let points = 10;', write),
    [logs('15', '30', '26', '13'), value('points', 13)],
  ),
  // Group 4, lessons 23–26: Numbers.
  a(
    15,
    'Write one million in three ways and print each one: with underscores («1_000_000»), with «e», and with the power operator «**».',
    'اكتب المليون بثلاث طرق واطبع كل واحدة: بالشرطة السفلية («1_000_000»)، وبحرف «e»، وبمعامل الأس «**».',
    lines(write),
    [logs('1000000', '1000000', '1000000'), uses('**')],
  ),
  a(
    16,
    'Read numbers out of a text: from «width», create «whole» with «parseInt()» and «exact» with «parseFloat()». Then create «short» from «pi», with one digit after the point, using «toFixed()».',
    'استخرج الأرقام من نص: من «width» أنشئ «whole» باستخدام «parseInt()» و«exact» باستخدام «parseFloat()». ثم أنشئ «short» من «pi» برقم واحد بعد العلامة باستخدام «toFixed()».',
    lines('const width = "150.75px";', 'const pi = 3.14159;', write),
    [value('whole', 150), value('exact', 150.75), value('short', '3.1')],
  ),
  a(
    17,
    'Check your numbers: print whether «10.5» is an integer, whether «10» is an integer, then whether «"text" * 2» is «NaN», with «Number.isInteger()» and «Number.isNaN()».',
    'افحص الأرقام: اطبع هل «10.5» عدد صحيح، وهل «10» عدد صحيح، ثم هل «"text" * 2» هي «NaN»، باستخدام «Number.isInteger()» و«Number.isNaN()».',
    lines(write),
    [logs('false', 'true', 'true')],
  ),
  a(
    18,
    'Round in every direction with «Math»: from «score», create «near» (the nearest whole number), «up» (always up) and «down» (always down).',
    'قرّب في كل اتجاه باستخدام «Math»: من «score» أنشئ «near» (أقرب عدد صحيح)، و«up» (لأعلى دائمًا)، و«down» (لأسفل دائمًا).',
    lines('const score = 7.6;', write),
    [value('near', 8), value('up', 8), value('down', 7)],
  ),
  a(
    19,
    'Find the ends: create «highest» and «lowest» from the numbers «12», «45», «7» and «30» with «Math.max()» and «Math.min()», then «range», the difference between them.',
    'أوجد الطرفين: أنشئ «highest» و«lowest» من الأرقام «12» و«45» و«7» و«30» باستخدام «Math.max()» و«Math.min()»، ثم «range» وهي الفرق بينهما.',
    lines(write),
    [value('highest', 45), value('lowest', 7), value('range', 38)],
  ),
  a(
    20,
    'Use more of «Math»: create «square» (5 to the power of 2), «root» (the square root of 81), «cut» («-9.7» without its fraction) and «positive» (the absolute value of «-15»).',
    'استخدم المزيد من «Math»: أنشئ «square» (5 أس 2)، و«root» (الجذر التربيعي لـ 81)، و«cut» («-9.7» بدون الكسر)، و«positive» (القيمة المطلقة لـ «-15»).',
    lines(write),
    [
      value('square', 25),
      value('root', 9),
      value('cut', -9),
      value('positive', 15),
    ],
  ),
  a(
    21,
    'Number challenge: «price» and «quantity» are strings. Create «total»: the price without its fraction, times the quantity, as a number.',
    'تحدي الأرقام: «price» و«quantity» نصّان. أنشئ «total»: السعر بدون الكسر مضروبًا في الكمية، على أن تكون رقمًا.',
    lines('const price = "250.99 EGP";', 'const quantity = "3";', write),
    [value('total', 750)],
  ),
  // Group 5, lessons 27–30: Strings And Methods.
  a(
    22,
    'Clean and cut a text: from «text», create «clean» without the spaces at its ends, «size», the number of its characters after cleaning, «loud», the clean text in capital letters, and «word», the part «love» cut out of it.',
    'نظّف النص وقصّه: من «text» أنشئ «clean» بدون المسافات في طرفيه، و«size» وهو عدد حروفه بعد التنظيف، و«loud» وهو النص النظيف بحروف كبيرة، و«word» وهي الجزء «love» مقصوصًا منه.',
    lines('const text = "  I love JavaScript  ";', write),
    [
      value('clean', 'I love JavaScript'),
      value('size', 17),
      value('loud', 'I LOVE JAVASCRIPT'),
      value('word', 'love'),
    ],
  ),
  a(
    23,
    'String challenge: from «animal», create «title» with a capital first letter. From «skills», create the array «list» of its three words, and «knowsCss», which says whether the text includes «css».',
    'تحدي النصوص: من «animal» أنشئ «title» بحرف أول كبير. ومن «skills» أنشئ المصفوفة «list» من كلماتها الثلاث، و«knowsCss» التي توضح هل يحتوي النص على «css».',
    lines('const animal = "elephant";', 'const skills = "html,css,js";', write),
    [
      value('title', 'Elephant'),
      value('list', ['html', 'css', 'js']),
      value('knowsCss', true),
    ],
  ),
  // Group 6, lessons 31–32: Comparison & Logical Operators.
  a(
    24,
    'Compare values and types: with «number» and «text», print the result of «==», then «===», then «!=», then «!==».',
    'قارن القيمة والنوع: باستخدام «number» و«text» اطبع نتيجة «==» ثم «===» ثم «!=» ثم «!==».',
    lines('const number = 10;', 'const text = "10";', write),
    [logs('true', 'false', 'false', 'true')],
  ),
  a(
    25,
    'Join conditions: create «canEnter», true when the age is 18 or more and there is a ticket, and «canRelax», true when it is a holiday or the work is done.',
    'اجمع الشروط: أنشئ «canEnter» وتكون true عندما يكون العمر 18 أو أكثر ومعه تذكرة، و«canRelax» وتكون true عندما يكون اليوم إجازة أو انتهى العمل.',
    lines(
      'const age = 20;',
      'const hasTicket = false;',
      'const isHoliday = false;',
      'const workDone = true;',
      write,
    ),
    [value('canEnter', false), value('canRelax', true), uses('&&'), uses('||')],
  ),
  a(
    26,
    'Check a range and turn an answer around: create «isInRange», true when «score» is more than «50» and at most «100», and «isOpen», the opposite of «isClosed».',
    'افحص نطاقًا واعكس إجابة: أنشئ «isInRange» وتكون true عندما تكون «score» أكبر من «50» ولا تتجاوز «100»، و«isOpen» وهي عكس «isClosed».',
    lines('const score = 100;', 'const isClosed = false;', write),
    [value('isInRange', true), value('isOpen', true), uses('&&')],
  ),
  // Group 7, lessons 33–37: If Condition.
  a(
    27,
    'Grade a score with «if», «else if» and «else»: return «"Excellent"» for 85 or more, «"Pass"» for 50 or more, and «"Fail"» for less. The function is open; write its body.',
    'قيّم الدرجة باستخدام «if» و«else if» و«else»: أرجِع «"Excellent"» لـ 85 فأكثر، و«"Pass"» لـ 50 فأكثر، و«"Fail"» لما هو أقل. الدالة مفتوحة، اكتب ما بداخلها.',
    open('gradeOf(score)'),
    [
      call('excellent', 'gradeOf', [85], 'Excellent'),
      call('pass', 'gradeOf', [50], 'Pass'),
      call('fail', 'gradeOf', [49], 'Fail'),
      uses('if'),
    ],
  ),
  a(
    28,
    'Nest your conditions: a ticket is free («0») for anyone under 12. For everyone else it costs «50» for a student and «100» for the rest.',
    'ضع شرطًا داخل شرط: التذكرة مجانية («0») لمن هو أصغر من 12. ولغيره سعرها «50» للطالب و«100» لغير الطالب.',
    open('ticketPrice(age, isStudent)'),
    [
      call('child', 'ticketPrice', [8, true], 0),
      call('student', 'ticketPrice', [20, true], 50),
      call('adult', 'ticketPrice', [30, false], 100),
    ],
  ),
  a(
    29,
    'Answer in one line with the conditional (ternary) operator: return «"positive"», «"negative"» or «"zero"» for the number.',
    'أجب في سطر واحد باستخدام المعامل الشرطي (ternary): أرجِع «"positive"» أو «"negative"» أو «"zero"» حسب الرقم.',
    open('signOf(number)'),
    [
      call('positive', 'signOf', [7], 'positive'),
      call('negative', 'signOf', [-3], 'negative'),
      call('zero', 'signOf', [0], 'zero'),
      uses('?'),
    ],
  ),
  a(
    30,
    'Know the difference between «??» and «||»: «priceOf» returns the price, or «100» only when it is «null» or «undefined» (a price of «0» stays «0»). «nameOf» returns the name, or «"Guest"» for any empty value.',
    'اعرف الفرق بين «??» و«||»: الدالة «priceOf» تُرجع السعر، أو «100» فقط عندما يكون «null» أو «undefined» (السعر «0» يبقى «0»). والدالة «nameOf» تُرجع الاسم، أو «"Guest"» لأي قيمة فارغة.',
    open('priceOf(price)', 'nameOf(name)'),
    [
      call('price-null', 'priceOf', [null], 100),
      call('price-zero', 'priceOf', [0], 0),
      call('name-empty', 'nameOf', [''], 'Guest'),
      call('name', 'nameOf', ['Omar'], 'Omar'),
      uses('??'),
    ],
  ),
  // Group 8, lessons 38–39: Switch Statement.
  a(
    31,
    'Sort the days with «switch»: return «"Weekend"» for «"Friday"» and «"Saturday"», «"Workday"» for the other five days, and «"Unknown day"» for anything else.',
    'صنّف الأيام باستخدام «switch»: أرجِع «"Weekend"» لـ «"Friday"» و«"Saturday"»، و«"Workday"» للأيام الخمسة الأخرى، و«"Unknown day"» لأي شيء آخر.',
    open('dayType(day)'),
    [
      call('friday', 'dayType', ['Friday'], 'Weekend'),
      call('saturday', 'dayType', ['Saturday'], 'Weekend'),
      call('monday', 'dayType', ['Monday'], 'Workday'),
      call('other', 'dayType', ['Someday'], 'Unknown day'),
      uses('switch'),
    ],
  ),
  // Group 9, lessons 40–47: Arrays And Methods.
  a(
    32,
    'Create and change an array: make «friends» with «"Ali"», «"Mona"» and «"Omar"». Change the second one to «"Hana"» by its index, then print the length of the array.',
    'أنشئ مصفوفة وعدّلها: أنشئ «friends» وفيها «"Ali"» و«"Mona"» و«"Omar"». غيّر العنصر الثاني إلى «"Hana"» عن طريق رقمه (index)، ثم اطبع طول المصفوفة.',
    lines(write),
    [value('friends', ['Ali', 'Hana', 'Omar']), logs('3')],
  ),
  a(
    33,
    'Add and remove: put «1» at the start of «numbers», add «5» and «6» at its end, then take the last one out and keep it in «last».',
    'أضف واحذف: ضع «1» في بداية «numbers»، وأضف «5» و«6» في نهايتها، ثم أخرج العنصر الأخير واحتفظ به في «last».',
    lines('const numbers = [2, 3, 4];', write),
    [value('numbers', [1, 2, 3, 4, 5]), value('last', 6)],
  ),
  a(
    34,
    'Search an array: create «place», the index of the first «"red"», «lastPlace», the index of the last «"red"», and «hasPink», which says whether «"pink"» is there.',
    'ابحث في مصفوفة: أنشئ «place» وهي رقم أول «"red"»، و«lastPlace» وهي رقم آخر «"red"»، و«hasPink» التي توضح هل «"pink"» موجود.',
    lines('const colors = ["blue", "red", "green", "red", "black"];', write),
    [value('place', 1), value('lastPlace', 3), value('hasPink', false)],
  ),
  a(
    35,
    'Put the names in order: sort «names» from A to Z and print the first one, then reverse the array.',
    'رتّب الأسماء: رتّب «names» من A إلى Z واطبع أول اسم، ثم اعكس المصفوفة.',
    lines('const names = ["Mona", "Sara", "Ali", "Hana"];', write),
    [logs('Ali'), value('names', ['Sara', 'Mona', 'Hana', 'Ali'])],
  ),
  a(
    36,
    'Copy a part and change a part: create «middle» with «"b"», «"c"» and «"d"» using «slice()». Then, with one «splice()», remove «"b"» and «"c"» from «letters» and put «"x"» in their place.',
    'انسخ جزءًا وغيّر جزءًا: أنشئ «middle» وفيها «"b"» و«"c"» و«"d"» باستخدام «slice()». ثم باستخدام «splice()» واحدة احذف «"b"» و«"c"» من «letters» وضع «"x"» مكانهما.',
    lines('const letters = ["a", "b", "c", "d", "e"];', write),
    [value('middle', ['b', 'c', 'd']), value('letters', ['a', 'x', 'd', 'e'])],
  ),
  a(
    37,
    'Join arrays: create «track» from «first» followed by «second», then «sentence», the items of «track» as one text with « > » between them.',
    'ادمج المصفوفات: أنشئ «track» من «first» ثم «second»، ثم «sentence» وهي عناصر «track» في نص واحد بينها « > ».',
    lines(
      'const first = ["HTML", "CSS"];',
      'const second = ["JavaScript", "React"];',
      write,
    ),
    [
      value('track', ['HTML', 'CSS', 'JavaScript', 'React']),
      value('sentence', 'HTML > CSS > JavaScript > React'),
    ],
  ),
  // Group 10, lessons 48–53: Loop - For.
  a(
    38,
    'Repeat with «for»: print the numbers from «1» to «5».',
    'كرّر باستخدام «for»: اطبع الأرقام من «1» إلى «5».',
    lines(write),
    [logs('1', '2', '3', '4', '5'), uses('for')],
  ),
  a(
    39,
    'Loop on an array: print every name with its number before it, like «1: Ali».',
    'مرّ على مصفوفة: اطبع كل اسم وقبله رقمه، مثل «1: Ali».',
    lines('const names = ["Ali", "Mona", "Omar"];', write),
    [logs('1: Ali', '2: Mona', '3: Omar'), uses('for')],
  ),
  a(
    40,
    'Put a loop inside a loop: for every size, print it with every colour, like «S - red».',
    'ضع حلقة داخل حلقة: اطبع كل مقاس مع كل لون، مثل «S - red».',
    lines(
      'const sizes = ["S", "M"];',
      'const colors = ["red", "blue", "black"];',
      write,
    ),
    [
      logs(
        'S - red',
        'S - blue',
        'S - black',
        'M - red',
        'M - blue',
        'M - black',
      ),
      uses('for'),
    ],
  ),
  a(
    41,
    'Control the loop: count from «1» to «10», skip the multiples of «3» with «continue», and stop completely at «8» with «break» before printing it.',
    'تحكّم في الحلقة: عدّ من «1» إلى «10»، وتخطَّ مضاعفات «3» باستخدام «continue»، وتوقف تمامًا عند «8» باستخدام «break» قبل طباعته.',
    lines(write),
    [logs('1', '2', '4', '5', '7'), uses('continue'), uses('break')],
  ),
  a(
    42,
    'Collect while you loop: add the even numbers of «numbers» together in «total».',
    'اجمع أثناء التكرار: اجمع الأرقام الزوجية من «numbers» في «total».',
    lines('const numbers = [1, 2, 4, 5, 6, 9];', 'let total = 0;', write),
    [value('total', 12), uses('for')],
  ),
  a(
    43,
    'Count down in steps: print from «20» down to «0», five at a time, with one «for» loop.',
    'عدّ تنازليًا بخطوات: اطبع من «20» إلى «0»، خمسة في كل مرة، بحلقة «for» واحدة.',
    lines(write),
    [logs('20', '15', '10', '5', '0'), uses('for')],
  ),
  a(
    44,
    'Show products on the page: for every product, add a «div» with the class «product» and the product name inside it to the page. Use a loop.',
    'اعرض المنتجات على الصفحة: لكل منتج أضف إلى الصفحة عنصر «div» له الصنف «product» وبداخله اسم المنتج. استخدم حلقة.',
    lines('const products = ["Keyboard", "Mouse", "Screen"];', write),
    [
      page(
        'count',
        '.product',
        { count: 3 },
        'The page has three «.product» elements',
        'في الصفحة ثلاثة عناصر «.product»',
      ),
      page(
        'first',
        '.product@1',
        { text: 'Keyboard' },
        'The first one says «Keyboard»',
        'الأول نصه «Keyboard»',
      ),
      page(
        'last',
        '.product@3',
        { text: 'Screen' },
        'The last one says «Screen»',
        'الأخير نصه «Screen»',
      ),
      uses('for', '.forEach', 'while'),
    ],
    lines('<h1>Products</h1>'),
  ),
  // Group 11, lessons 54–56: Loop - While.
  a(
    45,
    'Count down with «while»: print from «3» to «1», then print «Go!» once after the loop.',
    'عدّ تنازليًا باستخدام «while»: اطبع من «3» إلى «1»، ثم اطبع «Go!» مرة واحدة بعد الحلقة.',
    lines('let counter = 3;', write),
    [logs('3', '2', '1', 'Go!'), uses('while')],
  ),
  // Group 12, lessons 57–63: Function And Parameters.
  a(
    46,
    'Write your first function: «sayHello» takes a name and returns «Hello, » followed by it.',
    'اكتب أول دالة لك: «sayHello» تأخذ اسمًا وتُرجع «Hello, » وبعدها الاسم.',
    lines(write),
    [
      call('mona', 'sayHello', ['Mona'], 'Hello, Mona'),
      call('ali', 'sayHello', ['Ali'], 'Hello, Ali'),
    ],
  ),
  a(
    47,
    'Put a loop in a function: «sumRange» takes a start and an end and returns the sum of all the numbers from the first to the second, both included.',
    'ضع حلقة داخل دالة: «sumRange» تأخذ بداية ونهاية وتُرجع مجموع كل الأرقام من الأولى إلى الثانية، بما فيهما.',
    lines(write),
    [
      call('small', 'sumRange', [1, 4], 10),
      call('later', 'sumRange', [5, 7], 18),
      call('one', 'sumRange', [3, 3], 3),
    ],
  ),
  a(
    48,
    'Return early: «canVote» takes an age. If it is not a number, return «"Invalid age"» at once. Otherwise return «true» for 18 or more, and «false» for less.',
    'أرجِع مبكرًا: «canVote» تأخذ العمر. إذا لم يكن رقمًا فأرجِع «"Invalid age"» فورًا. وإلا فأرجِع «true» لـ 18 فأكثر، و«false» لما هو أقل.',
    lines(write),
    [
      call('text', 'canVote', ['twenty'], 'Invalid age'),
      call('adult', 'canVote', [18], true),
      call('child', 'canVote', [17], false),
    ],
  ),
  a(
    49,
    'Give your parameters default values: «orderText» takes an item and a count, and returns a text like «2 x Tea». With no count it is «1», and with no item it is «Coffee».',
    'أعطِ المعاملات قيمًا افتراضية: «orderText» تأخذ صنفًا وعددًا وتُرجع نصًا مثل «2 x Tea». بدون عدد يكون «1»، وبدون صنف يكون «Coffee».',
    lines(write),
    [
      call('both', 'orderText', ['Tea', 2], '2 x Tea'),
      call('one', 'orderText', ['Tea'], '1 x Tea'),
      call('none', 'orderText', [], '1 x Coffee'),
    ],
  ),
  a(
    50,
    'Accept any number of arguments: «sumAll» adds every number it gets, using a rest parameter («...»). With no numbers it returns «0».',
    'اقبل أي عدد من القيم: «sumAll» تجمع كل الأرقام التي تصلها باستخدام rest parameter («...»). بدون أرقام تُرجع «0».',
    lines(write),
    [
      call('three', 'sumAll', [10, 20, 30], 60),
      call('five', 'sumAll', [1, 2, 3, 4, 5], 15),
      call('none', 'sumAll', [], 0),
      uses('...'),
    ],
  ),
  a(
    51,
    'Function challenge: «countTypes» takes any values in any order and returns an object with how many «strings», «numbers» and «booleans» there are.',
    'تحدي الدوال: «countTypes» تأخذ أي قيم بأي ترتيب، وتُرجع كائنًا فيه عدد النصوص «strings» والأرقام «numbers» والقيم المنطقية «booleans».',
    lines(write),
    [
      call('mixed', 'countTypes', ['a', 1, true, 2], {
        strings: 1,
        numbers: 2,
        booleans: 1,
      }),
      call('none', 'countTypes', [], { strings: 0, numbers: 0, booleans: 0 }),
    ],
  ),
  // Group 13, lessons 64–70: Function And Scopes.
  a(
    52,
    'Keep a function in a variable: create «double» as an anonymous function that returns twice its number, then use it to create «result», the double of «21».',
    'احفظ دالة في متغير: أنشئ «double» كدالة بلا اسم (anonymous) تُرجع ضعف الرقم، ثم استخدمها لإنشاء «result» وهي ضعف «21».',
    lines(write),
    [call('double', 'double', [4], 8), value('result', 42)],
  ),
  a(
    53,
    'Use a function inside a function: «fullName» takes a first and a last name, and an inner function gives each one a capital first letter and small letters after it.',
    'استخدم دالة داخل دالة: «fullName» تأخذ الاسم الأول والأخير، ودالة داخلية تجعل أول حرف من كل منهما كبيرًا وباقي الحروف صغيرة.',
    lines(write),
    [
      call('small', 'fullName', ['mona', 'ali'], 'Mona Ali'),
      call('mixed', 'fullName', ['OMAR', 'hassan'], 'Omar Hassan'),
    ],
  ),
  a(
    54,
    'Write arrow functions: «square» returns a number times itself, and «longer» takes two words and returns the longer one (the first when they are equal).',
    'اكتب دوال سهمية (arrow functions): «square» تُرجع الرقم مضروبًا في نفسه، و«longer» تأخذ كلمتين وتُرجع الأطول (الأولى عند التساوي).',
    lines(write),
    [
      call('square', 'square', [9], 81),
      call('longer', 'longer', ['tea', 'coffee'], 'coffee'),
      call('equal', 'longer', ['cat', 'dog'], 'cat'),
      uses('=>'),
    ],
  ),
  a(
    55,
    'Keep a variable private with scope: «makeCounter» returns an arrow function, and every call of that arrow function gives the next number, starting from «1». Each counter counts on its own. The two functions at the end use yours; leave them as they are.',
    'احفظ متغيرًا داخل نطاق الدالة: «makeCounter» تُرجع دالة سهمية، وكل استدعاء لهذه الدالة يعطي الرقم التالي بدءًا من «1». كل عدّاد يعدّ وحده. الدالتان في الآخر تستخدمان دالتك، فاتركهما كما هما.',
    lines(
      write,
      '',
      'function countThree() {',
      '  const next = makeCounter();',
      '  return [next(), next(), next()];',
      '}',
      'function countTwoCounters() {',
      '  const one = makeCounter();',
      '  const two = makeCounter();',
      '  return [one(), one(), two()];',
      '}',
    ),
    [
      call('three', 'countThree', [], [1, 2, 3]),
      call('apart', 'countTwoCounters', [], [1, 2, 1]),
      uses('=>'),
    ],
  ),
  // Group 14, lessons 71–78: Higher Order Functions.
  a(
    56,
    'Change every item with «map()»: «withTax» takes an array of prices and returns a new array where each price is «10» higher.',
    'غيّر كل عنصر باستخدام «map()»: «withTax» تأخذ مصفوفة أسعار وتُرجع مصفوفة جديدة كل سعر فيها أعلى بمقدار «10».',
    lines(write),
    [
      call('three', 'withTax', [[5, 20, 100]], [15, 30, 110]),
      call('empty', 'withTax', [[]], []),
      uses('.map'),
    ],
  ),
  a(
    57,
    'Practise «map()» on words: «initials» takes an array of names and returns their first letters in capitals.',
    'تدرّب على «map()» مع الكلمات: «initials» تأخذ مصفوفة أسماء وتُرجع أول حرف من كل اسم بحرف كبير.',
    lines(write),
    [
      call('three', 'initials', [['mona', 'Ali', 'sara']], ['M', 'A', 'S']),
      uses('.map'),
    ],
  ),
  a(
    58,
    'Keep only what you need with «filter()»: «longWords» takes an array of words and a size, and returns the words that have more letters than the size.',
    'احتفظ بما تحتاجه فقط باستخدام «filter()»: «longWords» تأخذ مصفوفة كلمات وحجمًا، وتُرجع الكلمات التي عدد حروفها أكبر من هذا الحجم.',
    lines(write),
    [
      call(
        'some',
        'longWords',
        [['tea', 'coffee', 'milk', 'juice'], 4],
        ['coffee', 'juice'],
      ),
      call('none', 'longWords', [['tea'], 3], []),
      uses('.filter'),
    ],
  ),
  a(
    59,
    'Turn many into one with «reduce()»: «totalOf» returns the sum of an array of numbers («0» for an empty one), and «longestOf» returns the longest word of an array.',
    'حوّل الكثير إلى واحد باستخدام «reduce()»: «totalOf» تُرجع مجموع مصفوفة أرقام («0» للفارغة)، و«longestOf» تُرجع أطول كلمة في مصفوفة.',
    lines(write),
    [
      call('total', 'totalOf', [[10, 5, 25]], 40),
      call('empty', 'totalOf', [[]], 0),
      call(
        'longest',
        'longestOf',
        [['css', 'javascript', 'html']],
        'javascript',
      ),
      uses('.reduce'),
    ],
  ),
  a(
    60,
    'Higher order challenge: «sumOfEvenSquares» keeps the even numbers of an array, squares each one, and returns their sum. Use «filter()», «map()» and «reduce()».',
    'تحدي الدوال العليا: «sumOfEvenSquares» تحتفظ بالأرقام الزوجية من المصفوفة، وتربّع كل واحد، وتُرجع مجموعها. استخدم «filter()» و«map()» و«reduce()».',
    lines(write),
    [
      call('four', 'sumOfEvenSquares', [[1, 2, 3, 4]], 20),
      call('odd', 'sumOfEvenSquares', [[1, 3]], 0),
      uses('.filter'),
      uses('.map'),
      uses('.reduce'),
    ],
  ),
  // Group 15, lessons 79–85: Objects And Methods.
  a(
    61,
    'Describe a person with an object: create «user» with «name» («"Mona"»), «age» («25») and «skills» (an array with «"HTML"» and «"CSS"»). Then print the second skill.',
    'صِف شخصًا بكائن: أنشئ «user» وفيه «name» («"Mona"») و«age» («25») و«skills» (مصفوفة فيها «"HTML"» و«"CSS"»). ثم اطبع المهارة الثانية.',
    lines(write),
    [
      value('user', { name: 'Mona', age: 25, skills: ['HTML', 'CSS'] }),
      logs('CSS'),
    ],
  ),
  a(
    62,
    'Read a property whose name you only know later: «read» takes an object and a property name, and returns its value, or «"Not found"» when the object has no such property.',
    'اقرأ خاصية لا تعرف اسمها إلا لاحقًا: «read» تأخذ كائنًا واسم خاصية، وتُرجع قيمتها، أو «"Not found"» إذا لم تكن في الكائن.',
    lines(write),
    [
      call('name', 'read', [{ name: 'Tea', price: 10 }, 'price'], 10),
      call(
        'dash',
        'read',
        [{ 'full name': 'Mona Ali' }, 'full name'],
        'Mona Ali',
      ),
      call('missing', 'read', [{ name: 'Tea' }, 'size'], 'Not found'),
    ],
  ),
  a(
    63,
    'Give an object a method: add «total()» to «cart», which returns the price times the count using «this». The function at the end changes the count and uses your method; leave it as it is.',
    'أعطِ الكائن دالة: أضف «total()» إلى «cart» تُرجع السعر مضروبًا في العدد باستخدام «this». الدالة في الآخر تغيّر العدد وتستخدم دالتك، فاتركها كما هي.',
    lines(
      'const cart = {',
      '  price: 50,',
      '  count: 2,',
      `  ${write}`,
      '};',
      '',
      'function totalFor(count) {',
      '  cart.count = count;',
      '  return cart.total();',
      '}',
    ),
    [
      call('three', 'totalFor', [3], 150),
      call('ten', 'totalFor', [10], 500),
      uses('this'),
    ],
  ),
  a(
    64,
    'Build a new object from others: «settingsFor» returns the «defaults» with the options of the visitor on top of them. The «defaults» object itself must not change.',
    'ابنِ كائنًا جديدًا من كائنات أخرى: «settingsFor» تُرجع «defaults» وفوقها اختيارات الزائر. يجب ألا يتغير الكائن «defaults» نفسه.',
    lines(
      'const defaults = { theme: "light", size: 16 };',
      '',
      'function settingsFor(options) {',
      `  ${write}`,
      '}',
    ),
    [
      call('theme', 'settingsFor', [{ theme: 'dark' }], {
        theme: 'dark',
        size: 16,
      }),
      call('empty', 'settingsFor', [{}], { theme: 'light', size: 16 }),
      value('defaults', { theme: 'light', size: 16 }),
    ],
  ),
  // Group 16, lessons 86–101: Document Object Model.
  a(
    65,
    'Select elements: change the text of the element with the id «title» to «My tasks», and the text of the first «.item» to «Wake up».',
    'حدّد العناصر: غيّر نص العنصر الذي له «id» قيمته «title» إلى «My tasks»، ونص أول عنصر «.item» إلى «Wake up».',
    lines(write),
    [
      page(
        'title',
        '#title',
        { text: 'My tasks' },
        'The title says «My tasks»',
        'العنوان نصه «My tasks»',
      ),
      page(
        'first',
        '.item@1',
        { text: 'Wake up' },
        'The first item says «Wake up»',
        'العنصر الأول نصه «Wake up»',
      ),
      page(
        'second',
        '.item@2',
        { text: 'Two' },
        'The second item did not change',
        'العنصر الثاني لم يتغير',
      ),
    ],
    lines(
      '<h1 id="title">Title</h1>',
      '<ul>',
      '  <li class="item">One</li>',
      '  <li class="item">Two</li>',
      '</ul>',
    ),
  ),
  a(
    66,
    'Set content and attributes: put the word «Bold» inside a «b» element in «.box» with «innerHTML», and make the link go to «https://example.com».',
    'غيّر المحتوى والخصائص: ضع كلمة «Bold» داخل عنصر «b» في «.box» باستخدام «innerHTML»، واجعل الرابط يذهب إلى «https://example.com».',
    lines(write),
    [
      page(
        'bold',
        'b',
        { text: 'Bold' },
        'There is a «b» element that says «Bold»',
        'يوجد عنصر «b» نصه «Bold»',
      ),
      page(
        'link',
        'a',
        { attribute: 'href', value: 'https://example.com' },
        'The link goes to «https://example.com»',
        'الرابط يذهب إلى «https://example.com»',
      ),
    ],
    lines('<div class="box"></div>', '<a href="#">Visit</a>'),
  ),
  a(
    67,
    'Check attributes before you change them: loop on the images, and give «alt="No description"» only to those that have no «alt» at all.',
    'افحص الخصائص قبل تغييرها: مرّ على الصور، وأعطِ «alt="No description"» فقط للصور التي ليس لها «alt».',
    lines(write),
    [
      page(
        'first',
        'img@1',
        { attribute: 'alt', value: 'A cat' },
        'The first image keeps its «alt»',
        'الصورة الأولى تحتفظ بـ «alt» الخاص بها',
      ),
      page(
        'second',
        'img@2',
        { attribute: 'alt', value: 'No description' },
        'The second image has «alt="No description"»',
        'الصورة الثانية لها «alt="No description"»',
      ),
      page(
        'third',
        'img@3',
        { attribute: 'alt', value: 'No description' },
        'The third image has «alt="No description"»',
        'الصورة الثالثة لها «alt="No description"»',
      ),
    ],
    lines(
      '<img src="cat.png" alt="A cat">',
      '<img src="dog.png">',
      '<img src="bird.png">',
    ),
  ),
  a(
    68,
    'Create an element: make a «button» with the class «save» and the text «Save», and append it to «.box».',
    'أنشئ عنصرًا: اصنع «button» له الصنف «save» ونصه «Save»، وأضفه إلى «.box».',
    lines(write),
    [
      page(
        'button',
        'button.save',
        { text: 'Save' },
        'There is a «button.save» that says «Save»',
        'يوجد «button.save» نصه «Save»',
      ),
      page(
        'inside',
        '.box',
        { text: 'Save' },
        'The button is inside «.box»',
        'الزر موجود داخل «.box»',
      ),
    ],
    lines('<div class="box"></div>'),
  ),
  a(
    69,
    'Build a product card from data: for «product», add a «div» with the class «card» to the body, holding an «h3» with the title and a «p» with the text.',
    'ابنِ بطاقة منتج من البيانات: من «product» أضف إلى الـ body عنصر «div» له الصنف «card»، وبداخله «h3» فيه العنوان و«p» فيها النص.',
    lines(
      'const product = { title: "Headphones", text: "Clear sound all day" };',
      write,
    ),
    [
      page(
        'card',
        'div.card',
        { count: 1 },
        'The page has one «div.card»',
        'في الصفحة «div.card» واحد',
      ),
      page(
        'title',
        'h3',
        { text: 'Headphones' },
        'Its «h3» says «Headphones»',
        'الـ «h3» نصه «Headphones»',
      ),
      page(
        'text',
        'p',
        { text: 'Clear sound all day' },
        'Its paragraph says «Clear sound all day»',
        'الفقرة نصها «Clear sound all day»',
      ),
    ],
    '',
  ),
  a(
    70,
    'Work with the children of an element: remove the last item of the list, then make the first item say «First».',
    'تعامل مع أبناء العنصر: احذف آخر عنصر في القائمة، ثم اجعل نص أول عنصر هو «First».',
    lines(write),
    [
      page(
        'count',
        'li',
        { count: 2 },
        'The list has two items',
        'في القائمة عنصران',
      ),
      page(
        'first',
        'li@1',
        { text: 'First' },
        'The first item says «First»',
        'العنصر الأول نصه «First»',
      ),
      page(
        'second',
        'li@2',
        { text: 'B' },
        'The second item is still «B»',
        'العنصر الثاني ما زال «B»',
      ),
    ],
    lines(
      '<ul class="list">',
      '  <li>A</li>',
      '  <li>B</li>',
      '  <li>C</li>',
      '</ul>',
    ),
  ),
  a(
    71,
    'React to a click: when the button is clicked, add one to the number in «.count».',
    'تفاعل مع النقر: عند النقر على الزر أضف واحدًا إلى الرقم الموجود في «.count».',
    lines(write),
    [
      page(
        'start',
        '.count',
        { text: '0' },
        'The number starts at «0»',
        'الرقم يبدأ من «0»',
      ),
      page(
        'once',
        '.count',
        { text: '1' },
        'After a click it is «1»',
        'بعد نقرة يصبح «1»',
        ['click', 'button'],
      ),
      page(
        'twice',
        '.count',
        { text: '3' },
        'After two more clicks it is «3»',
        'بعد نقرتين أخريين يصبح «3»',
        ['click', 'button'],
        ['click', 'button'],
      ),
    ],
    lines('<button>Like</button>', '<span class="count">0</span>'),
  ),
  a(
    72,
    'Validate a form: when it is submitted, stop it with «preventDefault()». If the name is empty, write «Name is required» in «.message»; otherwise write «Sent».',
    'تحقّق من النموذج: عند إرساله أوقفه باستخدام «preventDefault()». إذا كان الاسم فارغًا فاكتب «Name is required» في «.message»، وإلا فاكتب «Sent».',
    lines(write),
    [
      page(
        'empty',
        '.message',
        { text: 'Name is required' },
        'Sending an empty name shows «Name is required»',
        'إرسال اسم فارغ يعرض «Name is required»',
        ['submit', 'form'],
      ),
      page(
        'sent',
        '.message',
        { text: 'Sent' },
        'Sending the name «Omar» shows «Sent»',
        'إرسال الاسم «Omar» يعرض «Sent»',
        ['input', 'input', 'Omar'],
        ['submit', 'form'],
      ),
    ],
    lines(
      '<form action="#">',
      '  <input type="text" name="username">',
      '  <button type="submit">Send</button>',
      '</form>',
      '<p class="message"></p>',
    ),
  ),
  a(
    73,
    'Follow the focus: when the visitor enters the input, write «Typing…» in «.status». When they leave it, write «Saved».',
    'تابع التركيز: عندما يدخل الزائر إلى الحقل اكتب «Typing…» في «.status»، وعندما يخرج منه اكتب «Saved».',
    lines(write),
    [
      page(
        'focus',
        '.status',
        { text: 'Typing…' },
        'On focus the status is «Typing…»',
        'عند الدخول تصبح الحالة «Typing…»',
        ['focus', 'input'],
      ),
      page(
        'blur',
        '.status',
        { text: 'Saved' },
        'On blur the status is «Saved»',
        'عند الخروج تصبح الحالة «Saved»',
        ['blur', 'input'],
      ),
    ],
    lines('<input type="text">', '<p class="status">Waiting</p>'),
  ),
  a(
    74,
    'Change classes and styles: when «.card» is clicked, turn its class «active» on, and off again on the next click. As soon as the page opens, set the «color» of «.note» to «red» with «style».',
    'غيّر الأصناف والتنسيق: عند النقر على «.card» شغّل الصنف «active»، وأوقفه في النقرة التالية. وبمجرد فتح الصفحة اجعل «color» لـ «.note» هو «red» باستخدام «style».',
    lines(write),
    [
      page(
        'note',
        '.note',
        { style: 'color', value: 'red' },
        '«.note» has the style «color: red»',
        '«.note» له التنسيق «color: red»',
      ),
      page(
        'on',
        '.active',
        { count: 1 },
        'After a click the card is «active»',
        'بعد نقرة تصبح البطاقة «active»',
        ['click', '.card'],
      ),
      page(
        'off',
        '.active',
        { count: 0 },
        'After another click it is not',
        'بعد نقرة أخرى لا تعود كذلك',
        ['click', '.card'],
      ),
    ],
    lines('<div class="card">Click me</div>', '<p class="note">Important</p>'),
  ),
  a(
    75,
    'DOM challenge: each item has a remove button. When a button is clicked, remove its own item, and only that one.',
    'تحدي الـ DOM: لكل عنصر زر حذف. عند النقر على الزر احذف العنصر الذي يخصه فقط.',
    lines(write),
    [
      page(
        'count',
        'li',
        { count: 2 },
        'Clicking the second button leaves two items',
        'النقر على الزر الثاني يترك عنصرين',
        ['click', 'button@2'],
      ),
      page(
        'first',
        'span@1',
        { text: 'HTML' },
        'The first item is still there',
        'العنصر الأول ما زال موجودًا',
      ),
      page(
        'last',
        'span@2',
        { text: 'JS' },
        'The last item is still there',
        'العنصر الأخير ما زال موجودًا',
      ),
    ],
    lines(
      '<ul>',
      '  <li><span>HTML</span> <button>Remove</button></li>',
      '  <li><span>CSS</span> <button>Remove</button></li>',
      '  <li><span>JS</span> <button>Remove</button></li>',
      '</ul>',
    ),
  ),
  // Group 17, lessons 102–110: Browser Object Model.
  a(
    76,
    'Ask the visitor: get a name with «prompt()», then write «Hello, » and the name in «.hello». In this check «prompt()» always answers «Sara».',
    'اسأل الزائر: احصل على الاسم باستخدام «prompt()»، ثم اكتب «Hello, » والاسم في «.hello». في هذا الفحص يرد «prompt()» دائمًا بـ «Sara».',
    lines(write),
    [
      page(
        'hello',
        '.hello',
        { text: 'Hello, Sara' },
        'The page says «Hello, Sara»',
        'الصفحة تقول «Hello, Sara»',
      ),
    ],
    lines('<p class="hello"></p>'),
  ),
  a(
    77,
    'Do something later: print «Start», ask for «Two seconds later» to be printed after two seconds with «setTimeout()», then print «End». Notice the order.',
    'نفّذ شيئًا لاحقًا: اطبع «Start»، واطلب طباعة «Two seconds later» بعد ثانيتين باستخدام «setTimeout()»، ثم اطبع «End». لاحظ الترتيب.',
    lines(write),
    [logs('Start', 'End', 'Two seconds later')],
    '',
  ),
  a(
    78,
    'Repeat every second: lower the number in «.counter» by one each second with «setInterval()», and stop with «clearInterval()» when it reaches «0». Then write «Done» in «.message».',
    'كرّر كل ثانية: انقص الرقم في «.counter» بمقدار واحد كل ثانية باستخدام «setInterval()»، وتوقف باستخدام «clearInterval()» عندما يصل إلى «0». ثم اكتب «Done» في «.message».',
    lines(write),
    [
      page(
        'counter',
        '.counter',
        { text: '0' },
        'The counter stops at «0»',
        'العدّاد يتوقف عند «0»',
      ),
      page(
        'message',
        '.message',
        { text: 'Done' },
        'The message says «Done»',
        'الرسالة تقول «Done»',
      ),
    ],
    lines('<p class="counter">5</p>', '<p class="message"></p>'),
  ),
  a(
    79,
    'Read the address: print the host name, the path and the hash of the page from «location». In this check the address is «https://example.com/courses/js?lesson=5#top».',
    'اقرأ العنوان: اطبع اسم المضيف ثم المسار ثم الـ hash من «location». في هذا الفحص عنوان الصفحة هو «https://example.com/courses/js?lesson=5#top».',
    lines(write),
    [logs('example.com', '/courses/js', '#top')],
    '',
  ),
  a(
    80,
    'Build a back-to-top button: when the page is scrolled to «600» or more («window.scrollY»), show «.up» with «display: block», and hide it with «display: none» otherwise. Clicking it goes back to the top. The «Down» button already scrolls for you.',
    'ابنِ زر العودة إلى الأعلى: عندما يصل تمرير الصفحة إلى «600» أو أكثر («window.scrollY») أظهر «.up» باستخدام «display: block»، وإلا فأخفِه باستخدام «display: none». النقر عليه يعود إلى الأعلى. زر «Down» يمرّر الصفحة لك.',
    lines(
      'document.querySelector(".down").onclick = () => window.scrollBy(0, 700);',
      write,
    ),
    [
      page(
        'shown',
        '.up',
        { style: 'display', value: 'block' },
        'After scrolling down, the button shows',
        'بعد التمرير لأسفل يظهر الزر',
        ['click', '.down'],
      ),
      page(
        'hidden',
        '.up',
        { style: 'display', value: 'none' },
        'Clicking it goes to the top and hides it',
        'النقر عليه يعود إلى الأعلى ويخفيه',
        ['click', '.up'],
      ),
    ],
    lines(
      '<button class="down">Down</button>',
      '<button class="up" style="display: none">Up</button>',
    ),
  ),
  // Group 18, lessons 111–114: Local Storage.
  a(
    81,
    'Remember the visitor: when «.save» is clicked, keep the text of the input in «localStorage» under the key «name», then read it from there and show it in «.saved».',
    'تذكّر الزائر: عند النقر على «.save» احفظ نص الحقل في «localStorage» بالمفتاح «name»، ثم اقرأه منه واعرضه في «.saved».',
    lines(
      write,
      '',
      '// The check reads your key with this function; leave it as it is.',
      'function savedName() {',
      '  return localStorage.getItem("name");',
      '}',
    ),
    [
      page(
        'shown',
        '.saved',
        { text: 'Hana' },
        'After saving «Hana», the page shows it',
        'بعد حفظ «Hana» تعرضه الصفحة',
        ['input', 'input', 'Hana'],
        ['click', '.save'],
      ),
      c(
        'stored',
        '«localStorage» holds «Hana» under «name»',
        '«localStorage» يحتوي على «Hana» بالمفتاح «name»',
        { kind: 'js-call', name: 'savedName', args: [], expect: 'Hana' },
      ),
    ],
    lines(
      '<input type="text">',
      '<button class="save">Save</button>',
      '<p class="saved"></p>',
    ),
  ),
  a(
    82,
    'Count the visits: «visit()» adds one to the number kept in «localStorage» under «visits» and returns it as a number, starting from «1». «forget()» removes that key.',
    'عُدّ الزيارات: «visit()» تضيف واحدًا إلى الرقم المحفوظ في «localStorage» بالمفتاح «visits» وتُرجعه كرقم بدءًا من «1». و«forget()» تحذف هذا المفتاح.',
    lines(
      write,
      '',
      '// The check uses this function; leave it as it is.',
      'function forgetThenVisit() {',
      '  forget();',
      '  return visit();',
      '}',
    ),
    [
      c('first', 'The first «visit()» returns «1»', 'أول «visit()» تُرجع «1»', {
        kind: 'js-call',
        name: 'visit',
        args: [],
        expect: 1,
      }),
      c(
        'second',
        'The next «visit()» returns «2»',
        '«visit()» التالية تُرجع «2»',
        { kind: 'js-call', name: 'visit', args: [], expect: 2 },
      ),
      c(
        'forget',
        'After «forget()» it starts from «1» again',
        'بعد «forget()» تبدأ من «1» مرة أخرى',
        { kind: 'js-call', name: 'forgetThenVisit', args: [], expect: 1 },
      ),
    ],
    '',
  ),
  // Group 19, lessons 115–122: Destructuring.
  a(
    83,
    'Take items out of an array: with one destructuring line, create «gold» from the first place, «bronze» from the third, and skip the second.',
    'أخرج العناصر من مصفوفة: بسطر destructuring واحد أنشئ «gold» من المركز الأول، و«bronze» من الثالث، وتخطَّ الثاني.',
    lines('const places = ["Mona", "Ali", "Omar"];', write),
    [value('gold', 'Mona'), value('bronze', 'Omar')],
  ),
  a(
    84,
    'Go deeper and be ready for missing items: from «data», create «first», «second» (inside the inner array) and «third», which has the default value «"None"».',
    'ادخل أعمق واستعد للعناصر الناقصة: من «data» أنشئ «first» و«second» (داخل المصفوفة الداخلية) و«third» وقيمتها الافتراضية «"None"».',
    lines('const data = ["A", ["B"]];', write),
    [value('first', 'A'), value('second', 'B'), value('third', 'None')],
  ),
  a(
    85,
    'Swap two variables with destructuring, without a third variable.',
    'بدّل قيمتي متغيرين باستخدام destructuring دون متغير ثالث.',
    lines('let left = "tea";', 'let right = "coffee";', write),
    [value('left', 'coffee'), value('right', 'tea')],
  ),
  a(
    86,
    'Take properties out of an object: create «title» from «title», «cost» from «price» (a new name), and «stock» with the default value «0».',
    'أخرج الخصائص من كائن: أنشئ «title» من «title»، و«cost» من «price» (باسم جديد)، و«stock» وقيمتها الافتراضية «0».',
    lines('const book = { title: "Clean Code", price: 300 };', write),
    [value('title', 'Clean Code'), value('cost', 300), value('stock', 0)],
  ),
  a(
    87,
    'Destructure in the parameters: «describe» takes a user object and returns a text like «Mona lives in Cairo». The city is inside «address».',
    'استخدم destructuring في معاملات الدالة: «describe» تأخذ كائن مستخدم وتُرجع نصًا مثل «Mona lives in Cairo». المدينة موجودة داخل «address».',
    lines(write),
    [
      call(
        'mona',
        'describe',
        [{ name: 'Mona', address: { city: 'Cairo' } }],
        'Mona lives in Cairo',
      ),
      call(
        'ali',
        'describe',
        [{ name: 'Ali', address: { city: 'Giza' } }],
        'Ali lives in Giza',
      ),
    ],
  ),
  a(
    88,
    'Destructuring challenge: from «order», create «customer», «firstItem» (the first of the items) and «others» (an array with the rest of them).',
    'تحدي الـ destructuring: من «order» أنشئ «customer»، و«firstItem» (أول الأصناف)، و«others» (مصفوفة فيها باقي الأصناف).',
    lines(
      'const order = {',
      '  customer: "Hana",',
      '  items: ["Tea", "Milk", "Bread"],',
      '};',
      write,
    ),
    [
      value('customer', 'Hana'),
      value('firstItem', 'Tea'),
      value('others', ['Milk', 'Bread']),
      uses('...'),
    ],
  ),
  // Group 20, lessons 123–133: Map And Set.
  a(
    89,
    'Remove repeated items with a «Set»: «unique» takes an array and returns an array with each item once, in the same order.',
    'احذف العناصر المكررة باستخدام «Set»: «unique» تأخذ مصفوفة وتُرجع مصفوفة فيها كل عنصر مرة واحدة بنفس الترتيب.',
    lines(write),
    [
      call('numbers', 'unique', [[1, 2, 2, 3, 1]], [1, 2, 3]),
      call('words', 'unique', [['a', 'a']], ['a']),
      uses('Set'),
    ],
  ),
  a(
    90,
    'Ask a «Set»: «shared» takes two arrays and returns the items of the first one that are also in the second, using «has()».',
    'اسأل «Set»: «shared» تأخذ مصفوفتين وتُرجع عناصر الأولى الموجودة أيضًا في الثانية، باستخدام «has()».',
    lines(write),
    [
      call(
        'some',
        'shared',
        [
          [1, 2, 3],
          [2, 3, 4],
        ],
        [2, 3],
      ),
      call('none', 'shared', [['a'], ['b']], []),
      uses('Set'),
    ],
  ),
  a(
    91,
    'Count with a «Map»: «countLetters» takes a word and returns an array of pairs, each letter with how many times it appears, in the order of the word.',
    'عُدّ باستخدام «Map»: «countLetters» تأخذ كلمة وتُرجع مصفوفة أزواج، كل حرف وعدد مرات ظهوره، بترتيب الكلمة.',
    lines(write),
    [
      call(
        'hello',
        'countLetters',
        ['hello'],
        [
          ['h', 1],
          ['e', 1],
          ['l', 2],
          ['o', 1],
        ],
      ),
      call('empty', 'countLetters', [''], []),
      uses('Map'),
    ],
  ),
  a(
    92,
    'Keep keys of any type: put these three pairs in a «Map» called «codes»: the number «1» with «"number"», the text «"1"» with «"text"», and «true» with «"boolean"». Then «lookUp» returns the value of a key, or «"No key"».',
    'استخدم مفاتيح من أي نوع: ضع هذه الأزواج الثلاثة في «Map» اسمها «codes»: الرقم «1» مع «"number"»، والنص «"1"» مع «"text"»، و«true» مع «"boolean"». ثم «lookUp» تُرجع قيمة المفتاح أو «"No key"».',
    lines(write),
    [
      call('number', 'lookUp', [1], 'number'),
      call('text', 'lookUp', ['1'], 'text'),
      call('boolean', 'lookUp', [true], 'boolean'),
      call('missing', 'lookUp', [2], 'No key'),
      uses('Map'),
    ],
  ),
  a(
    93,
    'Question a whole array: «allPassed» says whether every score is «50» or more, and «anyPerfect» says whether at least one score is «100». Use «every()» and «some()».',
    'اسأل المصفوفة كلها: «allPassed» توضح هل كل الدرجات «50» أو أكثر، و«anyPerfect» توضح هل توجد درجة واحدة على الأقل «100». استخدم «every()» و«some()».',
    lines(write),
    [
      call('all', 'allPassed', [[50, 80]], true),
      call('not-all', 'allPassed', [[49, 80]], false),
      call('perfect', 'anyPerfect', [[70, 100]], true),
      call('no-perfect', 'anyPerfect', [[70, 99]], false),
      uses('.every'),
      uses('.some'),
    ],
  ),
  a(
    94,
    'Map and Set challenge with spread: «topScore» takes two arrays of scores and returns the highest one in both, and «lettersOf» returns the letters of a word with no repeats, sorted. Use «...».',
    'تحدي Map وSet مع الـ spread: «topScore» تأخذ مصفوفتي درجات وتُرجع أعلى درجة فيهما، و«lettersOf» تُرجع حروف الكلمة دون تكرار ومرتبة. استخدم «...».',
    lines(write),
    [
      call(
        'top',
        'topScore',
        [
          [10, 40],
          [35, 60],
        ],
        60,
      ),
      call('letters', 'lettersOf', ['banana'], ['a', 'b', 'n']),
      uses('...'),
    ],
  ),
  // Group 21, lessons 134–146: Regular Expression.
  a(
    95,
    'Find with a regular expression: «numbersIn» takes a text and returns an array of all the numbers written in it, as text. With no numbers it returns an empty array.',
    'ابحث باستخدام regular expression: «numbersIn» تأخذ نصًا وتُرجع مصفوفة بكل الأرقام المكتوبة فيه كنصوص. بدون أرقام تُرجع مصفوفة فارغة.',
    lines(write),
    [
      call('two', 'numbersIn', ['12 eggs and 5 apples'], ['12', '5']),
      call('none', 'numbersIn', ['no numbers'], []),
    ],
  ),
  a(
    96,
    'Use modifiers: «countWord» takes a text and returns how many times the word «js» is in it, with small or capital letters.',
    'استخدم الـ modifiers: «countWord» تأخذ نصًا وتُرجع عدد مرات ظهور الكلمة «js» فيه، بحروف صغيرة أو كبيرة.',
    lines(write),
    [
      call('three', 'countWord', ['JS is fun. js and Js.'], 3),
      call('none', 'countWord', ['Only CSS here'], 0),
    ],
  ),
  a(
    97,
    'Use ranges: «isName» returns «true» only when the whole text is English letters, small or capital, and at least two of them.',
    'استخدم الـ ranges: «isName» تُرجع «true» فقط عندما يكون النص كله حروفًا إنجليزية صغيرة أو كبيرة، وعددها اثنان على الأقل.',
    lines(write),
    [
      call('good', 'isName', ['Mona'], true),
      call('digit', 'isName', ['Mona1'], false),
      call('short', 'isName', ['M'], false),
    ],
  ),
  a(
    98,
    'Use quantifiers: «isMobile» returns «true» only for a text of exactly 11 digits that starts with «01».',
    'استخدم الـ quantifiers: «isMobile» تُرجع «true» فقط لنص من 11 رقمًا بالضبط يبدأ بـ «01».',
    lines(write),
    [
      call('good', 'isMobile', ['01000000000'], true),
      call('short', 'isMobile', ['0100'], false),
      call('start', 'isMobile', ['02000000000'], false),
      call('letters', 'isMobile', ['0100000000a'], false),
    ],
  ),
  a(
    99,
    'Replace with a pattern: «hideDigits» puts «#» in the place of every digit, and «tidy» turns any number of spaces in a row into one space.',
    'استبدل باستخدام نمط: «hideDigits» تضع «#» مكان كل رقم، و«tidy» تحوّل أي عدد من المسافات المتتالية إلى مسافة واحدة.',
    lines(write),
    [
      call('digits', 'hideDigits', ['room 42'], 'room ##'),
      call('tidy', 'tidy', ['too   many    spaces'], 'too many spaces'),
    ],
  ),
  a(
    100,
    'Regular expression challenge: «isEmail» accepts letters, digits, dots, dashes and underscores, then «@», then a domain like «mail.com» or «mail.co.uk».',
    'تحدي الـ regular expression: «isEmail» تقبل الحروف والأرقام والنقاط والشرطات والشرطة السفلية، ثم «@»، ثم نطاقًا مثل «mail.com» أو «mail.co.uk».',
    lines(write),
    [
      call('good', 'isEmail', ['mona.ali_1@mail.com'], true),
      call('two-parts', 'isEmail', ['ali@mail.co.uk'], true),
      call('no-at', 'isEmail', ['mail.com'], false),
      call('no-dot', 'isEmail', ['ali@mail'], false),
      call('space', 'isEmail', ['a li@mail.com'], false),
    ],
  ),
  // Group 22, lessons 147–158: Object Oriented Programming.
  a(
    101,
    'Write your first class: «Student» takes a «name» and an «age» in its constructor and keeps both on the object.',
    'اكتب أول class لك: «Student» يأخذ «name» و«age» في الـ constructor ويحفظهما على الكائن.',
    lines(write),
    [
      made('name', 'Student', ['Mona', 20], [], 'Mona', 'name'),
      made('age', 'Student', ['Ali', 22], [], 22, 'age'),
      uses('class', 'function'),
      uses('this'),
    ],
  ),
  a(
    102,
    'Add methods: «Account» starts with an «owner» and a «balance». «deposit(amount)» adds to the balance, and «summary()» returns a text like «Mona has 150».',
    'أضف دوالًا: «Account» يبدأ بـ «owner» و«balance». الدالة «deposit(amount)» تضيف إلى الرصيد، و«summary()» تُرجع نصًا مثل «Mona has 150».',
    lines(write),
    [
      made('summary', 'Account', ['Mona', 100], [['summary']], 'Mona has 100'),
      made(
        'deposit',
        'Account',
        ['Mona', 100],
        [['deposit', 50], ['summary']],
        'Mona has 150',
      ),
    ],
  ),
  a(
    103,
    'Keep something on the class itself: «Ticket» counts its tickets in a static property «sold», which goes up by one for every new ticket. «Ticket.report()», a static method, returns a text like «2 sold».',
    'احفظ شيئًا على الـ class نفسه: «Ticket» يعدّ التذاكر في خاصية ثابتة (static) اسمها «sold» تزيد بمقدار واحد مع كل تذكرة جديدة. و«Ticket.report()» دالة static تُرجع نصًا مثل «2 sold».',
    lines(
      write,
      '',
      '// The check uses this function; leave it as it is.',
      'function sell(count) {',
      '  Ticket.sold = 0;',
      '  for (let i = 0; i < count; i++) new Ticket();',
      '  return Ticket.report();',
      '}',
    ),
    [
      call('two', 'sell', [2], '2 sold'),
      call('five', 'sell', [5], '5 sold'),
      uses('static'),
    ],
  ),
  a(
    104,
    'Inherit: «Animal» has a «name» and «speak()», which returns «<name> makes a sound». «Dog» extends it and answers «<name> barks» instead.',
    'استخدم الوراثة: «Animal» له «name» و«speak()» التي تُرجع «<name> makes a sound». و«Dog» يرث منه ويُرجع «<name> barks» بدلًا منها.',
    lines(write),
    [
      made('animal', 'Animal', ['Cat'], [['speak']], 'Cat makes a sound'),
      made('dog', 'Dog', ['Rex'], [['speak']], 'Rex barks'),
      made('name', 'Dog', ['Rex'], [], 'Rex', 'name'),
      uses('extends'),
    ],
  ),
  a(
    105,
    'Hide a value: «Safe» keeps its code in a private field («#»). «open(code)» returns «"Opened"» for the right code and «"Wrong code"» for any other, and nobody can read the code from outside.',
    'أخفِ قيمة: «Safe» يحفظ الرمز في حقل خاص («#»). الدالة «open(code)» تُرجع «"Opened"» للرمز الصحيح و«"Wrong code"» لأي رمز آخر، ولا يمكن قراءة الرمز من الخارج.',
    lines(
      write,
      '',
      '// The check uses this function; leave it as it is.',
      'function visibleParts() {',
      '  return Object.keys(new Safe(1234));',
      '}',
    ),
    [
      made('right', 'Safe', [1234], [['open', 1234]], 'Opened'),
      made('wrong', 'Safe', [1234], [['open', 1111]], 'Wrong code'),
      call('hidden', 'visibleParts', [], []),
      uses('#'),
    ],
  ),
  // Group 23, lessons 159–168: Date, Generators, Modules.
  a(
    106,
    'Read a date: «partsOf» takes a date text and returns an array with its year, its month (January is «1») and its day of the month.',
    'اقرأ تاريخًا: «partsOf» تأخذ نص تاريخ وتُرجع مصفوفة فيها السنة ثم الشهر (يناير هو «1») ثم اليوم.',
    lines(write),
    [
      call('march', 'partsOf', ['2027-03-05T12:00:00'], [2027, 3, 5]),
      call('december', 'partsOf', ['2026-12-31T12:00:00'], [2026, 12, 31]),
    ],
  ),
  a(
    107,
    'Change a date: «addDays» takes a date text and a number of days, and returns the new day of the month. The date object moves to the next month by itself.',
    'غيّر تاريخًا: «addDays» تأخذ نص تاريخ وعدد أيام، وتُرجع رقم اليوم الجديد في الشهر. كائن التاريخ ينتقل إلى الشهر التالي وحده.',
    lines(write),
    [
      call('same-month', 'addDays', ['2027-01-10T12:00:00', 5], 15),
      call('next-month', 'addDays', ['2027-01-30T12:00:00', 3], 2),
    ],
  ),
  a(
    108,
    'Format a date: «formatDate» takes a date text and returns it as day, month and year, like «05/03/2027», with two digits for the day and the month.',
    'نسّق التاريخ: «formatDate» تأخذ نص تاريخ وتُرجعه يومًا ثم شهرًا ثم سنة، مثل «05/03/2027»، برقمين لليوم وللشهر.',
    lines(write),
    [
      call('zeros', 'formatDate', ['2027-03-05T12:00:00'], '05/03/2027'),
      call('no-zeros', 'formatDate', ['2027-11-25T12:00:00'], '25/11/2027'),
    ],
  ),
  a(
    109,
    'Measure time: «daysBetween» takes two date texts and returns the number of days from the first to the second. A date minus a date gives milliseconds.',
    'قِس الوقت: «daysBetween» تأخذ نصّي تاريخين وتُرجع عدد الأيام من الأول إلى الثاني. طرح تاريخ من تاريخ يعطي ميلي ثانية.',
    lines(write),
    [
      call('week', 'daysBetween', ['2027-01-01', '2027-01-08'], 7),
      call('year', 'daysBetween', ['2027-01-01', '2028-01-01'], 365),
      call('same', 'daysBetween', ['2027-01-01', '2027-01-01'], 0),
    ],
  ),
  a(
    110,
    'Write a generator: «countTo» is a generator function that gives the numbers from «1» to «max», one at a time, with «yield».',
    'اكتب generator: «countTo» دالة generator تعطي الأرقام من «1» إلى «max» واحدًا بعد الآخر باستخدام «yield».',
    lines(
      write,
      '',
      '// The check uses this function; leave it as it is.',
      'function listOf(max) {',
      '  return Array.from(countTo(max));',
      '}',
    ),
    [
      call('four', 'listOf', [4], [1, 2, 3, 4]),
      call('zero', 'listOf', [0], []),
      uses('yield'),
    ],
  ),
  a(
    111,
    'Delegate to another generator: «letters» gives «"a"» and «"b"», «digits» gives «1» and «2», and «everything» gives all of «letters», then all of «digits», then «"end"», using «yield*».',
    'فوّض generator آخر: «letters» يعطي «"a"» و«"b"»، و«digits» يعطي «1» و«2»، و«everything» يعطي كل «letters» ثم كل «digits» ثم «"end"» باستخدام «yield*».',
    lines(
      write,
      '',
      '// The check uses this function; leave it as it is.',
      'function collect() {',
      '  return Array.from(everything());',
      '}',
    ),
    [call('all', 'collect', [], ['a', 'b', 1, 2, 'end']), uses('yield')],
  ),
  a(
    112,
    'Never run out: «evens» is a generator that gives the even numbers from «2» upwards without an end. «firstEvens» takes a count and returns that many of them in an array.',
    'لا تتوقف أبدًا: «evens» generator يعطي الأرقام الزوجية بدءًا من «2» بلا نهاية. و«firstEvens» تأخذ عددًا وتُرجع هذا العدد منها في مصفوفة.',
    lines(write),
    [
      call('three', 'firstEvens', [3], [2, 4, 6]),
      call('one', 'firstEvens', [1], [2]),
      uses('yield'),
    ],
  ),
  a(
    113,
    'Share only what is needed, the idea behind modules: «createCart» returns an object with «add(price)» and «total()». The array of prices stays inside the function. (This editor has one script, so there is no «import» or «export» here.)',
    'شارك ما يلزم فقط، وهي فكرة الـ modules: «createCart» تُرجع كائنًا فيه «add(price)» و«total()». تبقى مصفوفة الأسعار داخل الدالة. (في هذا المحرر ملف script واحد، لذلك لا يوجد هنا «import» أو «export».)',
    lines(
      write,
      '',
      '// The check uses these functions; leave them as they are.',
      'function shop(prices) {',
      '  const cart = createCart();',
      '  for (const price of prices) cart.add(price);',
      '  return cart.total();',
      '}',
      'function sharedParts() {',
      '  return Object.keys(createCart()).sort();',
      '}',
    ),
    [
      call('total', 'shop', [[10, 20, 5]], 35),
      call('empty', 'shop', [[]], 0),
      call('shared', 'sharedParts', [], ['add', 'total']),
    ],
  ),
  // Group 24, lessons 169–178: AJAX And JSON.
  a(
    114,
    'Read JSON: «cityOf» takes a JSON text about a user and returns the city inside «address». For a text that is not JSON it returns «"Bad data"».',
    'اقرأ JSON: «cityOf» تأخذ نص JSON عن مستخدم وتُرجع المدينة الموجودة داخل «address». وللنص الذي ليس JSON تُرجع «"Bad data"».',
    lines(write),
    [
      call(
        'cairo',
        'cityOf',
        ['{"name":"Mona","address":{"city":"Cairo"}}'],
        'Cairo',
      ),
      call('bad', 'cityOf', ['not json'], 'Bad data'),
    ],
  ),
  a(
    115,
    'Write JSON: «publicProfile» takes a user object and returns a JSON text with only its «name» and «age», in this order. The password must not be in it.',
    'اكتب JSON: «publicProfile» تأخذ كائن مستخدم وتُرجع نص JSON فيه «name» و«age» فقط بهذا الترتيب. يجب ألا تظهر كلمة المرور فيه.',
    lines(write),
    [
      call(
        'mona',
        'publicProfile',
        [{ age: 25, password: 'x', name: 'Mona' }],
        '{"name":"Mona","age":25}',
      ),
    ],
  ),
  a(
    116,
    'Make a request with «XMLHttpRequest»: get «articles.json», and when it arrives, print the title of every article. In this check the file has three articles, each with an «id», a «title», an «author» and «likes».',
    'أرسل طلبًا باستخدام «XMLHttpRequest»: اطلب «articles.json»، وعندما يصل اطبع عنوان كل مقال. في هذا الفحص يحتوي الملف على ثلاثة مقالات، لكل منها «id» و«title» و«author» و«likes».',
    lines(write),
    [logs('Learn HTML', 'Learn CSS', 'Learn JavaScript')],
    '',
  ),
  a(
    117,
    'Loop on data and show it: get «articles.json» with a request, then add a «div» with the class «article» to the page for every article, with its title in an «h2» and its author in a «p».',
    'مرّ على البيانات واعرضها: اطلب «articles.json»، ثم أضف إلى الصفحة لكل مقال عنصر «div» له الصنف «article»، وبداخله العنوان في «h2» والكاتب في «p».',
    lines(write),
    [
      page(
        'count',
        'div.article',
        { count: 3 },
        'The page has three «.article» elements',
        'في الصفحة ثلاثة عناصر «.article»',
      ),
      page(
        'title',
        'h2@1',
        { text: 'Learn HTML' },
        'The first title is «Learn HTML»',
        'أول عنوان هو «Learn HTML»',
      ),
      page(
        'author',
        'p@3',
        { text: 'Hana' },
        'The last author is «Hana»',
        'آخر كاتب هو «Hana»',
      ),
    ],
    '',
  ),
  // Group 25, lessons 179–188: Promises.
  a(
    118,
    'Make a promise: «checkStock» takes a count and returns a promise. When the count is more than «0» it resolves with «"Ready"»; otherwise it is rejected with an error.',
    'أنشئ promise: «checkStock» تأخذ عددًا وتُرجع promise. عندما يكون العدد أكبر من «0» ينجح بالقيمة «"Ready"»، وإلا يُرفض بخطأ.',
    lines(write),
    [
      resolves('ready', 'checkStock', [3], 'Ready'),
      c(
        'rejected',
        'The promise of «checkStock(0)» is rejected',
        'الـ promise من «checkStock(0)» يُرفض',
        { kind: 'js-rejects', name: 'checkStock', args: [0] },
      ),
      uses('Promise', 'async'),
    ],
  ),
  a(
    119,
    'Wait for data with «async» and «await»: «titlesFrom» takes a file name, gets it with «fetch()» and returns the titles of its articles. When the request fails it returns an empty array, using «try» and «catch». In this check only «articles.json» exists.',
    'انتظر البيانات باستخدام «async» و«await»: «titlesFrom» تأخذ اسم ملف، وتطلبه باستخدام «fetch()»، وتُرجع عناوين المقالات. وعند فشل الطلب تُرجع مصفوفة فارغة باستخدام «try» و«catch». في هذا الفحص يوجد ملف «articles.json» فقط.',
    lines(write),
    [
      resolves(
        'titles',
        'titlesFrom',
        ['articles.json'],
        ['Learn HTML', 'Learn CSS', 'Learn JavaScript'],
      ),
      resolves('missing', 'titlesFrom', ['missing.json'], []),
      uses('await'),
      uses('try'),
    ],
    '',
  ),
];
