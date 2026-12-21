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

interface Props {
  txt: string;
  onClick?: () => void;
  className?: Signalize<string>;
}

export const Button = ({ txt, onClick, className }: Props) =>
  button$({
    className: $$(() => `btn ${getValue$(className) ?? ''}`.trim()),
    txt,
    onclick: (e: Event) => {
      e.preventDefault();
      onClick?.();
    },
  });
```

In this example:

- The `Button` component is defined, accepting props such as text (`txt`), an optional click event handler (`onClick`), and a dynamic class name (`className`).
- The `className` is defined as a `Signalize<string>`, indicating that it can be a `ReadonlySignal<string>` or a plain `string`.
- Inside the `Button` component, the `button$` function from `@control.ts/signals` is used to create a button element wrapping `BaseComponent<HTMLButtonElement>`.
- The `className` for the button is computed dynamically using `$$`, a computed signal that combines the `'btn'` class with any additional classes provided through the `className` prop.
- `getValue$` retrieves the current value from either a signal or a plain value.

## Bundle Size

All element and component factories are tree-shakable, so you only pay for the layer you import. Measured consumer bundles (Vite production build, ES2020, minified + gzipped):

| Scenario                                                                                   | Minified | Gzipped |
| ------------------------------------------------------------------------------------------ | -------: | ------: |
| Plain `div()` (`@control.ts/min` or `@control.ts/min/element-tags`)                        |  1,088 B |   538 B |
| Menu with `mount()` (`@control.ts/min`)                                                    |  2,006 B |   951 B |
| Managed `div$()` (`BaseComponent`, `@control.ts/min`)                                      |  6,100 B | 2,218 B |
| Reactive `button$()` + `Signal` (`@control.ts/signals`, incl. `@preact/signals-core`)      | 12,644 B | 4,335 B |
| Route matcher `matchRoute()` (`@control.ts/router/matcher`)                                |    645 B |   397 B |
| Core `createRouter()` + `defineRoute()` (`@control.ts/router`)                             |  4,490 B | 1,946 B |
| Client hydration `hydrate()` (`@control.ts/ssr/client`)                                    | 11,680 B | 4,578 B |
| Island orchestrator `hydrateIslands()` (`@control.ts/ssr/client`)                          | 14,441 B | 5,563 B |
| Client hydration `hydrate()` + `replayQueuedEvents()` (`@control.ts/ssr/client`)           | 15,867 B | 5,990 B |
| Island orchestrator `hydrateIslands()` + `replayQueuedEvents()` (`@control.ts/ssr/client`) | 18,628 B | 6,904 B |

Reproduce these measurements and verify bundle budgets locally with:

```bash
pnpm run check:size
```

## Documentation

- [Getting Started Guide](./docs/getting-started.md) — choosing between plain DOM, `BaseComponent`, and Signals, plus widget embedding & cleanup
- [Compatibility & Lifecycle Contract](./docs/compatibility-and-lifecycle.md) — public import paths, tree ownership invariants, browser/Node support, and 0.x → 1.0 migration
- [Benchmarks & Bundle Size](./docs/benchmarks-and-size.md) — bundle budgets and microbenchmark methodology
- [`@control.ts/control`](./packages/control/README.md) — core `Control`, `BaseComponent`, `dom-props`, factory builders, and attachable DnD
- [`@control.ts/min`](./packages/min/README.md) — typed HTML and `BaseComponent` factories with zero reactivity dependencies
- [`@control.ts/signals`](./packages/signals/README.md) — Preact Signals bindings, reactive children, and `syncKeyedList`
- [`@control.ts/router`](./packages/router/README.md) — lightweight isomorphic client router, DOM outlet/link helpers, and optional Signals adapter

## License

control.ts is licensed under the MIT License.

## Contact

Have questions or need support? Feel free to reach out to us at [support](mailto:ikk.pott@gmail.com).

---
