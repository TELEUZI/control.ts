# @control.ts/min

## 0.3.0

### Minor Changes

- bfc43d2: Stabilize core lifecycle, typed factories, DOM properties, tree-shaking, keyed lists, and attachable drag-and-drop:
  - Unify `BaseComponent` child ownership, moves, detachment, remount cleanup, and reactive child subscription disposal.
  - Derive HTML factory prop and `.node` types from `HTMLElementTagNameMap`, deduplicate `Props` in `@control.ts/min`, and add `dist`-level `type-tests`.
  - Share non-mutating DOM property, style (`--*` custom properties + reactive removal), `txt`/`textContent`, and `aria-*`/`data-*` attribute handling via `@control.ts/control/dom-props`.
  - Mark generated HTML/component factories with `/* @__PURE__ */` and `sideEffects` for full consumer tree-shaking (`+0 B` overhead for root `div()`), and decouple `mount()` from `Control` runtime class references so plain-DOM `mount()` bundles tree-shake `Control`.
  - Add in-place attachable DnD (`attachDraggable`, `attachDropZone`, in-place `makeDraggable`/`makeDropZone`) with mouse, touch, keyboard, `Escape` cancel, and focus preservation, and expose `@control.ts/signals/dnd` and `@control.ts/signals/dnd/dnd.css` subpath exports matching `@control.ts/control` and `@control.ts/min`.
  - Add `syncKeyedList` (`@control.ts/signals/keyed-list`) for keyed DOM reconciliation with optional shared component pools, evicting disposed items from shared pools.
  - Auto-clean `Control.on()` / `once()` / `off()` event listeners on `destroy()`, and add `Control.listen(target, ...)` for external targets like `window` and `document`.
  - Add tree-shakable SVG namespace element factories via `@control.ts/control/svg`, `@control.ts/min/svg`, and `@control.ts/signals/svg`.
  - Split package READMEs and add Getting Started, 1.0 compatibility/lifecycle contract, and automated doc example and bundle size checks.

### Patch Changes

- Updated dependencies [bfc43d2]
  - @control.ts/control@0.1.0

## 0.2.0

### Minor Changes

- 535429c: Deprecate bc$ function in favor of bcToFc

## 0.1.11

### Patch Changes

- f2cba67: Update deps
- Updated dependencies [f2cba67]
  - @control.ts/control@0.0.4

## 0.1.10

### Patch Changes

- f0f871f: Add bc-to-fc API as public, add node property accessor
- Updated dependencies [f0f871f]
  - @control.ts/control@0.0.3

## 0.1.9

### Patch Changes

- 871e88d: add bc-to-fc for component packages

## 0.1.8

### Patch Changes

- c156b37: fix override modifier

## 0.1.7

### Patch Changes

- 28b6290: Move base logic to the control package
- Updated dependencies [28b6290]
  - @control.ts/control@0.0.2

## 0.1.6

### Patch Changes

- 70f3448: Add styles property to interface

## 0.1.5

### Patch Changes

- ca2fa90: Remove useless check

## 0.1.4

### Patch Changes

- 3bae6ef: Expose mount function, add basic README
- dd0695d: Add tests, improve API for module

## 0.1.3

### Patch Changes

- fix module exports

## 0.1.2

### Patch Changes

- change internal package structure to improve bundle size, add generated tags

## 0.1.1

### Patch Changes

- Add useful factories for creating elements

## 0.1.0

### Minor Changes

- Add base component class, create some tags as an example
