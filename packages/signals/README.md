# @control.ts/signals

Reactive UI layer for **control.ts** powered by `@preact/signals-core`. Binds signals directly to DOM text, attributes (`aria-*`, `data-*`), CSS properties (including `--*` custom properties), conditional child branches, and keyed lists with automatic cleanup on `destroy()`.

## Highlights

- **Signals primitives**: Re-exports `$` (`signal`), `$$` (`computed`), `effect`, `batch`, `untracked`, `Signal`, and `ReadonlySignal`.
- **Reactive DOM bindings**: Every `Props<T>` key, `txt`, `style`, `aria-*`, and `data-*` attribute accepts either a static value or a `ReadonlySignal`.
- **Reactive child ownership**: Pass a `Signal<BaseComponent | null>` to toggle and reuse a branch, or pass `() => BaseComponent | null` to dispose replaced branches automatically.
- **Keyed list reconciliation**: `syncKeyedList()` keeps existing DOM nodes and focus intact across appends, filters, and reorders, and supports shared `pool` transfers with `attachDraggable` / `attachDropZone`.

## Installation

```bash
pnpm add @control.ts/signals
```

## Public Subpath Exports

- `@control.ts/signals` — full barrel export (signals, reactive tags, `syncKeyedList`, `mount`, `utils`, DnD)
- `@control.ts/signals/signals` — `$`, `$$`, `batch`, `effect`, `Signal`, `ReadonlySignal`, `untracked`
- `@control.ts/signals/component-tags` — reactive component factories (`div$`, `button$`, `form$`, `input$`, …)
- `@control.ts/signals/element-tags` — plain typed HTML element factories
- `@control.ts/signals/base-component` — reactive `BaseComponent`, `SignalProps`, `BaseComponentChild`
- `@control.ts/signals/keyed-list` — `syncKeyedList` and `KeyedListOptions`
- `@control.ts/signals/utils` — `isSignal`, `getValue$`, `Signalize`
- `@control.ts/signals/factories` — `createElement`, `createElementFactory`, `createElementFactoryWithCustomProps`, `createElementFactory$`
- `@control.ts/signals/mount` — `mount(root, app)`
- `@control.ts/signals/bc-to-fc` — `bcToFc` and `bc$`
- `@control.ts/signals/svg` — re-exported SVG namespace factories (`svg`, `path`, `circle`, …)
- `@control.ts/signals/dnd` — re-exported DnD helpers and controllers (`attachDraggable`, `attachDropZone`, `makeDraggable`, `makeDropZone`, …)
- `@control.ts/signals/dnd/dnd.css` — optional default drag-and-drop stylesheet

## Usage

### Reactive Props, Styles, and Conditional Children

```typescript
import type { StyleProps } from '@control.ts/control';
import { $, $$, button$, div$, p$, span$ } from '@control.ts/signals';

const count = $(0);
const highlighted = $(false);
const showBadge = $(true);

const boxStyle = $$((): StyleProps => {
  if (highlighted.value) {
    return {
      '--accent': '#2563eb',
      border: '2px solid var(--accent)',
      backgroundColor: '#eff6ff',
      padding: '12px',
    };
  }
  return {
    '--accent': '#64748b',
    border: '2px solid var(--accent)',
    padding: '12px',
  };
});

// Signal child retains hidden branch for reuse; render function disposes replaced branches
const reusableBadge = span$({ txt: 'Reusable branch' });
const badgeSignal = $<typeof reusableBadge | null>(reusableBadge);

const panel = div$(
  { style: boxStyle, 'data-highlighted': $$(() => (highlighted.value ? 'yes' : 'no')) },
  p$({ txt: $$(() => `Count: ${count.value}`) }),
  button$({
    type: 'button',
    txt: 'Increment',
    onclick: () => {
      count.value += 1;
      highlighted.value = !highlighted.value;
      showBadge.value = !showBadge.value;
      badgeSignal.value = showBadge.value ? reusableBadge : null;
    },
  }),
  badgeSignal,
  () => (showBadge.value ? span$({ txt: 'Fresh branch' }) : null),
);

document.body.append(panel.node);
```

### Keyed List Reconciliation (`syncKeyedList`)

```typescript
import { $, button$, div$, li$, span$, syncKeyedList, ul$ } from '@control.ts/signals';

interface Entry {
  id: number;
  name: string;
}

const entries = $<Entry[]>([
  { id: 1, name: 'Alpha' },
  { id: 2, name: 'Beta' },
]);

const list = ul$({});
syncKeyedList(list, {
  items: entries,
  key: (entry) => entry.id,
  render: (entry) => li$({}, span$({ txt: `${entry.name} (#${entry.id})` })),
});

const app = div$(
  {},
  button$({
    type: 'button',
    txt: 'Reverse',
    onclick: () => {
      entries.value = [...entries.value].reverse();
    },
  }),
  list,
);

// Destroying app stops syncKeyedList and disposes all child items
app.destroy();
```

## Documentation

- [Getting Started Guide](../../docs/getting-started.md)
- [Compatibility & Lifecycle Contract](../../docs/compatibility-and-lifecycle.md)
- [Root README](../../README.md)

## License

MIT
