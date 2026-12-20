# @control.ts/router

Lightweight isomorphic client router for **control.ts** with typed route parameters, base-path handling, async loaders with TTL prefetch caching, abortable navigations, DOM outlet/link helpers, and an optional `@control.ts/signals` reactive adapter.

## Highlights

- **Zero-DOM isomorphic matcher**: `@control.ts/router/matcher` exports `matchRoute`, `defineRoute`, `findMatchingRoute`, `resolveRoute`, `normalizeBase`, `stripBase`, and `resolveHref` for both browser and server environments.
- **Type-safe routes and loaders**: `defineRoute()` infers path params (`:id`, `*`) and loader data types automatically.
- **Safe async navigation**: Automatically aborts superseded navigations via `AbortSignal`, destroys stale components, caches prefetched loaders by TTL, and handles `popstate` and fallback routes.
- **Optional Signals adapter**: `@control.ts/router/signals` exposes `createSignalRouter()`, `RouterOutlet$()`, and `RouterLink$()` using computed projections so subscribers only re-run when their slice actually changes.

## Installation

```bash
pnpm add @control.ts/router
```

## Public Subpath Exports

- `@control.ts/router` — core router (`createRouter`), DOM helpers (`createRouterOutlet`, `createRouterLink`, `attachRouterLink`), and re-exported matcher utilities
- `@control.ts/router/matcher` — pure isomorphic route matching, base-path utilities, `defineRoute`, and `resolveRoute`
- `@control.ts/router/signals` — optional reactive adapter (`createSignalRouter`, `RouterOutlet$`, `RouterLink$`, `SignalRouter`) requiring `@control.ts/signals`

## Usage

### Core Router (`createRouter`, `createRouterOutlet`, `createRouterLink`)

```typescript
import { BaseComponent } from '@control.ts/control';
import { createRouter, createRouterLink, createRouterOutlet, defineRoute } from '@control.ts/router';

const routes = [
  defineRoute({
    path: '/',
    component: () => new BaseComponent({ tag: 'section', txt: 'Home' }),
  }),
  defineRoute({
    path: '/movies/:id',
    loader: async ({ params, signal }) => {
      void signal;
      return { id: params.id, title: `Movie #${params.id}` };
    },
    component: ({ data }) => new BaseComponent({ tag: 'article', txt: data.title }),
  }),
];

const router = createRouter<BaseComponent>({
  base: '/app/',
  routes,
  fallback: ({ path }) => new BaseComponent({ tag: 'div', txt: `Not found: ${path}` }),
});

const navLink = createRouterLink(router, {
  to: '/movies/42',
  activeClass: 'is-active',
  prefetchOnHover: true,
  txt: 'Featured Movie',
});
const outlet = createRouterOutlet(router, { tag: 'main', className: 'view' });

document.body.append(navLink.node, outlet.node);
router.start();
```

### History adapters

Both `createRouter` and `createSignalRouter` use browser history automatically. Pass `window` to target a different browser window, or supply `history` to override browser detection entirely. For example, an embedded app can use its own window.

```typescript
import { createBrowserHistory, createRouter, type Route, type RouterHistory } from '@control.ts/router';

export function createEmbeddedRouter(frame: Window, routes: readonly Route[]) {
  const history: RouterHistory = createBrowserHistory(frame);
  return createRouter({ routes, history });
}
```

For a custom adapter, `current()` returns the absolute URL including the base path. The router sends base-prefixed paths and state to `push` and `replace`. Neither write should trigger the listener. After external traversal, such as `back()` or `forward()`, update the current URL before notifying the listener. The router reads that URL without writing it back.

`start()` subscribes once and replaces the initial entry unless you pass `{ initialNavigation: false }`. The returned stop function and `destroy()` both release the subscription. Without a browser or an injected adapter, `navigate()` and `replace()` still resolve routes using `origin`. No history stack is created.

### Reactive Router (`@control.ts/router/signals`)

```typescript
import { defineRoute } from '@control.ts/router';
import { createSignalRouter, RouterLink$, RouterOutlet$ } from '@control.ts/router/signals';
import { $$, div$, nav$, span$ } from '@control.ts/signals';

const router = createSignalRouter({
  routes: [
    defineRoute({
      path: '/',
      component: () => div$({ txt: 'Movies' }),
    }),
    defineRoute({
      path: '/about',
      component: () => div$({ txt: 'About control.ts' }),
    }),
  ],
});

const status = span$({
  txt: $$(() => (router.isNavigating$.value ? 'Loading...' : `Route: ${router.path$.value}`)),
});

const nav = nav$(
  {},
  RouterLink$(router, { to: '/', exact: true, activeClass: 'active', txt: 'Home' }),
  RouterLink$(router, { to: '/about', activeClass: 'active', prefetchOnHover: true, txt: 'About' }),
);

const outlet = RouterOutlet$(router, { tag: 'main' });
document.body.append(nav.node, status.node, outlet.node);
router.start();
```

## Documentation

- [Getting Started Guide](../../docs/getting-started.md)
- [Compatibility & Lifecycle Contract](../../docs/compatibility-and-lifecycle.md)
- [Root README](../../README.md)

## License

MIT
