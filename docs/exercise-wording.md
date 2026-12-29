# Exercise wording

How we write the text of the on-platform exercises: the task, its check
criteria, and the messages the learner sees after a check. It applies to
every course and to the placement test.

## Rules

1. A technical term stays in English, in Arabic text too. Write "nested",
   not «متداخلة». The learner meets the English word in the lesson, in the
   editor and in the documentation.
2. The sentence around the term is simple, correct standard Arabic. Write
   what a teacher would say. Do not translate the English sentence word by
   word: read the task, then write it again in Arabic.
3. One spelling for each term, everywhere (see the glossary).
4. Say what to do, then which value or name to use. Prefer short sentences,
   and one verb for one step: اكتب، أضف، اجعل، استخدم، احذف، اطبع.
5. Everyday words stay in Arabic (see the second table).
6. Wording never changes what the exercise asks. Criterion ids, checks,
   starters and solutions are not part of the wording.

## Pictures in a placement question

The words of a picture are read by a screen reader. Say what is seen (which box
is where, which colour is on which side), in both languages, and never name the
CSS that made it: that would give the answer.

## Grammar of an English term in Arabic text

- Definite: "الـ" and a space before the term: «الـ element»، «الـ class».
- Indefinite: the bare term: «اكتب function»، «أنشئ array».
- With a preposition: «للـ element»، «بالـ class». Before a selector or
  another name with a symbol there is no "الـ": «لـ .box»، «خلفية .hero».
- Plural: the English plural: «الـ classes»، «الـ borders».
- A count: «اثنان على الأقل من الـ inputs»، «ثلاثة elements من نوع li».
- Masculine: element, tag, attribute, selector, class, id, comment, heading,
  string, number, variable, object, item, event, button, component, promise,
  container, box, error.
- Feminine: function, method, array, property, rule, loop, value, card, prop,
  animation, media query.

## Code inside the text

Put every piece of code (a tag name, a value, a class name, an expected
output) in the marks of the file: `«…»` in the HTML, JavaScript and React
files, `{…}` in the CSS file. English shows the code as it is. Arabic
isolates it, so `class="card"` keeps its order inside a right-to-left line.
The helpers are in `packages/shared/src/exercise-text.ts`.

## Terms that stay in English

| Area       | Terms                                                                                                                                                                                                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML       | tag, closing tag, element, attribute, nested, comment, heading, title, id, class, semantic elements, form, input, label, placeholder, checkbox, radio, button, icon, screen reader, ARIA                                                                                                                                                             |
| CSS        | selector, property, rule, box, margin, padding, border, outline, overflow, scroll, font, layout, card, badge, flex container, grid container, item, area, media query, responsive, mobile first, dark mode, inline style, inheritance, parent, child, sibling, animation, 3D                                                                         |
| JavaScript | variable, string, number, boolean, array, object, property, key, index, function, parameter, default value, rest parameter, return, scope, loop, operator, method, callback, class, constructor, private field, static, event, request, response, promise, resolve, reject, error, generator, module, destructuring, spread, regular expression, URL |
| React      | component, prop, state, effect, JSX, render, package, import, export default, app                                                                                                                                                                                                                                                                    |

## Words that stay in Arabic

| English          | Arabic        |
| ---------------- | ------------- |
| page             | صفحة          |
| paragraph        | فقرة          |
| text, word, line | نص، كلمة، سطر |
| link             | رابط          |
| image            | صورة          |
| list             | قائمة         |
| table            | جدول          |
| row, column      | صف، عمود      |
| background       | خلفية         |
| colour           | لون           |
| browser          | متصفح         |
| returns          | تُرجع          |
| takes            | تستقبل        |
| print            | اطبع          |
| click            | الضغط على     |
| during the check | أثناء الفحص   |
| at least         | على الأقل     |

## Words we stopped using

| Before              | Now                                 |
| ------------------- | ----------------------------------- |
| تاج، عنصر، خاصية    | tag, element, attribute or property |
| متداخل              | nested                              |
| صنف، أصناف          | class, classes                      |
| عنوان h1            | h1 or heading                       |
| دالة، مصفوفة، كائن  | function, array, object             |
| حلقة، شرط متداخل    | loop, nested if                     |
| مكوّن                | component                           |
| رمى خطأ             | ظهر error                           |
| حاوية، صندوق، بطاقة | container, box, card                |
| النقر               | الضغط على                           |
| هذا ليس رسوبًا       | لا يعني هذا أن حلك خطأ              |
