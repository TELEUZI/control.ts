---
'@control.ts/control': minor
'@control.ts/min': minor
'@control.ts/signals': minor
---

Stabilize core lifecycle, typed factories, DOM properties, tree-shaking, keyed lists, and attachable drag-and-drop:

- Unify `BaseComponent` child ownership, moves, detachment, remount cleanup, and reactive child subscription disposal.
- Derive HTML factory prop and `.node` types from `HTMLElementTagNameMap`, deduplicate `Props` in `@control.ts/min`, and add `dist`-level `type-tests`.
- Share non-mutating DOM property, style (`--*` custom properties + reactive removal), `txt`/`textContent`, and `aria-*`/`data-*` attribute handling via `@control.ts/control/dom-props`.
- Mark generated HTML/component factories with `/* @__PURE__ */` and `sideEffects` for full consumer tree-shaking (`+0 B` overhead for root `div()`).
- Add in-place attachable DnD (`attachDraggable`, `attachDropZone`, in-place `makeDraggable`/`makeDropZone`) with mouse, touch, keyboard, `Escape` cancel, and focus preservation.
- Add `syncKeyedList` (`@control.ts/signals/keyed-list`) for keyed DOM reconciliation with optional shared component pools.
- Auto-clean `Control.on()` / `once()` / `off()` event listeners on `destroy()`, and add `Control.listen(target, ...)` for external targets like `window` and `document`.
- Add tree-shakable SVG namespace element factories via `@control.ts/control/svg`, `@control.ts/min/svg`, and `@control.ts/signals/svg`.
- Split package READMEs and add Getting Started, 1.0 compatibility/lifecycle contract, and automated doc example and bundle size checks.
