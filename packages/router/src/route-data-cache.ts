import type { Route, RouteLoaderContext } from './matcher';

interface CacheEntry {
  route: Route;
  expiresAt: number;
  promise: Promise<unknown>;
  timer: ReturnType<typeof setTimeout>;
}

export function createRouteDataCache() {
  const entries = new Map<string, CacheEntry>();

  function load(route: Route, context: RouteLoaderContext, prefetch: boolean): Promise<unknown> {
    const loader = route.load;
    if (!loader) return Promise.resolve(undefined);

    const key = context.path + context.url.search;
    const cached = entries.get(key);
    const now = Date.now();
    if (cached) {
      if (cached.route === route && cached.expiresAt > now) return cached.promise;
      clearTimeout(cached.timer);
      entries.delete(key);
    }

    const promise = Promise.resolve().then(() => loader(context));
    const ttl = (route.revalidate ?? 30) * 1000;
    if (prefetch && ttl > 0) {
      const evict = (): void => {
        // A slow, rejected loader must not evict a newer prefetch for this URL.
        if (entries.get(key) !== entry) return;
        clearTimeout(entry.timer);
        entries.delete(key);
      };
      const entry = { route, expiresAt: now + ttl, promise, timer: setTimeout(evict, ttl) };
      entries.set(key, entry);
      promise.catch(evict);
    }
    return promise;
  }

  function clear(): void {
    for (const entry of entries.values()) clearTimeout(entry.timer);
    entries.clear();
  }

  return { load, clear };
}
