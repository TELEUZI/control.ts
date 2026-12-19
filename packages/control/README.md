# @control.ts/control

The core foundation of **control.ts**. Provides the `Control` abstract base class, the `BaseComponent` managed DOM wrapper, `dom-props` utilities, factory builders (`createElementFactory`, `createElementFactoryFabric`), `mount()`, and attachable drag-and-drop controllers (`attachDraggable`, `attachDropZone`).

## When to Install `@control.ts/control` vs `@control.ts/min` or `@control.ts/signals`

- Install **`@control.ts/control`** directly when you are building a custom component class hierarchy, custom element factory layer, or standalone DOM prop / drag-and-drop tooling without the full tag catalog.
- Install **[`@control.ts/min`](../min/README.md)** for ready-to-use typed HTML element factories (`div()`, `a()`, `input()`) and managed `BaseComponent` factories (`div$()`, `button$()`) with zero reactivity dependencies.
- Install **[`@control.ts/signals`](../signals/README.md)** for Preact Signals reactive props, styles, attributes, conditional children, and `syncKeyedList`.

## Installation

```bash
pnpm add @control.ts/control
```

## Public Subpath Exports

- `@control.ts/control` — full barrel export
- `@control.ts/control/control` — `Control`, `Props`, `ComponentProps`, `Unsubscribe`
- `@control.ts/control/dom-props` — `applyDomProps`, `applyDomProp`, `applyStyle`, `applyText`, `StyleProps`, `AriaAndDataAttributes`
- `@control.ts/control/factories` — `createElement`, `createElementFactory`, `createElementFactoryWithCustomProps`, `createElementFactoryFabric`
- `@control.ts/control/mount` — `mount(root, app)`
- `@control.ts/control/element-tags` — plain HTML tag factories map
- `@control.ts/control/svg` — tree-shakable SVG namespace factories (`svg`, `g`, `path`, `circle`, `createSvgElement`, `createSvgElementFactory`)
- `@control.ts/control/dnd` — `attachDraggable`, `attachDropZone`, `makeDraggable`, `makeDropZone`, `createDraggable`, `createDropZone`, `DragDropManager`
- `@control.ts/control/dnd/dnd.css` — optional default drag-and-drop styles

## Core Usage

### Managed Components, `dom-props`, and `createElementFactory`

```typescript
import {
  applyStyle,
  BaseComponent,
  createElementFactory,
  createElementFactoryFabric,
  mount,
} from '@control.ts/control';

const makeHeading = createElementFactory('h2');
const makeComponent = createElementFactoryFabric(BaseComponent);
const section$ = makeComponent('section');

const heading = makeHeading({ txt: 'Core Layer' });
const card = new BaseComponent<HTMLDivElement>({
  tag: 'div',
  className: 'panel',
  'aria-live': 'polite',
  txt: 'Managed node',
});

applyStyle(card.node, {
  '--panel-border': '#cbd5e1',
  border: '1px solid var(--panel-border)',
  padding: '12px',
});

const root = section$({ className: 'container' }, heading, card);

const container = document.getElementById('app');
if (container) {
  mount(container, root);
}
```

### Attachable Drag & Drop (`attachDraggable` / `attachDropZone`)

```typescript
import '@control.ts/control/dnd/dnd.css';

import { attachDraggable, attachDropZone, BaseComponent } from '@control.ts/control';

const zone = new BaseComponent({ tag: 'div', className: 'drop-zone' });
const item = new BaseComponent({ tag: 'div', tabIndex: 0, txt: 'Draggable item' });

zone.append(item);

const dragController = attachDraggable(item, {
  dragClass: 'drag-source',
  ghostClass: 'dragging-ghost',
});

const zoneController = attachDropZone(zone, {
  orientation: 'vertical',
  onDrop: (draggable, targetZone, index) => {
    draggable.moveTo(targetZone, index);
  },
});

// Detach controllers explicitly or destroy components to clean up automatically
item.subscribe(() => {
  dragController.detach();
  zoneController.detach();
});
```

### Auto-Cleaned Event Listeners & SVG Factories (`@control.ts/control/svg`)

```typescript
import { BaseComponent } from '@control.ts/control';
import { path, svg } from '@control.ts/control/svg';

const icon = svg(
  { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'aria-hidden': true },
  path({ d: 'M5 12h14', 'stroke-width': 2 }),
);

const widget = new BaseComponent({ tag: 'div', className: 'icon-widget' });
widget.node.append(icon);

// Both node and external listeners are automatically removed on widget.destroy()
widget.on('click', () => {
  widget.toggleClass('active');
});
widget.listen(window, 'resize', () => {
  widget.setAttribute('data-width', String(window.innerWidth));
});
```

## Documentation

- [Getting Started Guide](../../docs/getting-started.md)
- [Compatibility & Lifecycle Contract](../../docs/compatibility-and-lifecycle.md)
- [Root README](../../README.md)

## License

MIT
