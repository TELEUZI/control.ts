# control.ts - Control your code with ease

**control.ts** is a lightweight, tree-shakable TypeScript UI library for building web interfaces directly on top of standard DOM nodes. It is organized in three layers: the core abstractions and DOM helpers in `@control.ts/control`, typed HTML element and `BaseComponent` factories in `@control.ts/min`, and optional reactive Preact Signals bindings in `@control.ts/signals`.

## Features

- **Easy-to-Use API:** control.ts provides a familiar interface, with classes and functions named after HTML elements, making it simple to create and manipulate UI components.

- **Modular Design:** Each component is designed to be modular, allowing for easy customization and integration into existing projects.

- **TypeScript Support:** Built with TypeScript, control.ts offers type safety and enhanced code readability, making it a great choice for large-scale projects.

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

Using control.ts is straightforward. Here's a basic example of creating a menu with links:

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

## Preact Signals Integration

`control.ts` also seamlessly integrates with [Preact Signals](https://github.com/preactjs/signals) in `@control.ts/signals` standalone package, allowing for efficient handling of UI events and state management.

The provided TypeScript code snippet demonstrates the implementation of a button component using `control.ts` and signals. The component utilizes signals for dynamic behavior and styling, providing a reactive and modular approach to building UI elements.

```typescript
import type { Signalize } from '@control.ts/signals';
import { $$, button$, getValue$ } from '@control.ts/signals';

import styles from './button.module.scss';

interface Props {
  txt: string;
  onClick?: () => void;
  className?: Signalize<string>;
}

export const Button = ({ txt, onClick, className }: Props) =>
  button$({
    className: $$(() => `${styles.button} ${getValue$(className) || ''}`),
    txt,
    onclick: (e: Event) => {
      e.preventDefault();
      onClick?.();
    },
  });
```

In this example:

- The `Button` component is defined, accepting props such as text (`txt`), an optional click event handler (`onClick`), and a dynamic class name (`className`).
- The `className` is defined as a `Signalize<string>`, indicating that it can be a `Signal` with `string` value.
- Inside the `Button` component, the `button$` function from `control.ts` is used to create a button element. It is a wrapper of the `BaseComponent` with `button` tagName.
- The `className` for the button is computed dynamically using `$$`, a computed signal that combines styles from the css module with any additional classes provided through the className prop.
- The `getValue$` retrieves the current value from a signal or a non-signal input and ensures that the latest value is obtained.

## Bundle Size

All element and component factories are tree-shakable, so you only pay for the layer you import. Measured consumer bundles (Vite production build, ES2020, minified + gzipped):

| Scenario                                                                              | Minified | Gzipped |
| ------------------------------------------------------------------------------------- | -------: | ------: |
| Plain `div()` (`@control.ts/min` or `@control.ts/min/element-tags`)                   |  1,160 B |   552 B |
| Menu with `mount()` (`@control.ts/min`)                                               |  3,379 B | 1,364 B |
| Managed `div$()` (`BaseComponent`, `@control.ts/min`)                                 |  5,333 B | 1,901 B |
| Reactive `button$()` + `Signal` (`@control.ts/signals`, incl. `@preact/signals-core`) | 11,861 B | 3,988 B |

Reproduce these measurements and verify bundle budgets locally with:

```bash
pnpm run check:size
```

## License

control.ts is licensed under the MIT License.

## Contact

Have questions or need support? Feel free to reach out to us at [support](mailto:ikk.pott@gmail.com).

---
