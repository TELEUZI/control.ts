---
'@control.ts/control': patch
---

Use `Symbol.for('control.ts/Control')` for cross-module `Control` identity checks in `registerControl()` and `isControl()` so `mount()` recognizes `Control` instances across separate ESM/CJS module copies.
