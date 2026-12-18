# control.ts - Control your code with ease

**control.ts** is a lightweight (<1kb) and versatile UI library for building modern web applications with ease. With its intuitive syntax and powerful features, сontrol.ts simplifies the process of creating dynamic user interfaces.

## Features

- **Easy-to-Use API:** сontrol.ts provides a familiar interface, with classes and functions named after HTML elements, making it simple to create and manipulate UI components.

- **Modular Design:** Each component is designed to be modular, allowing for easy customization and integration into existing projects.

- **TypeScript Support:** Built with TypeScript, сontrol.ts offers type safety and enhanced code readability, making it a great choice for large-scale projects.

## Installation

To install control.ts, simply run:

```bash
npm install @control.ts/min

// or

pnpm add @control.ts/min

// or

yarn add @control.ts/min
```

## Getting Started

Using сontrol.ts is straightforward. Here's a basic example of creating a menu with links:

```typescript
import { nav, ul, li, a, mount } from '@control.ts/min';

const links = [
  { href: '/', text: 'Home' },
  { href: '/about', text: 'About' },
  { href: '/contact', text: 'Contact' },
];

const menu = nav(
  {
    className: 'nav-menu',
  },
  ul(
    { className: 'menu' },
    ...links.map((link) => li({ className: 'menu-item' }, a({ href: link.href, txt: link.text }))),
  ),
);

const app = document.getElementById('app');
mount(app!, menu);
```

### Managed trees

- `moveTo(parent, index?)` transfers a component and keeps its subscriptions. The index is the zero-based position in
  the destination's managed children after excluding the component being moved. Omit the index or pass one at or
  beyond the end to append. Negative, fractional, and non-finite indices throw `RangeError` before moving the node.
- `remove()` detaches the component and `parent.removeChild(child)` detaches a child owned by that parent. Both preserve
  subscriptions. If the child's node is already under another DOM parent, `removeChild` clears the old ownership and
  leaves the node where it is.
- `replaceWith(child)` transfers ownership of a managed replacement and detaches the old component. Use `destroy()`
  to remove a component and release its subscriptions and managed descendants.

Plain DOM nodes can appear among managed children. Indices count managed components only. Direct edits through
`.node` bypass ownership tracking. Use the component methods to keep the managed tree in sync with the DOM.

### Mounting and replacing a root

`mount(container, app)` uses the container for a single root and replaces its contents. When you pass a
`Control`, replacing it through `mount` calls its `destroy()` method, which releases its subscriptions and managed
children. Mounting the same instance again preserves it. To move a managed root to another container, pass the
instance to `mount` there.

An ordinary `HTMLElement` is mounted as a DOM node. Its caller owns any resources attached to it. Passing the node of
a mounted root or one of its managed children transfers that component to the destination container. Markup outside
the container is preserved.

If destruction throws, the replacement stays mounted and `mount` propagates the error. The caller can retry cleanup
through the previous component instance.

## License

сontrol.ts is licensed under the MIT License.

## Contact

Have questions or need support? Feel free to reach out to us at [support](mailto:ikk.pott@gmail.com).

---
