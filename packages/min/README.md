# @control.ts/min

Zero-reactivity-dependency HTML element factories and managed `BaseComponent` factories built on `@control.ts/control`. Designed for strict TypeScript authoring and tree-shaking so you only bundle the exact primitives you import.

## Highlights

- **Plain HTML factories (`div()`, `a()`, `input()`, …)**: Return native `HTMLElement` nodes with strict DOM prop, `aria-*`/`data-*`, and `style` typing (`538 B` gzipped for plain `div()`).
- **Managed `BaseComponent` factories (`div$()`, `button$()`, …)**: Wrap elements in `BaseComponent` with single-parent child ownership, `moveTo()`, `remove()`, `subscribe()`, and deterministic `destroy()` teardown (`2,202 B` gzipped for `div$()`).
- **Drag & Drop re-exports**: Includes `attachDraggable`, `attachDropZone`, `makeDraggable`, `makeDropZone`, and `@control.ts/min/dnd/dnd.css`.

Need fine-grained reactive signals and `syncKeyedList`? Use **[`@control.ts/signals`](../signals/README.md)**.

## Installation

```bash
pnpm add @control.ts/min
```

## Public Subpath Exports

- `@control.ts/min` — full barrel export (element tags, component tags, `BaseComponent`, `mount`, DnD)
- `@control.ts/min/element-tags` — plain typed HTML element factories (`div`, `a`, `input`, …)
- `@control.ts/min/component-tags` — managed `BaseComponent` factories (`div$`, `button$`, …)
- `@control.ts/min/base-component` — `BaseComponent` class
- `@control.ts/min/factories` — `createElement`, `createElementFactory`, `createElementFactoryWithCustomProps`, `createElementFactory$`
- `@control.ts/min/mount` — `mount(root, app)`
- `@control.ts/min/bc-to-fc` — `bcToFc` and `bc$`
- `@control.ts/min/svg` — re-exported SVG namespace factories (`svg`, `path`, `circle`, …)
- `@control.ts/min/dnd` — drag-and-drop helpers and controllers
- `@control.ts/min/dnd/dnd.css` — optional default drag-and-drop styles

## Usage

### Plain Element Factories (Zero Wrapper Overhead)

```typescript
import { a, div, input, label, mount } from '@control.ts/min';

const searchInput = input({
  id: 'docs-search',
  type: 'search',
  placeholder: 'Filter components...',
  'aria-label': 'Search documentation',
});

const card = div(
  { className: 'search-box' },
  label({ htmlFor: 'docs-search', txt: 'Search' }),
  searchInput,
  a({ href: '#results', txt: 'Jump to results' }),
);

const root = document.getElementById('app');
if (root) {
  mount(root, card);
}
```

### Managed `BaseComponent` Factories & Lifecycle Cleanup

```typescript
import { button$, div$, mount, p$ } from '@control.ts/min';

let count = 0;
const label = p$({ txt: 'Count: 0' });
const incrementBtn = button$({
  type: 'button',
  txt: 'Increment',
  onclick: () => {
    count += 1;
    label.setTextContent(`Count: ${count}`);
  },
});

const counter = div$({ className: 'counter' }, label, incrementBtn);
counter.subscribe(() => {
  count = 0;
});

const root = document.getElementById('app');
if (root) {
  mount(root, counter);
}
```

## Documentation

- [Getting Started Guide](../../docs/getting-started.md)
- [Compatibility & Lifecycle Contract](../../docs/compatibility-and-lifecycle.md)
- [Root README](../../README.md)

## License

MIT
