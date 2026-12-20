# @control.ts/router

## 0.1.0

### Minor Changes

- 558b3d8: Add initial `@control.ts/router` package providing:
  - Core client router (`createRouter`) with base-path support, typed route params, async loaders with TTL prefetch caching, abortable navigations, fallback handling, and injectable history (`RouterHistory`, `createBrowserHistory`).
  - Isomorphic route matcher subpath (`@control.ts/router/matcher`) exporting `matchRoute`, `defineRoute`, `findMatchingRoute`, `resolveRoute`, `normalizeBase`, `stripBase`, and `resolveHref`.
  - DOM helpers (`createRouterOutlet`, `createRouterLink`, `attachRouterLink`) with plain-element support that avoids pulling in `Control`.
  - Optional Signals adapter subpath (`@control.ts/router/signals`) exporting `createSignalRouter`, `RouterOutlet$`, and `RouterLink$` backed by computed projections to avoid spurious subscriber re-runs.
