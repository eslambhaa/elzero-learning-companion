// Reference solutions of the Reactjs on-platform exercises
// (react-assignments.ts in @elzero/shared). Test fixtures only: nothing in
// the app imports this file, so it is never shipped. Our own code for our
// own exercises. app/react-assignments.test.ts and
// e2e/exercises/react-assignments.spec.ts run each one through the real
// React check: it meets every criterion, and each starter misses at least one.
export const reactAssignmentSolutions: Record<string, string> = {
  'reactjs.assignment-01': `export default function App() {
  return <h1>Hello React</h1>;
}
`,
  'reactjs.assignment-02': `import { Fragment } from 'react';

export default function App() {
  return (
    <Fragment>
      <h1>My packages</h1>
      <p>react and react-dom</p>
    </Fragment>
  );
}
`,
  'reactjs.assignment-03': `function App() {
  return (
    <main>
      <h1>My project</h1>
    </main>
  );
}

export default App;
`,
  'reactjs.assignment-04': `export default function App() {
  return (
    <>
      <h1>My first app</h1>
      <ul>
        <li>package.json</li>
        <li>index.html</li>
        <li>src/main.jsx</li>
      </ul>
    </>
  );
}
`,
  'reactjs.assignment-05': `function Greeting({ name }) {
  return <h1>Hello, {name}</h1>;
}
`,
  'reactjs.assignment-06': `function ItemList({ items }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
`,
  'reactjs.assignment-07': `const product = {
  name: 'Headphones',
  image: 'headphones.png',
  price: 500,
  discount: 50,
};

function ProductCard() {
  return (
    <div>
      <img src={product.image} alt={product.name} />
      <h2>{product.name}</h2>
      <p className="price">{product.price - product.discount} EGP</p>
    </div>
  );
}
`,
  'reactjs.assignment-08': `function Header() {
  return (
    <header>
      <h1>My shop</h1>
    </header>
  );
}

const Footer = () => (
  <footer>
    <p>Thank you</p>
  </footer>
);

export default function App() {
  return (
    <>
      <Header />
      <main>Welcome</main>
      <Footer />
    </>
  );
}
`,
};
