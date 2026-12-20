# Compatibility and Lifecycle Contract

This document defines the public import surface, DOM ownership and lifecycle guarantees, platform support matrix, and 0.x to 1.0 migration rules for **control.ts**.

## Public Import Paths

Only the entrypoints listed in each package's `exports` map are part of the public API. Deep paths outside `exports` are private implementation details and are not covered by SemVer guarantees.

### `@control.ts/control`

| Import path                        | Purpose                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------- |
| `@control.ts/control`              | Full core barrel (`Control`, `BaseComponent`, `dom-props`, `factories`, `mount`)    |
| `@control.ts/control/control`      | `Control` abstract base class, `Props`, `ComponentProps`, `Unsubscribe`             |
| `@control.ts/control/dom-props`    | `applyDomProps`, `applyDomProp`, `applyStyle`, `applyText`, `StyleProps`            |
| `@control.ts/control/factories`    | `createElement`, `createElementFactory`, `createElementFactoryFabric`, `TagName`    |
| `@control.ts/control/mount`        | `mount(root, app)` container root manager                                           |
| `@control.ts/control/element-tags` | Core element tag factory map                                                        |
| `@control.ts/control/svg`          | Tree-shakable SVG namespace factories (`svg`, `path`, `circle`, `createSvgElement`) |
| `@control.ts/control/dnd`          | `attachDraggable`, `attachDropZone`, `makeDraggable`, `makeDropZone`, controllers   |
| `@control.ts/control/dnd/dnd.css`  | Optional default drag-and-drop stylesheet                                           |

### `@control.ts/min`

| Import path                      | Purpose                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `@control.ts/min`                | Full minimal layer barrel (element tags, component tags, `BaseComponent`, DnD) |
| `@control.ts/min/base-component` | `BaseComponent` wrapper class                                                  |
| `@control.ts/min/component-tags` | Managed component factories (`div$`, `button$`, `input$`, etc.)                |
| `@control.ts/min/element-tags`   | Plain typed HTML element factories (`div`, `a`, `input`, etc.)                 |
| `@control.ts/min/svg`            | Re-exported SVG namespace factories (`svg`, `path`, `circle`, etc.)            |
| `@control.ts/min/factories`      | Re-exported factory utilities                                                  |
| `@control.ts/min/mount`          | Re-exported `mount` helper                                                     |
| `@control.ts/min/bc-to-fc`       | `bcToFc` adapter and `bc$` factory                                             |
| `@control.ts/min/dnd`            | Re-exported DnD helpers and controllers                                        |
| `@control.ts/min/dnd/dnd.css`    | Optional default drag-and-drop stylesheet                                      |

### `@control.ts/signals`

| Import path                          | Purpose                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------- |
| `@control.ts/signals`                | Full reactive layer barrel (signals, reactive tags, `syncKeyedList`, DnD) |
| `@control.ts/signals/base-component` | Signal-aware `BaseComponent`, `SignalProps`, `BaseComponentChild`         |
| `@control.ts/signals/component-tags` | Reactive component factories (`div$`, `button$`, `form$`, `input$`, etc.) |
| `@control.ts/signals/element-tags`   | Plain typed HTML element factories                                        |
| `@control.ts/signals/svg`            | Re-exported SVG namespace factories (`svg`, `path`, `circle`, etc.)       |
| `@control.ts/signals/factories`      | Re-exported factory utilities                                             |
| `@control.ts/signals/mount`          | Re-exported `mount` helper                                                |
| `@control.ts/signals/signals`        | `$`, `$$`, `batch`, `effect`, `Signal`, `ReadonlySignal`, `untracked`     |
| `@control.ts/signals/utils`          | `isSignal`, `getValue$`, `Signalize`                                      |
| `@control.ts/signals/bc-to-fc`       | `bcToFc` adapter and `bc$` factory                                        |
| `@control.ts/signals/keyed-list`     | `syncKeyedList` and `KeyedListOptions`                                    |
| `@control.ts/signals/dnd`            | Re-exported DnD helpers and controllers                                   |
| `@control.ts/signals/dnd/dnd.css`    | Optional default drag-and-drop stylesheet                                 |

### `@control.ts/router`

| Import path                  | Purpose                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `@control.ts/router`         | Core router (`createRouter`), DOM helpers (`createRouterOutlet`, `createRouterLink`, `attachRouterLink`) |
| `@control.ts/router/matcher` | Pure isomorphic route matching, `defineRoute`, `resolveRoute`, and base-path helpers                     |
| `@control.ts/router/signals` | Optional reactive adapter (`createSignalRouter`, `RouterOutlet$`, `RouterLink$`, `SignalRouter`)         |

## Lifecycle & Tree Ownership Guarantees

### Single-Parent Invariant

A managed `BaseComponent` has at most one managing `parent` at any point in time:

- `append(child)`, `insertBefore(child, reference)`, `moveTo(newParent, index?)`, and `replaceWith(child)` transfer ownership atomically to the destination parent without allowing the previous parent to destroy the moved child.
- `moveTo(newParent, index?)` uses a zero-based `index` over the destination's `children` array after excluding the moved component itself. Omitting `index` (or passing an index at or beyond the end) appends. Negative, fractional, or non-finite indices throw `RangeError` before mutating the DOM.

### Detach, Destroy, and `mount()` Semantics

- **`remove()` and `parent.removeChild(child)`**: Detach the component from its parent and remove its node from the DOM while preserving `subscriptions` and internal state so the component can be re-attached later.
- **`destroy()`**: Recursively calls `destroy()` on managed `children`, removes `this.node` from the DOM, runs `unsubscribeAll()` (idempotently draining all registered cleanup callbacks, including listeners attached via `on()`, `once()`, and `listen()`), and clears any stale `parent` reference.
- **`on()`, `once()`, `off()`, and `listen(target, ...)`**: Listeners registered via `on()`, `once()`, and `listen()` return an `Unsubscribe` handle and are automatically removed on `destroy()`. `once()` removes its cleanup entry once fired; `off()` removes matching `on()`/`once()` listeners and their cleanup entries.
- **`destroyChildren()`**: Destroys all managed children owned by the component without destroying the parent itself.
- **`mount(container, app)`**: Manages a single root inside `container`. Replacing a mounted `Control` via `mount()` destroys the previous managed root; mounting the same instance again into the same container preserves its subscriptions. Moving a mounted component to a new container transfers it without destroying it.
- **Host sibling preservation**: Mounting into a dedicated slot element (or attaching with `component.appendTo(slot)`) leaves sibling host DOM nodes outside that slot untouched.

### Plain `HTMLElement` Behavior

Plain `HTMLElement` nodes passed as children are appended directly to the parent's DOM node. They are **not** tracked in `parent.children`, are ignored by managed child index calculations in `moveTo()`, and are untouched by `destroyChildren()` and `destroy()` child-teardown loops.

### Reactive Child Ownership (`@control.ts/signals`)

- **Signal child (`ReadonlySignal<BaseComponent | null>`)**: Keeps a hidden branch (`null`) detached from the DOM with its subscriptions intact so it can be reused when toggled back on. Retained hidden branches are destroyed when the owning parent is destroyed (or released if explicitly moved elsewhere).
- **Render function child (`() => BaseComponent | null`)**: Evaluates reactively and destroys the previous branch immediately whenever replaced or hidden.
- **`syncKeyedList(container, options)`**: Reconciles keyed components against an array signal (`items`), preserving existing DOM nodes and focus across appends and reorders. Removed items are destroyed by default (`disposeRemoved: true`), or merely detached when sharing a `pool` with `disposeRemoved: false` (e.g., moving cards across Kanban columns).

```typescript
import { $, div$, span$, syncKeyedList, ul$, li$ } from '@control.ts/signals';

interface Task {
  id: string;
  title: string;
}

const tasks = $<Task[]>([
  { id: 'a', title: 'Write contract' },
  { id: 'b', title: 'Verify types' },
]);

const list = ul$({});
syncKeyedList(list, {
  items: tasks,
  key: (task) => task.id,
  render: (task) => li$({}, span$({ txt: task.title })),
});

const showBanner = $(true);
const panel = div$({}, () => (showBanner.value ? span$({ txt: 'Active' }) : null), list);

panel.destroy();
```

### DOM Property & Attribute Guarantees

- **Non-mutating `props`**: `applyDomProps` reads `props` without mutating the caller's object.
- **`txt` precedence**: When both `txt` and `textContent` are supplied, `txt` takes precedence.
- **`style` and custom `--*` properties**: Supports standard `CSSStyleDeclaration` fields plus `--*` CSS custom properties (`setProperty` / `removeProperty`). Reactive `StyleProps` signals diff against the previous style object and clear omitted properties.
- **`aria-*` and `data-*` attributes**: Applied via `setAttribute`; `null` or `undefined` removes the attribute via `removeAttribute`.
- **Boolean and DOM properties**: Properties such as `disabled`, `checked`, and `value` are assigned directly on the underlying `HTMLElement`.

### Web Components Interoperability

Because `Control` and `BaseComponent` wrap standard `HTMLElement` instances directly, components can be nested inside or host Custom Elements (`HTMLElement` subclasses). `BaseComponent` checks actual DOM parent state after `insertBefore` so DOM transfers triggered inside `connectedCallback` reconcile cleanly.

## Browser, Node & TypeScript Support

- **Browsers**: Evergreen ES2020 browsers (Chrome, Edge, Firefox, Safari).
- **Node.js**: `^24.12.0 || ^26.11.0`.
- **Package Manager**: `pnpm` (workspace managed with `pnpm@11.25.0`).
- **TypeScript**: Strict mode (`strict: true`), TypeScript `>= 5.6`.

## SemVer Compatibility & 0.x → 1.0 Migration Guide

### Covered by SemVer in 1.0

- All public subpath exports listed in the tables above.
- Lifecycle, single-parent ownership, `mount()`, and `dom-props` guarantees documented in this contract.
- TypeScript public type definitions emitted in each package's `dist/*.d.ts`.

### Migrating from 0.x to 1.0

1. **In-place Drag & Drop**: `makeDraggable(component, options)` and `makeDropZone(component, options)` now attach behavior in place and return the original component instance, preserving DOM identity and signal bindings. Use `attachDraggable` / `attachDropZone` directly when you need the `DraggableController` / `DropZoneController` handle.
2. **Non-mutating props & `txt` precedence**: `applyDomProps` no longer mutates passed props objects, and `txt` reliably takes precedence over `textContent`.
3. **Strict `ReadonlySignal` & attribute typing**: Reactive props accept `ReadonlySignal<T>` (including computed signals `$$(...)`), and `aria-*` / `data-*` attributes are typed via `AriaAndDataAttributes`.
4. **Keyed lists**: Replace manual list recreation with `syncKeyedList` from `@control.ts/signals` (or `@control.ts/signals/keyed-list`) to preserve DOM node identity and focus across updates.
