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

import { arabicText, englishText } from './exercise-text.js';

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
  en: englishText(en),
  ar: arabicText(ar),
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
    `الـ promise من «${invoked(name, args)}» يعمل «resolve» بالقيمة «${shown(expect)}»`,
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
    `يظهر في الـ console، كل قيمة في سطر: «${all}»`,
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
      ? `نتيجة «${code}» بعد تنفيذ كل الخطوات هي «${shown(expect)}»`
      : `نتيجة «${code}» هي «${shown(expect)}»`,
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
  en: englishText(en),
  ar: arabicText(ar),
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
    'اطبع أول قيم لك: استخدم «console.log()» لطباعة «10» ثم «20»، كل رقم في سطر.',
    lines(write),
    [
      c(
        'js-logs-ten-then-twenty',
        'Prints 10, then 20, each on its own line',
        'يطبع «10» ثم «20»، كل رقم في سطر',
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
    'الـ function التالية يجب أن تجمع رقمين، لكن السطر الوحيد بداخلها مكتوب كـ comment، لذلك لا تفعل شيئًا. احذف علامة الـ comment ليعمل السطر.',
    lines('function sum(a, b) {', '  // return a + b;', '}'),
    [
      c('js-sum-two-numbers', 'sum(2, 3) returns 5', '«sum(2, 3)» تُرجع «5»', {
        kind: 'js-call',
        name: 'sum',
        args: [2, 3],
        expect: 5,
      }),
      c('js-sum-negative', 'sum(-4, 4) returns 0', '«sum(-4, 4)» تُرجع «0»', {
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
    'الـ function التالية تفحص العمر، لكن فيها مشكلتان. الأولى: السطر الذي يرفض أي قيمة ليست number مكتوب داخل multi-line comment، فأخرجه من الـ comment ليعمل. والثانية: السطر القديم («return "old answer"») يمنع الوصول إلى الإجابة الصحيحة، فحوّله إلى comment.',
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
        '«checkAge(20)» تُرجع «"adult"»',
        { kind: 'js-call', name: 'checkAge', args: [20], expect: 'adult' },
      ),
      c(
        'js-check-age-child',
        'checkAge(9) returns "child"',
        '«checkAge(9)» تُرجع «"child"»',
        { kind: 'js-call', name: 'checkAge', args: [9], expect: 'child' },
      ),
      c(
        'js-check-age-not-number',
        'checkAge("ten") throws an error',
        '«checkAge("ten")» تعطي error',
        { kind: 'js-throws', name: 'checkAge', args: ['ten'] },
      ),
    ],
  ),
  a(
    4,
    'Write on the page: use «document.write()» to add an «h1» heading with the text «Hello JavaScript», then a paragraph («p») with any text.',
    'اكتب في الصفحة من الـ JavaScript: استخدم «document.write()» لإضافة heading من نوع «h1» نصه «Hello JavaScript»، ثم فقرة («p») فيها أي نص.',
    lines(write),
    [
      page(
        'h1',
        'h1',
        { text: 'Hello JavaScript' },
        'The page has an «h1» with «Hello JavaScript»',
        'في الصفحة «h1» نصه «Hello JavaScript»',
      ),
      page(
        'p',
        'p',
        { count: 1 },
        'The page has one paragraph',
        'في الصفحة «p» واحدة فقط',
      ),
    ],
    '',
  ),
  a(
    5,
    'Show different kinds of values in the console, each in its own «console.log()»: the string «JavaScript», the number «2027», then the list «[1, 2, 3]».',
    'اطبع قيمًا من أنواع مختلفة في الـ console، كل قيمة في «console.log()» منفصلة: الـ string «JavaScript»، ثم الـ number «2027»، ثم الـ array «[1, 2, 3]».',
    lines(write),
    [logs('JavaScript', '2027', '[1, 2, 3]')],
  ),
  a(
    6,
    'Reach an element from your script: change the text of the heading with the id «title» to «Changed by JavaScript», using «document.getElementById()» and «innerHTML».',
    'عدّل element في الصفحة من الـ JavaScript: استخدم «document.getElementById()» و«innerHTML» لتغيير نص الـ heading الذي له «id="title"» إلى «Changed by JavaScript».',
    lines(write),
    [
      page(
        'title',
        'h1#title',
        { text: 'Changed by JavaScript' },
        'The heading says «Changed by JavaScript»',
        'نص الـ heading هو «Changed by JavaScript»',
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
    'استخدم «typeof»: اطبع نوع كل قيمة من القيم التالية بهذا الترتيب: «"Sara"»، «25»، «true»، «[1, 2]»، «undefined»، «null».',
    lines(write),
    [
      logs('string', 'number', 'boolean', 'object', 'undefined', 'object'),
      uses('typeof'),
    ],
  ),
  a(
    8,
    'Choose the right keyword: create «country» with the value «"Egypt"», which never changes, and «age» with the value «20». Then change «age» to «21».',
    'اختر بين «const» و«let»: أنشئ variable اسمه «country» قيمته «"Egypt"» ولا تتغير أبدًا، وvariable آخر اسمه «age» قيمته «20». ثم غيّر قيمة «age» إلى «21».',
    lines(write),
    [value('country', 'Egypt'), value('age', 21), uses('const'), uses('let')],
  ),
  a(
    9,
    'Escape the special characters: print «She said: "I\'m learning"» with its quotes, then print «One» and «Two» on two lines with a single «console.log()» and «\\n».',
    'استخدم الـ escape characters: اطبع الجملة «She said: "I\'m learning"» بعلامات التنصيص الموجودة فيها. ثم اطبع «One» و«Two» في سطرين باستخدام «console.log()» واحدة و«\\n».',
    lines(write),
    [
      c(
        'output',
        'Prints the sentence with its quotes, then two lines from one «console.log()»',
        'يطبع الجملة بعلامات التنصيص، ثم يطبع سطرين باستخدام «console.log()» واحدة',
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
    'استخدم template literal: أنشئ variable اسمه «message» قيمته «Mona finished 5 of 8 lessons». خذ الاسم والأرقام من الـ variables الثلاثة الموجودة، ولا تكتبها مرة أخرى.',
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
    'استخدم الـ arithmetic operators مع «a» و«b»: اطبع ناتج الجمع، ثم الطرح، ثم الضرب، ثم باقي قسمة «a» على «b».',
    lines('const a = 17;', 'const b = 5;', write),
    [logs('22', '12', '85', '2'), uses('%')],
  ),
  a(
    12,
    'Turn a string into a number with the unary operators: «price» is a string. Create «total», which is the price as a number plus «50», and «discount», which is the price as a negative number.',
    'استخدم الـ unary operators لتحويل string إلى number: قيمة «price» عبارة عن string. أنشئ «total»، وهو السعر بعد تحويله إلى number زائد «50»، و«discount»، وهو السعر نفسه كـ number بالسالب.',
    lines('const price = "100";', write),
    [value('total', 150), value('discount', -100)],
  ),
  a(
    13,
    'See type coercion at work: create «joined» from «"10" + 5», «difference» from «"10" - 5» and «counted» from «true + 1». Then print the «typeof» of «joined» and of «difference».',
    'جرّب الـ type coercion: أنشئ «joined» قيمته «"10" + 5»، و«difference» قيمته «"10" - 5»، و«counted» قيمته «true + 1». ثم اطبع «typeof» لكل من «joined» و«difference».',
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
    'استخدم الـ assignment operators مع «points»: القيمة في البداية «10». أضف إليها «5»، ثم اضربها في «2»، ثم اطرح منها «4»، ثم اقسمها على «2». اطبع «points» بعد كل خطوة.',
    lines('let points = 10;', write),
    [logs('15', '30', '26', '13'), value('points', 13)],
  ),
  // Group 4, lessons 23–26: Numbers.
  a(
    15,
    'Write one million in three ways and print each one: with underscores («1_000_000»), with «e», and with the power operator «**».',
    'اكتب رقم المليون بثلاث طرق واطبع كل واحدة: باستخدام الـ underscore («1_000_000»)، ثم باستخدام حرف «e»، ثم باستخدام الـ operator «**».',
    lines(write),
    [logs('1000000', '1000000', '1000000'), uses('**')],
  ),
  a(
    16,
    'Read numbers out of a string: from «width», create «whole» with «parseInt()» and «exact» with «parseFloat()». Then create «short» from «pi», with one digit after the point, using «toFixed()».',
    'استخرج numbers من string: من «width» أنشئ «whole» باستخدام «parseInt()»، و«exact» باستخدام «parseFloat()». ثم أنشئ «short» من «pi»، وفيه رقم واحد فقط بعد العلامة العشرية، باستخدام «toFixed()».',
    lines('const width = "150.75px";', 'const pi = 3.14159;', write),
    [value('whole', 150), value('exact', 150.75), value('short', '3.1')],
  ),
  a(
    17,
    'Check your numbers: print whether «10.5» is an integer, whether «10» is an integer, then whether «"text" * 2» is «NaN», with «Number.isInteger()» and «Number.isNaN()».',
    'اطبع إجابات الأسئلة التالية بالترتيب، باستخدام «Number.isInteger()» و«Number.isNaN()»: هل «10.5» من نوع integer؟ هل «10» من نوع integer؟ هل ناتج «"text" * 2» هو «NaN»؟',
    lines(write),
    [logs('false', 'true', 'true')],
  ),
  a(
    18,
    'Round in every direction with «Math»: from «score», create «near» (the nearest whole number), «up» (always up) and «down» (always down).',
    'استخدم «Math» لتقريب «score»: أنشئ «near»، وهو أقرب رقم صحيح، و«up»، وهو التقريب إلى أعلى دائمًا، و«down»، وهو التقريب إلى أسفل دائمًا.',
    lines('const score = 7.6;', write),
    [value('near', 8), value('up', 8), value('down', 7)],
  ),
  a(
    19,
    'Find the ends: create «highest» and «lowest» from the numbers «12», «45», «7» and «30» with «Math.max()» and «Math.min()», then «range», the difference between them.',
    'أوجد أكبر رقم وأصغر رقم: من الأرقام «12» و«45» و«7» و«30»، أنشئ «highest» باستخدام «Math.max()»، و«lowest» باستخدام «Math.min()». ثم أنشئ «range»، وهو الفرق بينهما.',
    lines(write),
    [value('highest', 45), value('lowest', 7), value('range', 38)],
  ),
  a(
    20,
    'Use more of «Math»: create «square» (5 to the power of 2), «root» (the square root of 81), «cut» («-9.7» without its fraction) and «positive» (the absolute value of «-15»).',
    'استخدم methods أخرى من «Math»: أنشئ «square»، وهو 5 أس 2، و«root»، وهو الجذر التربيعي للرقم 81، و«cut»، وهو «-9.7» بعد حذف الكسر، و«positive»، وهو «-15» بدون علامة السالب (absolute value).',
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
    'تحدي الـ numbers: كل من «price» و«quantity» من نوع string. أنشئ «total»، وهو السعر بدون الكسر مضروبًا في الكمية، ويجب أن يكون من نوع number.',
    lines('const price = "250.99 EGP";', 'const quantity = "3";', write),
    [value('total', 750)],
  ),
  // Group 5, lessons 27–30: Strings And Methods.
  a(
    22,
    'Use the string methods: from «text», create «clean», without the spaces at its start and end. Then, from «clean», create «size», its number of characters, «loud», the same string in uppercase, and «word», only the part «love».',
    'استخدم الـ string methods مع «text»: أنشئ «clean» بعد حذف المسافات من البداية والنهاية، و«size»، وهو عدد حروف «clean»، و«loud»، وهو «clean» بحروف كبيرة (uppercase)، و«word»، وهو كلمة «love» مأخوذة من «clean».',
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
    'String challenge: from «animal», create «title» with a capital first letter. From «skills», create the array «list» of its three words, and «knowsCss», which says whether the string includes «css».',
    'تحدي الـ strings: من «animal» أنشئ «title»، وهو الكلمة نفسها بعد جعل أول حرف كبيرًا. ومن «skills» أنشئ array اسمها «list» فيها الكلمات الثلاث، وvariable اسمه «knowsCss» قيمته «true» إذا كانت «skills» تحتوي على «css».',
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
    'قارن بين القيمة والنوع: استخدم «number» و«text»، واطبع نتيجة المقارنة بـ «==»، ثم «===»، ثم «!=»، ثم «!==».',
    lines('const number = 10;', 'const text = "10";', write),
    [logs('true', 'false', 'false', 'true')],
  ),
  a(
    25,
    'Join conditions: create «canEnter», true when the age is 18 or more and there is a ticket, and «canRelax», true when it is a holiday or the work is done.',
    'استخدم الـ logical operators: أنشئ «canEnter»، وقيمته «true» إذا كان العمر 18 أو أكثر ومع الشخص تذكرة. ثم أنشئ «canRelax»، وقيمته «true» إذا كان اليوم إجازة أو انتهى العمل.',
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
    'أنشئ «isInRange»، وقيمته «true» إذا كان «score» أكبر من «50» ولا يزيد على «100». ثم أنشئ «isOpen»، وقيمته عكس «isClosed».',
    lines('const score = 100;', 'const isClosed = false;', write),
    [value('isInRange', true), value('isOpen', true), uses('&&')],
  ),
  // Group 7, lessons 33–37: If Condition.
  a(
    27,
    'Grade a score with «if», «else if» and «else»: return «"Excellent"» for 85 or more, «"Pass"» for 50 or more, and «"Fail"» for less. The function is open; write its body.',
    'استخدم «if» و«else if» و«else» لتقييم الدرجة: إذا كانت الدرجة 85 أو أكثر أرجِع «"Excellent"»، وإذا كانت 50 أو أكثر أرجِع «"Pass"»، وإذا كانت أقل أرجِع «"Fail"». الـ function موجودة، فاكتب الكود بداخلها.',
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
    'استخدم nested if لحساب سعر التذكرة: إذا كان العمر أقل من 12 فالتذكرة مجانية («0»). وإذا كان العمر 12 أو أكثر فالسعر «50» للطالب و«100» لغير الطالب.',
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
    'استخدم الـ ternary operator لكتابة الشرط في سطر واحد: أرجِع «"positive"» إذا كان الرقم موجبًا، و«"negative"» إذا كان سالبًا، و«"zero"» إذا كان صفرًا.',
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
    'اعرف الفرق بين «??» و«||»: الـ function «priceOf» تُرجع السعر، وتُرجع «100» فقط إذا كان السعر «null» أو «undefined»، أما السعر «0» فيبقى «0». والـ function «nameOf» تُرجع الاسم، وتُرجع «"Guest"» إذا كان الاسم أي قيمة falsy، مثل string فارغة.',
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
    'استخدم «switch» لمعرفة نوع اليوم: أرجِع «"Weekend"» إذا كان اليوم «"Friday"» أو «"Saturday"»، و«"Workday"» لباقي أيام الأسبوع، و«"Unknown day"» لأي قيمة أخرى.',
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
    'أنشئ array اسمها «friends» فيها «"Ali"» و«"Mona"» و«"Omar"». ثم استخدم الـ index لتغيير الـ item الثاني إلى «"Hana"»، واطبع الـ «length» الخاص بالـ array.',
    lines(write),
    [value('friends', ['Ali', 'Hana', 'Omar']), logs('3')],
  ),
  a(
    33,
    'Add and remove: put «1» at the start of «numbers», add «5» and «6» at its end, then take the last one out and keep it in «last».',
    'أضف items واحذف منها: أضف «1» في بداية «numbers»، ثم أضف «5» و«6» في نهايتها. بعد ذلك احذف آخر item، واحفظ قيمته في variable اسمه «last».',
    lines('const numbers = [2, 3, 4];', write),
    [value('numbers', [1, 2, 3, 4, 5]), value('last', 6)],
  ),
  a(
    34,
    'Search an array: create «place», the index of the first «"red"», «lastPlace», the index of the last «"red"», and «hasPink», which says whether «"pink"» is there.',
    'ابحث داخل array: أنشئ «place»، وهو الـ index الخاص بأول «"red"»، و«lastPlace»، وهو الـ index الخاص بآخر «"red"»، و«hasPink»، وقيمته «true» إذا كانت الـ array تحتوي على «"pink"»، و«false» إذا لم تكن موجودة.',
    lines('const colors = ["blue", "red", "green", "red", "black"];', write),
    [value('place', 1), value('lastPlace', 3), value('hasPink', false)],
  ),
  a(
    35,
    'Put the names in order: sort «names» from A to Z and print the first one, then reverse the array.',
    'رتّب «names» من A إلى Z واطبع أول اسم، ثم اعكس ترتيب الـ array.',
    lines('const names = ["Mona", "Sara", "Ali", "Hana"];', write),
    [logs('Ali'), value('names', ['Sara', 'Mona', 'Hana', 'Ali'])],
  ),
  a(
    36,
    'Copy a part and change a part: create «middle» with «"b"», «"c"» and «"d"» using «slice()». Then, with one «splice()», remove «"b"» and «"c"» from «letters» and put «"x"» in their place.',
    'استخدم «slice()» لإنشاء array اسمها «middle» فيها «"b"» و«"c"» و«"d"». ثم استخدم «splice()» مرة واحدة لحذف «"b"» و«"c"» من «letters» ووضع «"x"» مكانهما.',
    lines('const letters = ["a", "b", "c", "d", "e"];', write),
    [value('middle', ['b', 'c', 'd']), value('letters', ['a', 'x', 'd', 'e'])],
  ),
  a(
    37,
    'Join arrays: create «track» from «first» followed by «second», then «sentence», the items of «track» as one string with "« > »" between them.',
    'اجمع أكثر من array: أنشئ «track»، وفيها كل items «first» ثم كل items «second». ثم أنشئ «sentence»، وهي string فيها كل items «track»، وبين كل item والتالي « > ».',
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
    'استخدم «for» loop لطباعة الأرقام من «1» إلى «5».',
    lines(write),
    [logs('1', '2', '3', '4', '5'), uses('for')],
  ),
  a(
    39,
    'Loop on an array: print every name with its number before it, like «1: Ali».',
    'استخدم loop مع الـ array: اطبع كل اسم وقبله رقمه، مثل «1: Ali».',
    lines('const names = ["Ali", "Mona", "Omar"];', write),
    [logs('1: Ali', '2: Mona', '3: Omar'), uses('for')],
  ),
  a(
    40,
    'Put a loop inside a loop: for every size, print it with every colour, like «S - red».',
    'استخدم nested loop: اطبع كل مقاس مع كل لون، مثل «S - red».',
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
    'تحكّم في الـ loop: اطبع الأرقام من «1» إلى «10»، لكن تجاوز مضاعفات «3» باستخدام «continue»، وأوقف الـ loop عند «8» باستخدام «break» قبل طباعته.',
    lines(write),
    [logs('1', '2', '4', '5', '7'), uses('continue'), uses('break')],
  ),
  a(
    42,
    'Collect while you loop: add the even numbers of «numbers» together in «total».',
    'اجمع الأرقام أثناء الـ loop: اجمع الأرقام الزوجية الموجودة في «numbers»، واحفظ الناتج في «total».',
    lines('const numbers = [1, 2, 4, 5, 6, 9];', 'let total = 0;', write),
    [value('total', 12), uses('for')],
  ),
  a(
    43,
    'Count down in steps: print from «20» down to «0», five at a time, with one «for» loop.',
    'استخدم «for» loop واحدة للعد التنازلي: اطبع الأرقام من «20» إلى «0»، واطرح «5» في كل مرة.',
    lines(write),
    [logs('20', '15', '10', '5', '0'), uses('for')],
  ),
  a(
    44,
    'Show products on the page: for every product, add a «div» with the class «product» and the product name inside it to the page. Use a loop.',
    'اعرض المنتجات في الصفحة: استخدم loop لإضافة «div» لكل منتج، له الـ class «product» وبداخله اسم المنتج.',
    lines('const products = ["Keyboard", "Mouse", "Screen"];', write),
    [
      page(
        'count',
        '.product',
        { count: 3 },
        'The page has three «.product» elements',
        'في الصفحة ثلاثة elements من نوع «.product»',
      ),
      page(
        'first',
        '.product@1',
        { text: 'Keyboard' },
        'The first one says «Keyboard»',
        'نص الأول هو «Keyboard»',
      ),
      page(
        'last',
        '.product@3',
        { text: 'Screen' },
        'The last one says «Screen»',
        'نص الأخير هو «Screen»',
      ),
      uses('for', '.forEach', 'while'),
    ],
    lines('<h1>Products</h1>'),
  ),
  // Group 11, lessons 54–56: Loop - While.
  a(
    45,
    'Count down with «while»: print from «3» to «1», then print «Go!» once after the loop.',
    'استخدم «while» loop للعد التنازلي: اطبع الأرقام من «3» إلى «1»، ثم اطبع «Go!» مرة واحدة بعد انتهاء الـ loop.',
    lines('let counter = 3;', write),
    [logs('3', '2', '1', 'Go!'), uses('while')],
  ),
  // Group 12, lessons 57–63: Function And Parameters.
  a(
    46,
    'Write your first function: «sayHello» takes a name and returns "«Hello, »" followed by it.',
    'اكتب أول function لك: اكتب function اسمها «sayHello» تستقبل اسمًا، وتُرجع «Hello, » ثم الاسم.',
    lines(write),
    [
      call('mona', 'sayHello', ['Mona'], 'Hello, Mona'),
      call('ali', 'sayHello', ['Ali'], 'Hello, Ali'),
    ],
  ),
  a(
    47,
    'Put a loop in a function: «sumRange» takes a start and an end and returns the sum of all the numbers from the first to the second, both included.',
    'استخدم loop داخل function: اكتب function اسمها «sumRange» تستقبل رقم البداية ورقم النهاية، وتُرجع مجموع كل الأرقام بينهما، بما فيها البداية والنهاية.',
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
    'استخدم «return» لإيقاف الـ function مبكرًا: اكتب function اسمها «canVote» تستقبل العمر. إذا لم يكن العمر من نوع number، أرجِع «"Invalid age"» مباشرة. غير ذلك، أرجِع «true» إذا كان العمر 18 أو أكثر، و«false» إذا كان أقل.',
    lines(write),
    [
      call('text', 'canVote', ['twenty'], 'Invalid age'),
      call('adult', 'canVote', [18], true),
      call('child', 'canVote', [17], false),
    ],
  ),
  a(
    49,
    'Give your parameters default values: «orderText» takes an item and a count, and returns a string like «2 x Tea». With no count it is «1», and with no item it is «Coffee».',
    'استخدم الـ default parameters: اكتب function اسمها «orderText» تستقبل اسم المنتج والعدد، وتُرجع string مثل «2 x Tea». الـ default value للعدد هي «1»، ولاسم المنتج «Coffee».',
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
    'استخدم الـ rest parameter («...»): اكتب function اسمها «sumAll» تستقبل أي عدد من الأرقام وتُرجع مجموعها. إذا لم تستقبل أي رقم، تُرجع «0».',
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
    'تحدي الـ functions: اكتب function اسمها «countTypes» تستقبل أي عدد من القيم بأي ترتيب، وتُرجع object فيه عدد القيم من كل نوع: «strings» و«numbers» و«booleans».',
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
    'احفظ anonymous function في variable اسمه «double»، واجعلها تُرجع ضعف الرقم الذي تستقبله. ثم استخدمها لإنشاء «result»، وهو ضعف «21».',
    lines(write),
    [call('double', 'double', [4], 8), value('result', 42)],
  ),
  a(
    53,
    'Use a function inside a function: «fullName» takes a first and a last name, and an inner function gives each one a capital first letter and small letters after it.',
    'استخدم nested function: اكتب function اسمها «fullName» تستقبل الاسم الأول والاسم الأخير وتُرجعهما معًا. اكتب بداخلها function أخرى تجعل أول حرف من كل اسم كبيرًا وباقي الحروف صغيرة.',
    lines(write),
    [
      call('small', 'fullName', ['mona', 'ali'], 'Mona Ali'),
      call('mixed', 'fullName', ['OMAR', 'hassan'], 'Omar Hassan'),
    ],
  ),
  a(
    54,
    'Write arrow functions: «square» returns a number times itself, and «longer» takes two words and returns the longer one (the first when they are equal).',
    'اكتب اثنتين من الـ arrow functions: الأولى «square» تُرجع الرقم مضروبًا في نفسه، والثانية «longer» تستقبل كلمتين وتُرجع الأطول منهما. إذا تساوى الطول، تُرجع الكلمة الأولى.',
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
    'استخدم الـ scope لحماية variable: اكتب function اسمها «makeCounter» تُرجع arrow function. في كل مرة تُستدعى الـ arrow function، تُرجع الرقم التالي بدءًا من «1». كل counter له عدّ مستقل. الـ functions الموجودة في آخر الكود تستخدم «makeCounter»، فلا تغيّرها.',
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
    'استخدم «map()»: اكتب function اسمها «withTax» تستقبل array من الأسعار، وتُرجع array جديدة فيها كل سعر بعد إضافة «10» إليه.',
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
    'استخدم «map()» مع strings: اكتب function اسمها «initials» تستقبل array من الأسماء، وتُرجع array فيها أول حرف من كل اسم بشكل كبير (uppercase).',
    lines(write),
    [
      call('three', 'initials', [['mona', 'Ali', 'sara']], ['M', 'A', 'S']),
      uses('.map'),
    ],
  ),
  a(
    58,
    'Keep only what you need with «filter()»: «longWords» takes an array of words and a size, and returns the words that have more letters than the size.',
    'استخدم «filter()»: اكتب function اسمها «longWords» تستقبل array من الكلمات ورقمًا، وتُرجع الكلمات التي عدد حروفها أكبر من هذا الرقم.',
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
    'استخدم «reduce()»: اكتب function اسمها «totalOf» تُرجع مجموع array من الأرقام، وتُرجع «0» إذا كانت الـ array فارغة. ثم اكتب function اسمها «longestOf» تُرجع أطول كلمة في array من الكلمات.',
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
    'تحدي الـ higher order functions: اكتب function اسمها «sumOfEvenSquares» تستقبل array من الأرقام، وتأخذ الأرقام الزوجية فقط، ثم تربّع كل رقم، ثم تُرجع مجموع النتائج. استخدم «filter()» و«map()» و«reduce()».',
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
    'أنشئ object اسمه «user» فيه ثلاث properties: «name» قيمتها «"Mona"»، و«age» قيمتها «25»، و«skills»، وهي array فيها «"HTML"» و«"CSS"». ثم اطبع الـ skill الثانية.',
    lines(write),
    [
      value('user', { name: 'Mona', age: 25, skills: ['HTML', 'CSS'] }),
      logs('CSS'),
    ],
  ),
  a(
    62,
    'Read a property whose name you only know later: «read» takes an object and a property name, and returns its value, or «"Not found"» when the object has no such property.',
    'اقرأ property اسمها محفوظ في variable: اكتب function اسمها «read» تستقبل object واسم property، وتُرجع قيمتها. إذا لم تكن الـ property موجودة في الـ object، أرجِع «"Not found"».',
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
    'أضف method إلى object: أضف «total()» إلى «cart»، واستخدم «this» لتُرجع السعر مضروبًا في العدد. الـ function الموجودة في آخر الكود تغيّر العدد وتستخدم «total()»، فلا تغيّرها.',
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
    'أنشئ object جديدًا من أكثر من object: اكتب الـ function «settingsFor» لتُرجع كل الـ properties الموجودة في «defaults»، مع استبدالها بالقيم التي اختارها المستخدم. لا تغيّر الـ object «defaults» نفسه.',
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
    'اختر elements من الصفحة وغيّر نصها: اجعل نص الـ element الذي له «id="title"» هو «My tasks»، واجعل نص أول «.item» هو «Wake up».',
    lines(write),
    [
      page(
        'title',
        '#title',
        { text: 'My tasks' },
        'The title says «My tasks»',
        'نص الـ heading هو «My tasks»',
      ),
      page(
        'first',
        '.item@1',
        { text: 'Wake up' },
        'The first item says «Wake up»',
        'نص أول «.item» هو «Wake up»',
      ),
      page(
        'second',
        '.item@2',
        { text: 'Two' },
        'The second item did not change',
        'الـ «.item» الثاني لم يتغير',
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
    'غيّر الـ content والـ attributes: استخدم «innerHTML» لوضع element من نوع «b» نصه «Bold» داخل «.box». ثم اجعل قيمة «href» للرابط هي «https://example.com».',
    lines(write),
    [
      page(
        'bold',
        'b',
        { text: 'Bold' },
        'There is a «b» element that says «Bold»',
        'يوجد «b» نصه «Bold»',
      ),
      page(
        'link',
        'a',
        { attribute: 'href', value: 'https://example.com' },
        'The link goes to «https://example.com»',
        'الرابط له «href="https://example.com"»',
      ),
    ],
    lines('<div class="box"></div>', '<a href="#">Visit</a>'),
  ),
  a(
    67,
    'Check attributes before you change them: loop on the images, and give «alt="No description"» only to those that have no «alt» at all.',
    'افحص الـ attribute قبل تغييره: استخدم loop مع الصور، وأضف «alt="No description"» إلى الصور التي ليس لها «alt» فقط.',
    lines(write),
    [
      page(
        'first',
        'img@1',
        { attribute: 'alt', value: 'A cat' },
        'The first image keeps its «alt»',
        'الصورة الأولى ما زال لها الـ «alt» الأصلي',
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
    'أنشئ element جديدًا: اصنع «button» له الـ class «save» ونصه «Save»، ثم أضفه إلى «.box».',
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
        'الـ «button» موجود داخل «.box»',
      ),
    ],
    lines('<div class="box"></div>'),
  ),
  a(
    69,
    'Build a product card from data: for «product», add a «div» with the class «card» to the body, holding an «h3» with the title and a «p» with the text.',
    'ابنِ product card من البيانات الموجودة في «product»: أنشئ «div» له الـ class «card»، وبداخله «h3» فيه الـ title و«p» فيها الـ text، ثم أضفه إلى الـ «body».',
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
        'في الصفحة «div.card» واحد فقط',
      ),
      page(
        'title',
        'h3',
        { text: 'Headphones' },
        'Its «h3» says «Headphones»',
        'نص الـ «h3» هو «Headphones»',
      ),
      page(
        'text',
        'p',
        { text: 'Clear sound all day' },
        'Its paragraph says «Clear sound all day»',
        'نص الفقرة هو «Clear sound all day»',
      ),
    ],
    '',
  ),
  a(
    70,
    'Work with the children of an element: remove the last item of the list, then make the first item say «First».',
    'تعامل مع الـ children: احذف آخر «li» في القائمة، ثم اجعل نص أول «li» هو «First».',
    lines(write),
    [
      page(
        'count',
        'li',
        { count: 2 },
        'The list has two items',
        'في القائمة اثنان من الـ «li»',
      ),
      page(
        'first',
        'li@1',
        { text: 'First' },
        'The first item says «First»',
        'نص أول «li» هو «First»',
      ),
      page(
        'second',
        'li@2',
        { text: 'B' },
        'The second item is still «B»',
        'نص ثاني «li» ما زال «B»',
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
    'استخدم الـ click event: عند الضغط على الـ button، أضف «1» إلى الرقم الموجود في «.count».',
    lines(write),
    [
      page(
        'start',
        '.count',
        { text: '0' },
        'The number starts at «0»',
        'الرقم في البداية هو «0»',
      ),
      page(
        'once',
        '.count',
        { text: '1' },
        'After a click it is «1»',
        'بعد الضغط مرة واحدة يصبح «1»',
        ['click', 'button'],
      ),
      page(
        'twice',
        '.count',
        { text: '3' },
        'After two more clicks it is «3»',
        'بعد الضغط مرتين أخريين يصبح «3»',
        ['click', 'button'],
        ['click', 'button'],
      ),
    ],
    lines('<button>Like</button>', '<span class="count">0</span>'),
  ),
  a(
    72,
    'Validate a form: when it is submitted, stop it with «preventDefault()». If the name is empty, write «Name is required» in «.message»; otherwise write «Sent».',
    'أضف validation إلى الـ form: عند الـ submit، استخدم «preventDefault()» لمنع إرسال الـ form. إذا كان الاسم فارغًا، اكتب «Name is required» في «.message». وإذا لم يكن فارغًا، اكتب «Sent».',
    lines(write),
    [
      page(
        'empty',
        '.message',
        { text: 'Name is required' },
        'Sending an empty name shows «Name is required»',
        'عند إرسال اسم فارغ تظهر «Name is required»',
        ['submit', 'form'],
      ),
      page(
        'sent',
        '.message',
        { text: 'Sent' },
        'Sending the name «Omar» shows «Sent»',
        'عند إرسال الاسم «Omar» تظهر «Sent»',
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
    'استخدم الـ focus event والـ blur event: عندما يضغط المستخدم داخل الـ «input»، اكتب «Typing…» في «.status». وعندما يخرج منه، اكتب «Saved».',
    lines(write),
    [
      page(
        'focus',
        '.status',
        { text: 'Typing…' },
        'On focus the status is «Typing…»',
        'عند الـ focus يصبح نص «.status» هو «Typing…»',
        ['focus', 'input'],
      ),
      page(
        'blur',
        '.status',
        { text: 'Saved' },
        'On blur the status is «Saved»',
        'عند الـ blur يصبح نص «.status» هو «Saved»',
        ['blur', 'input'],
      ),
    ],
    lines('<input type="text">', '<p class="status">Waiting</p>'),
  ),
  a(
    74,
    'Change classes and styles: when «.card» is clicked, turn its class «active» on, and off again on the next click. As soon as the page opens, set the «color» of «.note» to «red» with «style».',
    'غيّر الـ classes والـ style: عند الضغط على «.card»، أضف إليه الـ class «active»، وعند الضغط مرة أخرى احذفه. وبمجرد فتح الصفحة، استخدم «style» لتجعل «color» الخاص بـ «.note» هو «red».',
    lines(write),
    [
      page(
        'note',
        '.note',
        { style: 'color', value: 'red' },
        '«.note» has the style «color: red»',
        '«.note» له «color: red» في الـ «style»',
      ),
      page(
        'on',
        '.active',
        { count: 1 },
        'After a click the card is «active»',
        'بعد الضغط على «.card» يصبح له الـ class «active»',
        ['click', '.card'],
      ),
      page(
        'off',
        '.active',
        { count: 0 },
        'After another click it is not',
        'بعد الضغط مرة أخرى يُحذف الـ class «active»',
        ['click', '.card'],
      ),
    ],
    lines('<div class="card">Click me</div>', '<p class="note">Important</p>'),
  ),
  a(
    75,
    'DOM challenge: each item has a remove button. When a button is clicked, remove its own item, and only that one.',
    'تحدي الـ DOM: كل item له button للحذف. عند الضغط على أي button، احذف الـ item الخاص به فقط.',
    lines(write),
    [
      page(
        'count',
        'li',
        { count: 2 },
        'Clicking the second button leaves two items',
        'بعد الضغط على الـ button الثاني يبقى اثنان من الـ items',
        ['click', 'button@2'],
      ),
      page(
        'first',
        'span@1',
        { text: 'HTML' },
        'The first item is still there',
        'الـ item الأول ما زال موجودًا',
      ),
      page(
        'last',
        'span@2',
        { text: 'JS' },
        'The last item is still there',
        'الـ item الأخير ما زال موجودًا',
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
    'Ask the visitor: get a name with «prompt()», then write "«Hello, »" and the name in «.hello». In this check «prompt()» always answers «Sara».',
    'استخدم «prompt()» لسؤال المستخدم عن اسمه، ثم اكتب «Hello, » والاسم في «.hello». أثناء الفحص، «prompt()» يُرجع دائمًا «Sara».',
    lines(write),
    [
      page(
        'hello',
        '.hello',
        { text: 'Hello, Sara' },
        'The page says «Hello, Sara»',
        'نص «.hello» هو «Hello, Sara»',
      ),
    ],
    lines('<p class="hello"></p>'),
  ),
  a(
    77,
    'Do something later: print «Start», ask for «Two seconds later» to be printed after two seconds with «setTimeout()», then print «End». Notice the order.',
    'استخدم «setTimeout()»: اطبع «Start»، ثم استخدم «setTimeout()» لطباعة «Two seconds later» بعد ثانيتين، ثم اطبع «End». لاحظ ترتيب الطباعة.',
    lines(write),
    [logs('Start', 'End', 'Two seconds later')],
    '',
  ),
  a(
    78,
    'Repeat every second: lower the number in «.counter» by one each second with «setInterval()», and stop with «clearInterval()» when it reaches «0». Then write «Done» in «.message».',
    'استخدم «setInterval()»: اطرح «1» من الرقم الموجود في «.counter» كل ثانية. عندما يصل إلى «0»، أوقف العد باستخدام «clearInterval()»، واكتب «Done» في «.message».',
    lines(write),
    [
      page(
        'counter',
        '.counter',
        { text: '0' },
        'The counter stops at «0»',
        'العد يتوقف عند «0»',
      ),
      page(
        'message',
        '.message',
        { text: 'Done' },
        'The message says «Done»',
        'نص «.message» هو «Done»',
      ),
    ],
    lines('<p class="counter">5</p>', '<p class="message"></p>'),
  ),
  a(
    79,
    'Read the address: print the host name, the path and the hash of the page from «location». In this check the address is «https://example.com/courses/js?lesson=5#top».',
    'استخدم الـ location object: اطبع الـ hostname، ثم الـ pathname، ثم الـ hash. أثناء الفحص، الـ URL الخاص بالصفحة هو «https://example.com/courses/js?lesson=5#top».',
    lines(write),
    [logs('example.com', '/courses/js', '#top')],
    '',
  ),
  a(
    80,
    'Build a back-to-top button: when the page is scrolled to «600» or more («window.scrollY»), show «.up» with «display: block», and hide it with «display: none» otherwise. Clicking it goes back to the top. The «Down» button already scrolls for you.',
    'ابنِ button يعيد المستخدم إلى أعلى الصفحة: عندما تكون قيمة «window.scrollY» تساوي «600» أو أكثر، أظهر «.up» باستخدام «display: block»، وغير ذلك أخفِه باستخدام «display: none». وعند الضغط عليه، ارجع إلى أعلى الصفحة. الـ button «Down» موجود ويعمل scroll إلى أسفل.',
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
        'بعد الـ scroll إلى أسفل يظهر «.up»',
        ['click', '.down'],
      ),
      page(
        'hidden',
        '.up',
        { style: 'display', value: 'none' },
        'Clicking it goes to the top and hides it',
        'بعد الضغط على «.up» تعود الصفحة إلى أعلى ويختفي',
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
    'احفظ البيانات في «localStorage»: عند الضغط على «.save»، احفظ النص الموجود في الـ «input» باستخدام الـ key «name». ثم اقرأ القيمة من «localStorage» واعرضها في «.saved».',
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
        'بعد حفظ «Hana» تظهر في الصفحة',
        ['input', 'input', 'Hana'],
        ['click', '.save'],
      ),
      c(
        'stored',
        '«localStorage» holds «Hana» under «name»',
        'في «localStorage» الـ key «name» قيمته «Hana»',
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
    'احسب عدد الزيارات باستخدام «localStorage»: اكتب function اسمها «visit» تضيف «1» إلى الرقم المحفوظ في الـ key «visits»، وتُرجعه كـ number بدءًا من «1». ثم اكتب function اسمها «forget» تحذف هذا الـ key.',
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
      c(
        'first',
        'The first «visit()» returns «1»',
        'أول استخدام لـ «visit()» يُرجع «1»',
        {
          kind: 'js-call',
          name: 'visit',
          args: [],
          expect: 1,
        },
      ),
      c(
        'second',
        'The next «visit()» returns «2»',
        'ثاني استخدام لـ «visit()» يُرجع «2»',
        { kind: 'js-call', name: 'visit', args: [], expect: 2 },
      ),
      c(
        'forget',
        'After «forget()» it starts from «1» again',
        'بعد «forget()» يبدأ العد من «1» مرة أخرى',
        { kind: 'js-call', name: 'forgetThenVisit', args: [], expect: 1 },
      ),
    ],
    '',
  ),
  // Group 19, lessons 115–122: Destructuring.
  a(
    83,
    'Take items out of an array: with one destructuring line, create «gold» from the first place, «bronze» from the third, and skip the second.',
    'استخدم الـ destructuring مع array: في سطر واحد، أنشئ «gold» من الـ item الأول، و«bronze» من الـ item الثالث، وتجاوز الثاني.',
    lines('const places = ["Mona", "Ali", "Omar"];', write),
    [value('gold', 'Mona'), value('bronze', 'Omar')],
  ),
  a(
    84,
    'Go deeper and be ready for missing items: from «data», create «first», «second» (inside the inner array) and «third», which has the default value «"None"».',
    'استخدم الـ destructuring مع nested array: من «data» أنشئ «first»، و«second» من الـ array الداخلية، و«third» مع default value هي «"None"».',
    lines('const data = ["A", ["B"]];', write),
    [value('first', 'A'), value('second', 'B'), value('third', 'None')],
  ),
  a(
    85,
    'Swap two variables with destructuring, without a third variable.',
    'بدّل قيمتي الـ variables «left» و«right» باستخدام الـ destructuring، دون إنشاء variable ثالث.',
    lines('let left = "tea";', 'let right = "coffee";', write),
    [value('left', 'coffee'), value('right', 'tea')],
  ),
  a(
    86,
    'Take properties out of an object: create «title» from «title», «cost» from «price» (a new name), and «stock» with the default value «0».',
    'استخدم الـ destructuring مع object: أنشئ «title» من الـ property «title»، و«cost» من الـ property «price»، أي باسم جديد، و«stock» مع default value هي «0».',
    lines('const book = { title: "Clean Code", price: 300 };', write),
    [value('title', 'Clean Code'), value('cost', 300), value('stock', 0)],
  ),
  a(
    87,
    'Destructure in the parameters: «describe» takes a user object and returns a string like «Mona lives in Cairo». The city is inside «address».',
    'استخدم الـ destructuring في الـ parameters: اكتب function اسمها «describe» تستقبل object فيه بيانات مستخدم، وتُرجع string مثل «Mona lives in Cairo». ستجد المدينة داخل «address».',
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
    'تحدي الـ destructuring: من «order» أنشئ «customer»، و«firstItem»، وهو أول item في «items»، و«others»، وهي array فيها باقي الـ items.',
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
    'استخدم «Set» لحذف القيم المكررة: اكتب function اسمها «unique» تستقبل array، وتُرجع array فيها كل قيمة مرة واحدة فقط، بالترتيب نفسه.',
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
    'استخدم «Set» مع «has()»: اكتب function اسمها «shared» تستقبل اثنتين من الـ arrays، وتُرجع القيم الموجودة في الأولى وموجودة أيضًا في الثانية.',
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
    'استخدم «Map» لعدّ الحروف: اكتب function اسمها «countLetters» تستقبل كلمة، وتُرجع array فيها لكل حرف array أخرى فيها الحرف وعدد مرات ظهوره، مثل «["h", 1]»، بترتيب ظهور الحروف.',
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
    'Keep keys of any type: put these three pairs in a «Map» called «codes»: the number «1» with «"number"», the string «"1"» with «"text"», and «true» with «"boolean"». Then «lookUp» returns the value of a key, or «"No key"».',
    'استخدم keys من أنواع مختلفة: أنشئ «Map» اسمه «codes» فيه ثلاث قيم: الـ number «1» قيمته «"number"»، والـ string «"1"» قيمتها «"text"»، و«true» قيمتها «"boolean"». ثم اكتب function اسمها «lookUp» تُرجع قيمة الـ key، أو «"No key"» إذا لم يكن موجودًا.',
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
    'استخدم «every()» و«some()»: اكتب function اسمها «allPassed» تُرجع «true» إذا كانت كل الدرجات «50» أو أكثر. ثم اكتب function اسمها «anyPerfect» تُرجع «true» إذا كانت درجة واحدة على الأقل تساوي «100».',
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
    'Map and Set challenge with spread: «topScore» takes two arrays of scores and returns the highest one in both, and «lettersOf» returns the letters of a word with no repeats, sorted. Use the spread syntax («...»).',
    'تحدي «Map» و«Set» مع الـ spread operator («...»): اكتب function اسمها «topScore» تستقبل اثنتين من الـ arrays فيهما درجات، وتُرجع أعلى درجة. ثم اكتب function اسمها «lettersOf» تستقبل كلمة، وتُرجع array فيها حروفها مرتبة وبدون تكرار.',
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
    'Find with a regular expression: «numbersIn» takes a string and returns an array of all the numbers written in it, each one as a string. With no numbers it returns an empty array.',
    'استخدم regular expression للبحث: اكتب function اسمها «numbersIn» تستقبل string، وتُرجع array فيها كل الأرقام الموجودة في النص، كل رقم كـ string. إذا لم يوجد أي رقم، تُرجع array فارغة.',
    lines(write),
    [
      call('two', 'numbersIn', ['12 eggs and 5 apples'], ['12', '5']),
      call('none', 'numbersIn', ['no numbers'], []),
    ],
  ),
  a(
    96,
    'Use modifiers: «countWord» takes a string and returns how many times the word «js» is in it, with small or capital letters.',
    'استخدم الـ modifiers مع الـ regular expression: اكتب function اسمها «countWord» تستقبل string، وتُرجع عدد مرات ظهور كلمة «js» فيها، سواء كانت بحروف كبيرة أو صغيرة.',
    lines(write),
    [
      call('three', 'countWord', ['JS is fun. js and Js.'], 3),
      call('none', 'countWord', ['Only CSS here'], 0),
    ],
  ),
  a(
    97,
    'Use ranges: «isName» returns «true» only when the whole string is English letters, small or capital, and at least two of them.',
    'استخدم الـ ranges مع الـ regular expression: اكتب function اسمها «isName» تُرجع «true» فقط إذا كان النص كله حروفًا إنجليزية، كبيرة أو صغيرة، وعددها اثنان أو أكثر.',
    lines(write),
    [
      call('good', 'isName', ['Mona'], true),
      call('digit', 'isName', ['Mona1'], false),
      call('short', 'isName', ['M'], false),
    ],
  ),
  a(
    98,
    'Use quantifiers: «isMobile» returns «true» only for a string of exactly 11 digits that starts with «01».',
    'استخدم الـ quantifiers مع الـ regular expression: اكتب function اسمها «isMobile» تُرجع «true» فقط إذا كان النص 11 رقمًا بالضبط ويبدأ بـ «01».',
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
    'استخدم «replace()» مع regular expression: اكتب function اسمها «hideDigits» تضع «#» مكان كل رقم. ثم اكتب function اسمها «tidy» تحوّل المسافات المتتالية إلى مسافة واحدة.',
    lines(write),
    [
      call('digits', 'hideDigits', ['room 42'], 'room ##'),
      call('tidy', 'tidy', ['too   many    spaces'], 'too many spaces'),
    ],
  ),
  a(
    100,
    'Regular expression challenge: «isEmail» accepts letters, digits, dots, dashes and underscores, then «@», then a domain like «mail.com» or «mail.co.uk».',
    'تحدي الـ regular expressions: اكتب function اسمها «isEmail» تُرجع «true» إذا كان الـ email صحيحًا. يبدأ الـ email بحروف أو أرقام أو أيّ من الرموز «.» و«-» و«_»، ثم «@»، ثم domain مثل «mail.com» أو «mail.co.uk».',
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
    'اكتب أول class لك: اكتب class اسمه «Student» يستقبل الـ constructor الخاص به «name» و«age»، ويحفظهما كـ properties في الـ object.',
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
    'Add methods: «Account» starts with an «owner» and a «balance». «deposit(amount)» adds to the balance, and «summary()» returns a string like «Mona has 150».',
    'أضف methods إلى class: اكتب class اسمه «Account» يستقبل «owner» و«balance». الـ method «deposit(amount)» تضيف المبلغ إلى «balance»، والـ method «summary()» تُرجع string مثل «Mona has 150».',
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
    'Keep something on the class itself: «Ticket» counts its tickets in a static property «sold», which goes up by one for every new ticket. «Ticket.report()», a static method, returns a string like «2 sold».',
    'استخدم «static»: في الـ class «Ticket»، أنشئ static property اسمها «sold» تزيد «1» مع كل object جديد. ثم أضف static method اسمها «report()» تُرجع string مثل «2 sold».',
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
    'استخدم الـ inheritance: اكتب class اسمه «Animal» له الـ property «name»، والـ method «speak()» التي تُرجع «<name> makes a sound». ثم اكتب class اسمه «Dog» يرث من «Animal» باستخدام «extends»، واجعل «speak()» فيه تُرجع «<name> barks». ضع اسم الحيوان مكان «<name>».',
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
    'استخدم private field («#»): اكتب class اسمه «Safe» يحفظ الـ code في private field، حتى لا يمكن قراءته من خارج الـ class. الـ method «open(code)» تُرجع «"Opened"» إذا كان الـ code صحيحًا، و«"Wrong code"» إذا كان خطأ.',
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
    'Read a date: «partsOf» takes a date string and returns an array with its year, its month (January is «1») and its day of the month.',
    'استخدم الـ Date object: اكتب function اسمها «partsOf» تستقبل string فيها تاريخ، وتُرجع array فيها السنة ثم الشهر ثم اليوم. يجب أن يكون رقم شهر يناير «1» وليس «0».',
    lines(write),
    [
      call('march', 'partsOf', ['2027-03-05T12:00:00'], [2027, 3, 5]),
      call('december', 'partsOf', ['2026-12-31T12:00:00'], [2026, 12, 31]),
    ],
  ),
  a(
    107,
    'Change a date: «addDays» takes a date string and a number of days, and returns the new day of the month. The date object moves to the next month by itself.',
    'غيّر تاريخًا: اكتب function اسمها «addDays» تستقبل string فيها تاريخ وعدد أيام، وتُرجع رقم اليوم الجديد في الشهر. الـ Date object ينتقل إلى الشهر التالي تلقائيًا.',
    lines(write),
    [
      call('same-month', 'addDays', ['2027-01-10T12:00:00', 5], 15),
      call('next-month', 'addDays', ['2027-01-30T12:00:00', 3], 2),
    ],
  ),
  a(
    108,
    'Format a date: «formatDate» takes a date string and returns it as day, month and year, like «05/03/2027», with two digits for the day and the month.',
    'نسّق التاريخ: اكتب function اسمها «formatDate» تستقبل string فيها تاريخ، وتُرجعه بالترتيب: اليوم ثم الشهر ثم السنة، مثل «05/03/2027». اكتب اليوم والشهر من رقمين دائمًا.',
    lines(write),
    [
      call('zeros', 'formatDate', ['2027-03-05T12:00:00'], '05/03/2027'),
      call('no-zeros', 'formatDate', ['2027-11-25T12:00:00'], '25/11/2027'),
    ],
  ),
  a(
    109,
    'Measure time: «daysBetween» takes two date strings and returns the number of days from the first to the second. A date minus a date gives milliseconds.',
    'احسب الفرق بين تاريخين: اكتب function اسمها «daysBetween» تستقبل اثنتين من الـ strings، في كل منهما تاريخ، وتُرجع عدد الأيام من التاريخ الأول إلى الثاني. عندما تطرح Date object من آخر، تكون النتيجة بالـ milliseconds.',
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
    'اكتب generator function اسمها «countTo» تستخدم «yield» لتعطي الأرقام من «1» إلى «max»، رقمًا في كل مرة.',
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
    'استخدم «yield*» لتشغيل generator من داخل generator آخر: اكتب «letters» الذي يعطي «"a"» ثم «"b"»، و«digits» الذي يعطي «1» ثم «2». ثم اكتب «everything» الذي يعطي كل قيم «letters»، ثم كل قيم «digits»، ثم «"end"».',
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
    'اكتب generator لا ينتهي: اكتب generator اسمه «evens» يعطي الأرقام الزوجية بدءًا من «2» بلا نهاية. ثم اكتب function اسمها «firstEvens» تستقبل عددًا، وتُرجع array فيها هذا العدد من أول الأرقام الزوجية.',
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
    'فكرة الـ modules هي أن تشارك ما يحتاجه الآخرون فقط: اكتب function اسمها «createCart» تُرجع object فيه methods اثنتان فقط: «add(price)» و«total()». اترك الـ array التي فيها الأسعار داخل الـ function. هنا ملف script واحد فقط، لذلك لن تستخدم «import» أو «export».',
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
    'Read JSON: «cityOf» takes a JSON string about a user and returns the city inside «address». For a string that is not JSON it returns «"Bad data"».',
    'اقرأ JSON: اكتب function اسمها «cityOf» تستقبل string بصيغة JSON فيها بيانات مستخدم، وتُرجع المدينة الموجودة داخل «address». إذا لم تكن الـ string بصيغة JSON صحيحة، أرجِع «"Bad data"».',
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
    'Write JSON: «publicProfile» takes a user object and returns a JSON string with only its «name» and «age», in this order. The password must not be in it.',
    'حوّل object إلى JSON: اكتب function اسمها «publicProfile» تستقبل object فيه بيانات مستخدم، وتُرجع JSON string فيها «name» ثم «age» فقط، بهذا الترتيب. لا تضع الـ password فيها.',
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
    'أرسل request باستخدام «XMLHttpRequest»: اطلب الملف «articles.json»، وعندما تصل الـ response، اطبع الـ title الخاص بكل article. أثناء الفحص، في الملف ثلاثة articles، لكل منها «id» و«title» و«author» و«likes».',
    lines(write),
    [logs('Learn HTML', 'Learn CSS', 'Learn JavaScript')],
    '',
  ),
  a(
    117,
    'Loop on data and show it: get «articles.json» with a request, then add a «div» with the class «article» to the page for every article, with its title in an «h2» and its author in a «p».',
    'اعرض بيانات من request في الصفحة: اطلب الملف «articles.json»، ثم استخدم loop لإضافة «div» لكل article، له الـ class «article»، وبداخله الـ title في «h2» والـ author في «p».',
    lines(write),
    [
      page(
        'count',
        'div.article',
        { count: 3 },
        'The page has three «.article» elements',
        'في الصفحة ثلاثة elements من نوع «.article»',
      ),
      page(
        'title',
        'h2@1',
        { text: 'Learn HTML' },
        'The first title is «Learn HTML»',
        'نص أول «h2» هو «Learn HTML»',
      ),
      page(
        'author',
        'p@3',
        { text: 'Hana' },
        'The last author is «Hana»',
        'نص آخر «p» هو «Hana»',
      ),
    ],
    '',
  ),
  // Group 25, lessons 179–188: Promises.
  a(
    118,
    'Make a promise: «checkStock» takes a count and returns a promise. When the count is more than «0» it resolves with «"Ready"»; otherwise it is rejected with an error.',
    'أنشئ promise: اكتب function اسمها «checkStock» تستقبل عددًا وتُرجع promise. إذا كان العدد أكبر من «0»، يعمل الـ promise «resolve» بالقيمة «"Ready"». وإذا لم يكن كذلك، يعمل «reject» مع error.',
    lines(write),
    [
      resolves('ready', 'checkStock', [3], 'Ready'),
      c(
        'rejected',
        'The promise of «checkStock(0)» is rejected',
        'الـ promise من «checkStock(0)» يعمل «reject»',
        { kind: 'js-rejects', name: 'checkStock', args: [0] },
      ),
      uses('Promise', 'async'),
    ],
  ),
  a(
    119,
    'Wait for data with «async» and «await»: «titlesFrom» takes a file name, gets it with «fetch()» and returns the titles of its articles. When the request fails it returns an empty array, using «try» and «catch». In this check only «articles.json» exists.',
    'استخدم «async» و«await»: اكتب function اسمها «titlesFrom» تستقبل اسم ملف، وتطلبه باستخدام «fetch()»، وتُرجع array فيها الـ title الخاص بكل article. استخدم «try» و«catch» لتُرجع array فارغة إذا فشل الـ request. أثناء الفحص، الملف الوحيد الموجود هو «articles.json».',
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
