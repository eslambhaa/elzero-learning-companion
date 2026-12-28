// Reference solutions of the HTML on-platform exercises (assignment-tasks.ts
// in @elzero/shared). Test fixtures only: nothing in the app imports this
// file, so it is never shipped. Our own code for our own exercises.
// apps/web/app/html-assignment-tasks.test.ts checks that each one meets
// every criterion of its assignment and that each starter misses one.
const doc = (
  body: string,
  head = '<title>Solution</title>',
  attrs = 'lang="en"',
) =>
  `<html ${attrs}>\n<head>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

export const htmlAssignmentSolutions: Record<string, string> = {
  'html.assignment-01': doc(
    '<h1>Hello, I am Sara</h1>\n<p>I am learning HTML, one lesson at a time.</p>',
    '<title>About me</title>',
  ),
  'html.assignment-02': doc(
    '<p>My favourite food is <b>koshari</b>.</p>\n<p>I eat it every Friday.</p>',
    '<title>Food</title>',
  ),
  'html.assignment-03': doc(
    '<!-- The page heading -->\n<h1>My notes</h1>\n<!-- A short introduction -->\n<p>These are my notes.</p>',
  ),
  'html.assignment-04': doc(
    '<p>First paragraph: it stays.</p>\n<!-- <p>Second paragraph: hide me with a comment.</p> -->\n<p>Third paragraph: it stays.</p>',
  ),
  'html.assignment-05': doc(
    '<h1>Learning HTML</h1>\n<h2>Why</h2>\n<h3>For work</h3>\n<h2>How</h2>',
  ),
  'html.assignment-06': doc(
    '<h1>Level 1</h1><h2>Level 2</h2><h3>Level 3</h3><h4>Level 4</h4><h5>Level 5</h5><h6>Level 6</h6>',
  ),
  'html.assignment-07': doc(
    '<h2>My week</h2>\n<p>Monday was busy.</p>\n<p>Tuesday was calm.</p>\n<p>Wednesday was fun.</p>',
  ),
  'html.assignment-08': doc(
    '<p>مرحبًا، هذه صفحة عربية.</p>',
    '<title>صفحة عربية</title>',
    'lang="ar" dir="rtl"',
  ),
  'html.assignment-09': doc(
    '<p title="A short note about HTML">HTML gives a page its structure.</p>\n<p>CSS gives it style.</p>',
  ),
  'html.assignment-10': doc(
    '<p id="intro">Introduction</p>\n<p class="note">Note one</p>\n<p class="note">Note two</p>',
  ),
  'html.assignment-11': doc(
    '<h1>Greetings</h1>\n<p lang="fr">Bonjour tout le monde.</p>',
  ),
  'html.assignment-12': doc(
    '<p>This is <strong>important</strong>, this is <em>stressed</em> and this is <mark>highlighted</mark>.</p>',
  ),
  'html.assignment-13': doc(
    '<a href="https://example.com" target="_blank">Example</a>\n<a href="#contact">Contact us</a>\n<h2 id="contact">Contact</h2>',
  ),
  'html.assignment-14': doc(
    '<img src="images/one.png" alt="A cat" width="200">\n<img src="images/two.png" alt="A dog">',
  ),
  'html.assignment-15': doc(
    [
      '<ul><li>Bread</li><li>Milk</li><li>Tea</li></ul>',
      '<ol><li>Boil water</li><li>Add tea</li><li>Wait</li></ol>',
      '<dl><dt>HTML</dt><dd>The structure of a page</dd></dl>',
    ].join('\n'),
  ),
  'html.assignment-16': doc(
    [
      '<table>',
      '<caption>My week</caption>',
      '<thead><tr><th>Day</th><th>Lesson</th><th>Time</th></tr></thead>',
      '<tbody>',
      '<tr><td>Sunday</td><td>HTML</td><td>1h</td></tr>',
      '<tr><td>Monday</td><td>CSS</td><td>2h</td></tr>',
      '</tbody>',
      '</table>',
    ].join('\n'),
  ),
  'html.assignment-17': doc(
    '<p>Part one,<br>on two lines with a <span>word</span>.</p>\n<hr>\n<p>Part two.</p>',
  ),
  'html.assignment-18': doc(
    '<div class="card">\n<h3>Omar</h3>\n<p>Omar builds websites.</p>\n</div>',
  ),
  'html.assignment-19': doc(
    '<header>Site</header>\n<nav><a href="#">Home</a> <a href="#">About</a></nav>\n<main><p>Content</p></main>\n<footer>Footer</footer>',
  ),
  'html.assignment-20': doc(
    '<div class="header">Header</div>\n<div class="content">Content</div>\n<div class="footer">Footer</div>',
  ),
  'html.assignment-21': doc(
    '<audio controls>\n<source src="talk.mp3" type="audio/mpeg">\n<source src="talk.ogg" type="audio/ogg">\n</audio>',
  ),
  'html.assignment-22': doc(
    '<video controls width="640">\n<source src="clip.mp4" type="video/mp4">\nYour browser cannot play this video.\n</video>',
  ),
  'html.assignment-23': doc(
    '<form>\n<label for="name">Name</label>\n<input type="text" id="name">\n<label for="email">Email</label>\n<input type="email" id="email">\n</form>',
  ),
  'html.assignment-24': doc(
    '<form>\n<input type="text" required placeholder="Your name">\n<input type="text" value="Egypt">\n</form>',
  ),
  'html.assignment-25': doc(
    '<form action="/signup" method="post">\n<input type="text" name="user">\n<input type="password" name="pass">\n</form>',
  ),
  'html.assignment-26': doc(
    '<form>\n<input type="hidden" name="id" value="7">\n<input type="color">\n<input type="range">\n<input type="number">\n<input type="reset">\n</form>',
  ),
  'html.assignment-27': doc(
    '<form>\n<input type="text" readonly value="Fixed">\n<input type="text" disabled>\n<input type="text" autofocus>\n</form>',
  ),
  'html.assignment-28': doc(
    '<form>\n<input type="radio" name="level" checked> Beginner\n<input type="radio" name="level"> Advanced\n<input type="checkbox" name="html"> HTML\n<input type="checkbox" name="css"> CSS\n</form>',
  ),
  'html.assignment-29': doc(
    '<form>\n<select><option>Good</option><option>OK</option><option>Bad</option></select>\n<textarea rows="4"></textarea>\n</form>',
  ),
  'html.assignment-30': doc(
    '<form>\n<input type="search" list="topics">\n<datalist id="topics"><option value="HTML"></option><option value="CSS"></option></datalist>\n<input type="url">\n<input type="time">\n</form>',
  ),
  'html.assignment-31': doc(
    '<nav aria-label="Main"><a href="#">Home</a></nav>\n<main><button aria-label="Close">x</button></main>',
  ),
  'html.assignment-32': doc(
    '<a href="#" aria-label="Home"><span aria-hidden="true">*</span></a>\n<div aria-live="polite"></div>',
  ),
};
