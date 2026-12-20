import type { Control, Unsubscribe } from '@control.ts/control';

import { defaultHistory, type RouterHistory } from './history';
import {
  type AnyRoute,
  findMatchingRoute,
  normalizeBase,
  resolveHref,
  type RouteComponent,
  stripBase,
} from './matcher';
import { trimTrailingSlashes } from './path';
import { createRouteDataCache } from './route-data-cache';

export interface RouterFallbackContext {
  url: URL;
  path: string;
  signal: AbortSignal;
}

export interface RouterOptions<TComponent extends Control = Control> {
  routes: readonly AnyRoute<TComponent>[];
  base?: string;
  fallback?: (context: RouterFallbackContext) => TComponent | Promise<TComponent>;
  origin?: string;
  /** Overrides the browser history selected by window. */
  history?: RouterHistory;
  window?: Window;
}

export interface RouterState<TComponent extends Control = Control> {
  path: string;
  url: URL;
  params: Record<string, string>;
  component: TComponent | null;
  isNavigating: boolean;
  error: unknown;
}

export interface NavigateOptions {
  replace?: boolean;
  state?: unknown;
}

export interface StartOptions {
  initialNavigation?: boolean;
}

export interface RouterLinkTarget {
  readonly href: (to: string) => string;
  readonly isActive: (to: string, exact?: boolean) => boolean;
  readonly navigate: (to: string, options?: NavigateOptions) => Promise<boolean>;
  readonly prefetch: (to: string) => Promise<void>;
  readonly subscribe: (listener: () => void) => Unsubscribe;
}

export interface Router<TComponent extends Control = Control> {
  getState(): RouterState<TComponent>;
  subscribe(listener: (state: RouterState<TComponent>) => void): Unsubscribe;
  href(to: string): string;
  isActive(to: string, exact?: boolean): boolean;
  navigate(to: string, options?: NavigateOptions): Promise<boolean>;
  replace(to: string, state?: unknown): Promise<boolean>;
  back(): void;
  forward(): void;
  prefetch(to: string): Promise<void>;
  start(options?: StartOptions): Unsubscribe;
  destroy(): void;
}

const DEFAULT_ORIGIN = 'http://localhost';

function normalizeComparablePath(pathname: string): string {
  return trimTrailingSlashes(pathname) || '/';
}

export function createRouter<TComponent extends Control = Control>(
  options: RouterOptions<TComponent>,
): Router<TComponent>;
export function createRouter<TRoutes extends readonly AnyRoute[]>(
  options: Omit<RouterOptions<RouteComponent<TRoutes[number]>>, 'routes'> & { routes: TRoutes },
): Router<RouteComponent<TRoutes[number]>>;
export function createRouter<TComponent extends Control = Control>(
  options: RouterOptions<TComponent>,
): Router<TComponent> {
  const { routes, fallback } = options;
  const base = normalizeBase(options.base);
  const history = options.history ?? defaultHistory(options.window);
  const initialUrl = new URL(history?.current() ?? options.origin ?? DEFAULT_ORIGIN);
  const origin = options.origin ?? initialUrl.origin;
  let state: RouterState<TComponent> = {
    path: stripBase(initialUrl.pathname, base),
    url: initialUrl,
    params: {},
    component: null,
    isNavigating: false,
    error: undefined,
  };

  const listeners = new Set<(next: RouterState<TComponent>) => void>();
  const cache = createRouteDataCache();
  let navigationId = 0;
  let activeController: AbortController | null = null;
  let stopHistory: Unsubscribe | null = null;
  let destroyed = false;

  const notify = (): void => {
    for (const listener of listeners) listener(state);
  };

  const isStale = (navId: number, signal: AbortSignal): boolean =>
    destroyed || navId !== navigationId || signal.aborted;

  const resolveLocation = (to: string) => {
    const href = resolveHref(to, base);
    const url = new URL(href, origin);
    const path = stripBase(url.pathname, base);
    return { href, url, path };
  };

  const commit = (next: RouterState<TComponent>, destroyPrev: boolean): void => {
    const previous = state.component;
    activeController = null;
    state = next;
    notify();
    if (destroyPrev && previous && previous !== next.component) {
      previous.destroy();
    }
  };

  const navigateInternal = async (
    to: string,
    navigateOptions?: NavigateOptions,
    skipHistory?: boolean,
  ): Promise<boolean> => {
    if (destroyed) return false;

    const navId = ++navigationId;
    activeController?.abort();
    // Abort handlers run synchronously and may navigate again or destroy the router.
    if (destroyed || navId !== navigationId) return false;
    const controller = new AbortController();
    activeController = controller;
    const { signal } = controller;

    let target: ReturnType<typeof resolveLocation>;
    try {
      target = resolveLocation(to);
      if (history && !skipHistory) {
        history[navigateOptions?.replace ? 'replace' : 'push'](target.href, navigateOptions?.state ?? null);
      }
    } catch (error) {
      if (!isStale(navId, signal)) commit({ ...state, isNavigating: false, error }, false);
      return false;
    }

    const { url, path } = target;
    const found = findMatchingRoute(routes, path);
    state = { ...state, isNavigating: true, error: undefined };
    notify();

    try {
      let component: TComponent | null = null;
      let params: Record<string, string> = {};
      let matched = true;

      if (found) {
        const { route, match } = found;
        const data = await cache.load(route, { url, path, params: match.params, signal }, false);
        if (isStale(navId, signal)) return false;

        component = await route.render({ data, url, path, params: match.params, signal });
        params = match.params;
      } else if (fallback) {
        component = await fallback({ url, path, signal });
      } else {
        matched = false;
      }

      if (isStale(navId, signal)) {
        component?.destroy();
        return false;
      }

      commit({ path, url, params, component, isNavigating: false, error: undefined }, true);
      return matched;
    } catch (error) {
      if (!isStale(navId, signal)) {
        commit({ ...state, path, url, params: found?.match.params ?? {}, isNavigating: false, error }, false);
      }
      return false;
    }
  };

  const router: Router<TComponent> = {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    href: (to) => resolveHref(to, base),

    isActive: (to, exact) => {
      const target = normalizeComparablePath(resolveLocation(to).path);
      const current = normalizeComparablePath(state.path);
      return exact || target === '/' ? current === target : current === target || current.startsWith(`${target}/`);
    },

    navigate: (to, navigateOptions) => navigateInternal(to, navigateOptions),

    replace: (to, historyState) => navigateInternal(to, { replace: true, state: historyState }),

    back: () => history?.back(),

    forward: () => history?.forward(),

    prefetch: async (to) => {
      if (destroyed) return;
      const { url, path } = resolveLocation(to);
      const found = findMatchingRoute(routes, path);
      if (!found) return;

      const { route, match } = found;
      await Promise.all([
        route.preload &&
          Promise.resolve()
            .then(route.preload)
            .catch(() => undefined),
        route.load &&
          cache
            .load(route, { url, path, params: match.params, signal: new AbortController().signal }, true)
            .catch(() => undefined),
      ]);
    },

    start: (startOptions) => {
      if (stopHistory) return stopHistory;
      if (!history || destroyed) return () => {};

      const currentUrl = () => {
        const { pathname, search, hash } = history.current();
        return pathname + search + hash;
      };
      const unsubscribe = history.listen(() => {
        void navigateInternal(currentUrl(), undefined, true);
      });
      const cleanup: Unsubscribe = () => {
        if (stopHistory !== cleanup) return;
        stopHistory = null;
        unsubscribe();
      };
      stopHistory = cleanup;

      if (startOptions?.initialNavigation !== false) {
        void navigateInternal(currentUrl(), { replace: true });
      }

      return cleanup;
    },

    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      stopHistory?.();
      activeController?.abort();
      activeController = null;
      const previous = state.component;
      state = { ...state, component: null, isNavigating: false };
      cache.clear();
      listeners.clear();
      previous?.destroy();
    },
  };

  return router;
}
