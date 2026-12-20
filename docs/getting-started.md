# Getting Started with control.ts

**control.ts** gives you three progressive layers on top of real DOM elements so you only pay for the abstractions your feature needs.

## Choosing Between Plain DOM, `BaseComponent`, and Signals

| Layer                       | Package / API                                    | Measured Gzipped Size | Choose When                                                                           |
| --------------------------- | ------------------------------------------------ | --------------------: | ------------------------------------------------------------------------------------- |
| **Plain DOM factories**     | `@control.ts/min` (`div()`, `a()`, `input()`)    |               `538 B` | Static markup, zero lifecycle or subscription tracking needed                         |
| **Managed `BaseComponent`** | `@control.ts/min` (`div$()`, `button$()`)        |             `2,202 B` | Managed parent/child ownership, `subscribe()` / `destroy()` cleanup, DnD              |
| **Reactive Signals**        | `@control.ts/signals` (`button$()` + `$` / `$$`) |             `4,326 B` | Fine-grained reactive text, styles, attributes, conditional branches, `syncKeyedList` |

## 1. Plain DOM Factories (`@control.ts/min`)

Plain element factories return native `HTMLElement` nodes with full TypeScript prop checking and zero wrapper overhead:

```typescript
import { a, li, nav, ul } from '@control.ts/min/element-tags';

const links = [
  { href: '/', text: 'Home' },
  { href: '/docs', text: 'Docs' },
];

const menu: HTMLElement = nav(
  { className: 'nav-menu', 'aria-label': 'Main navigation' },
  ul({ className: 'menu-list' }, ...links.map((item) => li({}, a({ href: item.href, txt: item.text })))),
);

document.body.append(menu);
```

## 2. Managed `BaseComponent` (`@control.ts/min`)

Component factories (`div$`, `button$`, etc.) return a `BaseComponent` that tracks child ownership and teardown subscriptions:

```typescript
import { button$, div$, mount } from '@control.ts/min';

const status = div$({ txt: 'Idle' });
const action = button$({
  type: 'button',
  txt: 'Trigger',
  onclick: () => {
    status.setTextContent('Triggered');
  },
});

const onResize = (): void => {
  status.setTextContent(`Width: ${window.innerWidth}`);
};
window.addEventListener('resize', onResize);

const card = div$({ className: 'card' }, status, action);
card.subscribe(() => {
  window.removeEventListener('resize', onResize);
});

const host = document.getElementById('app');
if (host) {
  mount(host, card);
}
```

## 3. Reactive Signals & `syncKeyedList` (`@control.ts/signals`)

Use `$` (writable signal), `$$` (computed signal), and `syncKeyedList` for fine-grained DOM updates without virtual DOM diffing:

```typescript
import { $, $$, button$, div$, li$, span$, syncKeyedList, ul$ } from '@control.ts/signals';

interface Todo {
  id: number;
  label: string;
}

const todos = $<Todo[]>([
  { id: 1, label: 'Read docs' },
  { id: 2, label: 'Ship release' },
]);
let nextId = 3;

const list = ul$({});
syncKeyedList(list, {
  items: todos,
  key: (item) => item.id,
  render: (item) => li$({}, span$({ txt: item.label })),
});

const app = div$(
  {},
  span$({ txt: $$(() => `Items: ${todos.value.length}`) }),
  button$({
    type: 'button',
    txt: 'Add item',
    onclick: () => {
      const id = nextId++;
      todos.value = [...todos.value, { id, label: `Task #${id}` }];
    },
  }),
  list,
);

document.body.append(app.node);
```

## Embed, Update, and Destroy a Widget Without Losing Neighboring Host Nodes

When embedding a **control.ts** widget inside an existing page, mount it into a dedicated slot element. Calling `destroy()` releases all widget subscriptions and removes only the widget node—neighboring host DOM nodes remain intact:

```typescript
import { $, $$, button$, div$, mount, span$ } from '@control.ts/signals';

// Existing host DOM containing sibling elements around a dedicated slot
const hostContainer = document.createElement('section');
const beforeSibling = document.createElement('p');
beforeSibling.textContent = 'Host header (untouched)';

const widgetSlot = document.createElement('div');
widgetSlot.id = 'widget-slot';

const afterSibling = document.createElement('p');
afterSibling.textContent = 'Host footer (untouched)';

hostContainer.append(beforeSibling, widgetSlot, afterSibling);

// Create and mount a reactive widget into the slot
const clicks = $(0);
const widget = div$(
  { className: 'embedded-widget' },
  span$({ txt: $$(() => `Clicks: ${clicks.value}`) }),
  button$({
    type: 'button',
    txt: 'Increment',
    onclick: () => {
      clicks.value += 1;
    },
  }),
);

mount(widgetSlot, widget);

// Update reactive state while mounted
clicks.value = 2;

// Cleanly tear down only the widget: subscriptions stop and widget.node is removed,
// while beforeSibling and afterSibling remain untouched in hostContainer.
widget.destroy();
```

## Next Steps

- [Compatibility & Lifecycle Contract](./compatibility-and-lifecycle.md)
- [Benchmarks & Bundle Size](./benchmarks-and-size.md)
- [`@control.ts/control` README](../packages/control/README.md)
- [`@control.ts/min` README](../packages/min/README.md)
- [`@control.ts/signals` README](../packages/signals/README.md)
- [`@control.ts/router` README](../packages/router/README.md)
