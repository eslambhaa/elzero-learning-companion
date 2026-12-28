// Reference solutions of the JavaScript on-platform exercises
// (js-assignments.ts in @elzero/shared). Test fixtures only: nothing in the
// app imports this file, so it is never shipped. Our own code for our own
// exercises. app/js-assignments.test.ts and
// e2e/exercises/js-assignments.spec.ts run each one through the real worker
// source: it meets every criterion of its assignment, and each starter
// misses at least one.
//
// A string replaces the starter's write-here line; `{ whole }` is the whole
// program, for the exercises that change the starter itself.
import { taskFor } from '@elzero/shared';

type Answer = string | string[] | { whole: string };
const key = (n: number) =>
  `javascript.assignment-${String(n).padStart(3, '0')}`;
const hint = '// Write your code here';

// Each write-here line of the starter takes one answer, in order.
function fill(n: number, answer: Answer): string {
  if (typeof answer === 'object' && 'whole' in answer) return answer.whole;
  const parts = taskFor(key(n))!.starter.script.split(hint);
  const answers = [answer].flat();
  if (parts.length !== answers.length + 1)
    throw new Error(`${key(n)}: ${parts.length - 1} places to fill`);
  return parts.map((part, i) => part + (answers[i] ?? '')).join('');
}

const answers: Record<number, Answer> = {
  1: 'console.log(10);\nconsole.log(20);',
  2: { whole: 'function sum(a, b) {\n  return a + b;\n}' },
  3: {
    whole: `function checkAge(age) {
  if (typeof age !== "number") throw new Error("Age must be a number");
  // return "old answer";
  return age >= 18 ? "adult" : "child";
}`,
  },
  4: 'document.write("<h1>Hello JavaScript</h1>");\ndocument.write("<p>My first page</p>");',
  5: 'console.log("JavaScript");\nconsole.log(2027);\nconsole.log([1, 2, 3]);',
  6: 'document.getElementById("title").innerHTML = "Changed by JavaScript";',
  7: `console.log(typeof "Sara");
console.log(typeof 25);
console.log(typeof true);
console.log(typeof [1, 2]);
console.log(typeof undefined);
console.log(typeof null);`,
  8: 'const country = "Egypt";\nlet age = 20;\nage = 21;',
  9: `console.log("She said: \\"I'm learning\\"");\nconsole.log("One\\nTwo");`,
  10: 'const message = `${student} finished ${done} of ${all} lessons`;',
  11: 'console.log(a + b);\nconsole.log(a - b);\nconsole.log(a * b);\nconsole.log(a % b);',
  12: 'const total = +price + 50;\nconst discount = -price;',
  13: `const joined = "10" + 5;
const difference = "10" - 5;
const counted = true + 1;
console.log(typeof joined);
console.log(typeof difference);`,
  14: `points += 5;
console.log(points);
points *= 2;
console.log(points);
points -= 4;
console.log(points);
points /= 2;
console.log(points);`,
  15: 'console.log(1_000_000);\nconsole.log(1e6);\nconsole.log(10 ** 6);',
  16: 'const whole = parseInt(width);\nconst exact = parseFloat(width);\nconst short = pi.toFixed(1);',
  17: 'console.log(Number.isInteger(10.5));\nconsole.log(Number.isInteger(10));\nconsole.log(Number.isNaN("text" * 2));',
  18: 'const near = Math.round(score);\nconst up = Math.ceil(score);\nconst down = Math.floor(score);',
  19: 'const highest = Math.max(12, 45, 7, 30);\nconst lowest = Math.min(12, 45, 7, 30);\nconst range = highest - lowest;',
  20: 'const square = Math.pow(5, 2);\nconst root = Math.sqrt(81);\nconst cut = Math.trunc(-9.7);\nconst positive = Math.abs(-15);',
  21: 'const total = parseInt(price) * Number(quantity);',
  22: `const clean = text.trim();
const size = clean.length;
const loud = clean.toUpperCase();
const word = clean.slice(2, 6);`,
  23: `const title = animal[0].toUpperCase() + animal.slice(1);
const list = skills.split(",");
const knowsCss = skills.includes("css");`,
  24: 'console.log(number == text);\nconsole.log(number === text);\nconsole.log(number != text);\nconsole.log(number !== text);',
  25: 'const canEnter = age >= 18 && hasTicket;\nconst canRelax = isHoliday || workDone;',
  26: 'const isInRange = score > 50 && score <= 100;\nconst isOpen = !isClosed;',
  27: 'if (score >= 85) return "Excellent";\n  else if (score >= 50) return "Pass";\n  else return "Fail";',
  28: `if (age < 12) {
    return 0;
  } else {
    if (isStudent) return 50;
    return 100;
  }`,
  29: 'return number > 0 ? "positive" : number < 0 ? "negative" : "zero";',
  30: ['return price ?? 100;', 'return name || "Guest";'],
  31: `switch (day) {
    case "Friday":
    case "Saturday":
      return "Weekend";
    case "Sunday":
    case "Monday":
    case "Tuesday":
    case "Wednesday":
    case "Thursday":
      return "Workday";
    default:
      return "Unknown day";
  }`,
  32: 'const friends = ["Ali", "Mona", "Omar"];\nfriends[1] = "Hana";\nconsole.log(friends.length);',
  33: 'numbers.unshift(1);\nnumbers.push(5, 6);\nconst last = numbers.pop();',
  34: 'const place = colors.indexOf("red");\nconst lastPlace = colors.lastIndexOf("red");\nconst hasPink = colors.includes("pink");',
  35: 'names.sort();\nconsole.log(names[0]);\nnames.reverse();',
  36: 'const middle = letters.slice(1, 4);\nletters.splice(1, 2, "x");',
  37: 'const track = first.concat(second);\nconst sentence = track.join(" > ");',
  38: 'for (let i = 1; i <= 5; i++) {\n  console.log(i);\n}',
  39: 'for (let i = 0; i < names.length; i++) {\n  console.log(`${i + 1}: ${names[i]}`);\n}',
  40: `for (let i = 0; i < sizes.length; i++) {
  for (let j = 0; j < colors.length; j++) {
    console.log(sizes[i] + " - " + colors[j]);
  }
}`,
  41: `for (let i = 1; i <= 10; i++) {
  if (i === 8) break;
  if (i % 3 === 0) continue;
  console.log(i);
}`,
  42: 'for (let i = 0; i < numbers.length; i++) {\n  if (numbers[i] % 2 === 0) total += numbers[i];\n}',
  43: 'for (let i = 20; i >= 0; i -= 5) console.log(i);',
  44: `for (let i = 0; i < products.length; i++) {
  document.write(\`<div class="product">\${products[i]}</div>\`);
}`,
  45: 'while (counter > 0) {\n  console.log(counter);\n  counter--;\n}\nconsole.log("Go!");',
  46: 'function sayHello(name) {\n  return `Hello, ${name}`;\n}',
  47: `function sumRange(start, end) {
  let sum = 0;
  for (let i = start; i <= end; i++) sum += i;
  return sum;
}`,
  48: 'function canVote(age) {\n  if (typeof age !== "number") return "Invalid age";\n  return age >= 18;\n}',
  49: 'function orderText(item = "Coffee", count = 1) {\n  return `${count} x ${item}`;\n}',
  50: `function sumAll(...numbers) {
  let sum = 0;
  for (let i = 0; i < numbers.length; i++) sum += numbers[i];
  return sum;
}`,
  51: `function countTypes(...values) {
  const counts = { strings: 0, numbers: 0, booleans: 0 };
  for (const value of values) {
    if (typeof value === "string") counts.strings++;
    else if (typeof value === "number") counts.numbers++;
    else if (typeof value === "boolean") counts.booleans++;
  }
  return counts;
}`,
  52: 'const double = function (number) {\n  return number * 2;\n};\nconst result = double(21);',
  53: `function fullName(first, last) {
  function tidy(name) {
    return name[0].toUpperCase() + name.slice(1).toLowerCase();
  }
  return tidy(first) + " " + tidy(last);
}`,
  54: 'const square = (n) => n * n;\nconst longer = (one, two) => (two.length > one.length ? two : one);',
  55: 'function makeCounter() {\n  let count = 0;\n  return () => ++count;\n}',
  56: 'function withTax(prices) {\n  return prices.map((price) => price + 10);\n}',
  57: 'const initials = (names) => names.map((name) => name[0].toUpperCase());',
  58: 'const longWords = (words, size) => words.filter((word) => word.length > size);',
  59: `const totalOf = (numbers) => numbers.reduce((sum, n) => sum + n, 0);
const longestOf = (words) =>
  words.reduce((best, word) => (word.length > best.length ? word : best));`,
  60: `const sumOfEvenSquares = (numbers) =>
  numbers
    .filter((n) => n % 2 === 0)
    .map((n) => n * n)
    .reduce((sum, n) => sum + n, 0);`,
  61: 'const user = { name: "Mona", age: 25, skills: ["HTML", "CSS"] };\nconsole.log(user.skills[1]);',
  62: 'function read(object, property) {\n  return property in object ? object[property] : "Not found";\n}',
  63: 'total() {\n    return this.price * this.count;\n  },',
  64: 'return Object.assign({}, defaults, options);',
  65: 'document.getElementById("title").textContent = "My tasks";\ndocument.querySelector(".item").textContent = "Wake up";',
  66: 'document.querySelector(".box").innerHTML = "<b>Bold</b>";\ndocument.querySelector("a").setAttribute("href", "https://example.com");',
  67: `document.querySelectorAll("img").forEach((image) => {
  if (!image.hasAttribute("alt")) image.setAttribute("alt", "No description");
});`,
  68: `const button = document.createElement("button");
button.className = "save";
button.append("Save");
document.querySelector(".box").appendChild(button);`,
  69: `const card = document.createElement("div");
card.className = "card";
const title = document.createElement("h3");
title.appendChild(document.createTextNode(product.title));
const text = document.createElement("p");
text.textContent = product.text;
card.appendChild(title);
card.appendChild(text);
document.body.appendChild(card);`,
  70: 'const list = document.querySelector(".list");\nlist.lastElementChild.remove();\nlist.children[0].textContent = "First";',
  71: `const count = document.querySelector(".count");
document.querySelector("button").onclick = function () {
  count.textContent = Number(count.textContent) + 1;
};`,
  72: `document.forms[0].onsubmit = function (event) {
  event.preventDefault();
  const name = document.querySelector("input").value;
  document.querySelector(".message").textContent =
    name === "" ? "Name is required" : "Sent";
};`,
  73: `const input = document.querySelector("input");
const status = document.querySelector(".status");
input.onfocus = () => (status.textContent = "Typing…");
input.addEventListener("blur", () => {
  status.textContent = "Saved";
});`,
  74: `document.querySelector(".note").style.color = "red";
document.querySelector(".card").addEventListener("click", function () {
  this.classList.toggle("active");
});`,
  75: `document.querySelectorAll("button").forEach((button) => {
  button.addEventListener("click", () => button.parentElement.remove());
});`,
  76: 'const name = prompt("What is your name?");\ndocument.querySelector(".hello").textContent = `Hello, ${name}`;',
  77: 'console.log("Start");\nsetTimeout(() => console.log("Two seconds later"), 2000);\nconsole.log("End");',
  78: `const counter = document.querySelector(".counter");
const timer = setInterval(() => {
  counter.textContent -= 1;
  if (counter.textContent === "0") {
    clearInterval(timer);
    document.querySelector(".message").textContent = "Done";
  }
}, 1000);`,
  79: 'console.log(location.hostname);\nconsole.log(location.pathname);\nconsole.log(location.hash);',
  80: `const up = document.querySelector(".up");
window.onscroll = function () {
  up.style.display = window.scrollY >= 600 ? "block" : "none";
};
up.onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });`,
  81: `document.querySelector(".save").onclick = function () {
  localStorage.setItem("name", document.querySelector("input").value);
  document.querySelector(".saved").textContent = localStorage.getItem("name");
};`,
  82: `function visit() {
  const visits = Number(localStorage.getItem("visits")) + 1;
  localStorage.setItem("visits", visits);
  return visits;
}
function forget() {
  localStorage.removeItem("visits");
}`,
  83: 'const [gold, , bronze] = places;',
  84: 'const [first, [second], third = "None"] = data;',
  85: '[left, right] = [right, left];',
  86: 'const { title, price: cost, stock = 0 } = book;',
  87: 'function describe({ name, address: { city } }) {\n  return `${name} lives in ${city}`;\n}',
  88: 'const { customer, items: [firstItem, ...others] } = order;',
  89: 'const unique = (items) => [...new Set(items)];',
  90: `function shared(one, two) {
  const other = new Set(two);
  return one.filter((item) => other.has(item));
}`,
  91: `function countLetters(word) {
  const counts = new Map();
  for (const letter of word) counts.set(letter, (counts.get(letter) || 0) + 1);
  return Array.from(counts);
}`,
  92: `const codes = new Map([
  [1, "number"],
  ["1", "text"],
  [true, "boolean"],
]);
const lookUp = (key) => (codes.has(key) ? codes.get(key) : "No key");`,
  93: 'const allPassed = (scores) => scores.every((s) => s >= 50);\nconst anyPerfect = (scores) => scores.some((s) => s === 100);',
  94: 'const topScore = (one, two) => Math.max(...one, ...two);\nconst lettersOf = (word) => [...new Set(word)].sort();',
  95: 'const numbersIn = (text) => text.match(/\\d+/g) || [];',
  96: 'const countWord = (text) => (text.match(/js/gi) || []).length;',
  97: 'const isName = (text) => /^[a-z]{2,}$/i.test(text);',
  98: 'const isMobile = (text) => /^01\\d{9}$/.test(text);',
  99: 'const hideDigits = (text) => text.replace(/\\d/g, "#");\nconst tidy = (text) => text.replace(/ +/g, " ");',
  100: 'const isEmail = (text) => /^[\\w.-]+@[a-z\\d-]+(\\.[a-z]{2,})+$/i.test(text);',
  101: `class Student {
  constructor(name, age) {
    this.name = name;
    this.age = age;
  }
}`,
  102: `class Account {
  constructor(owner, balance) {
    this.owner = owner;
    this.balance = balance;
  }
  deposit(amount) {
    this.balance += amount;
  }
  summary() {
    return \`\${this.owner} has \${this.balance}\`;
  }
}`,
  103: `class Ticket {
  static sold = 0;
  constructor() {
    Ticket.sold++;
  }
  static report() {
    return \`\${this.sold} sold\`;
  }
}`,
  104: `class Animal {
  constructor(name) {
    this.name = name;
  }
  speak() {
    return this.name + " makes a sound";
  }
}
class Dog extends Animal {
  speak() {
    return this.name + " barks";
  }
}`,
  105: `class Safe {
  #code;
  constructor(code) {
    this.#code = code;
  }
  open(code) {
    return code === this.#code ? "Opened" : "Wrong code";
  }
}`,
  106: `function partsOf(text) {
  const date = new Date(text);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()];
}`,
  107: `function addDays(text, days) {
  const date = new Date(text);
  date.setDate(date.getDate() + days);
  return date.getDate();
}`,
  108: `function formatDate(text) {
  const date = new Date(text);
  const two = (n) => String(n).padStart(2, "0");
  return \`\${two(date.getDate())}/\${two(date.getMonth() + 1)}/\${date.getFullYear()}\`;
}`,
  109: 'const daysBetween = (one, two) => (new Date(two) - new Date(one)) / 86400000;',
  110: 'function* countTo(max) {\n  for (let i = 1; i <= max; i++) yield i;\n}',
  111: `function* letters() {
  yield "a";
  yield "b";
}
function* digits() {
  yield 1;
  yield 2;
}
function* everything() {
  yield* letters();
  yield* digits();
  yield "end";
}`,
  112: `function* evens() {
  let n = 2;
  while (true) {
    yield n;
    n += 2;
  }
}
function firstEvens(count) {
  const source = evens();
  const list = [];
  while (list.length < count) list.push(source.next().value);
  return list;
}`,
  113: `function createCart() {
  const prices = [];
  return {
    add: (price) => prices.push(price),
    total: () => prices.reduce((sum, price) => sum + price, 0),
  };
}`,
  114: `function cityOf(text) {
  try {
    return JSON.parse(text).address.city;
  } catch (error) {
    return "Bad data";
  }
}`,
  115: 'const publicProfile = ({ name, age }) => JSON.stringify({ name, age });',
  116: `const request = new XMLHttpRequest();
request.onreadystatechange = function () {
  if (this.readyState === 4 && this.status === 200) {
    const articles = JSON.parse(this.responseText);
    for (let i = 0; i < articles.length; i++) console.log(articles[i].title);
  }
};
request.open("GET", "articles.json", true);
request.send();`,
  117: `const request = new XMLHttpRequest();
request.open("GET", "articles.json");
request.onload = () => {
  for (const article of JSON.parse(request.responseText)) {
    const div = document.createElement("div");
    div.className = "article";
    div.innerHTML = \`<h2>\${article.title}</h2><p>\${article.author}</p>\`;
    document.body.append(div);
  }
};
request.send();`,
  118: `function checkStock(count) {
  return new Promise((resolve, reject) => {
    if (count > 0) resolve("Ready");
    else reject(Error("Out of stock"));
  });
}`,
  119: `async function titlesFrom(file) {
  try {
    const response = await fetch(file);
    const articles = await response.json();
    return articles.map((article) => article.title);
  } catch (error) {
    return [];
  }
}`,
};

export const jsAssignmentSolutions: Record<string, string> = Object.fromEntries(
  Object.entries(answers).map(([n, answer]) => [
    key(Number(n)),
    fill(Number(n), answer),
  ]),
);
