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

## Reactive children

Pass a Signal when the same component instance can appear again. Only the displayed branch appears in
`parent.children`. A hidden branch has no DOM parent, keeps its subscriptions so it can be reused, and is destroyed
with the parent that owns its slot. Moving a branch with component methods such as `append` or `appendTo` releases it
from the slot.

```typescript
import { $, div$ } from '@control.ts/signals';

const card = div$({ txt: 'Reusable card' });
const visibleCard = $<typeof card | null>(card);
const panel = div$({}, visibleCard);

visibleCard.value = null;
visibleCard.value = card;
```

Pass a function when each evaluation creates a fresh component. The function can read Signals and return a component
or `null`. The previous branch is destroyed when it is replaced or hidden. For a computed child that creates a
fresh component, pass its render function directly in place of wrapping it in `$$`.

```typescript
import { $, div$ } from '@control.ts/signals';

const page = $(1);
const content = div$({}, () => div$({ txt: `Page ${page.value}` }));
page.value = 2;
```

## License

сontrol.ts is licensed under the MIT License.

## Contact

Have questions or need support? Feel free to reach out to us at [support](mailto:ikk.pott@gmail.com).

---
