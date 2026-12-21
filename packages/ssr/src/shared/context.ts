export interface ActiveSsrContext {
  readonly isServer?: boolean;
  createId(prefix?: string): string;
  runInBoundary<T>(scope: string, render: () => T): T;
}

type ContextProvider = () => ActiveSsrContext | undefined;

interface SsrContextRegistry {
  serverProvider?: ContextProvider;
  clientProvider?: ContextProvider;
  fallbackIdCounter: number;
}

const CONTEXT_REGISTRY_KEY = Symbol.for('control.ts.ssr.contextRegistry');

function getRegistry(): SsrContextRegistry {
  const g = globalThis as Record<symbol, SsrContextRegistry | undefined>;
  let registry = g[CONTEXT_REGISTRY_KEY];
  if (!registry) {
    registry = { fallbackIdCounter: 0 };
    g[CONTEXT_REGISTRY_KEY] = registry;
  }
  return registry;
}

export function getServerSsrContextProvider(): ContextProvider | undefined {
  return getRegistry().serverProvider;
}

export function getClientSsrContextProvider(): ContextProvider | undefined {
  return getRegistry().clientProvider;
}

export function encodeScopePart(part: string): string {
  return part.replace(/[%:/]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function isValidBoundaryScope(scope: string): boolean {
  if (scope.length === 0 || scope.includes('--')) return false;
  for (let i = 0; i < scope.length; i++) {
    const code = scope.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return false;
    }
  }
  return !/\s/.test(scope);
}

export function assertValidBoundaryScope(scope: string): void {
  if (typeof scope !== 'string' || !isValidBoundaryScope(scope)) {
    throw new RangeError(`Invalid hydration boundary scope: ${JSON.stringify(scope)}`);
  }
}

/**
 * Register the server-side SSR context provider (stored on `globalThis` via
 * `Symbol.for` so dual ESM/CJS module copies share one registry).
 */
export function setServerSsrContextProvider(provider: ContextProvider | undefined): void {
  getRegistry().serverProvider = provider;
}

/**
 * Register the client-side hydration context provider (never causes `isServer()`
 * to return `true` in a browser environment).
 */
export function setClientSsrContextProvider(provider: ContextProvider | undefined): void {
  getRegistry().clientProvider = provider;
}

/**
 * Internal hook used by `@control.ts/ssr/server` (and future client hydration)
 * to plug in the active render context without pulling `node:async_hooks` into
 * the universal entrypoint.
 */
export function setActiveSsrContextProvider(
  provider: ContextProvider | undefined,
  kind: 'server' | 'client' = 'server',
): void {
  if (kind === 'client') {
    setClientSsrContextProvider(provider);
  } else {
    setServerSsrContextProvider(provider);
  }
}

/** Return the currently active SSR or hydration context, if any. */
export function getActiveSsrContext(): ActiveSsrContext | undefined {
  const registry = getRegistry();
  return registry.serverProvider?.() ?? registry.clientProvider?.();
}

/**
 * Return `true` when executing on the server (either inside an active server
 * SSR context or when `window` is undefined).
 */
export function isServer(): boolean {
  const registry = getRegistry();
  const serverCtx = registry.serverProvider?.();
  if (serverCtx !== undefined) {
    return serverCtx.isServer !== false;
  }
  return typeof window === 'undefined';
}

/**
 * Generate a deterministic ID unique within the active SSR/hydration boundary.
 * Outside an SSR/hydration context, falls back to a deterministic counter.
 */
export function createId(prefix = 'c'): string {
  const ctx = getActiveSsrContext();
  if (ctx) {
    return ctx.createId(prefix);
  }
  const registry = getRegistry();
  return `${prefix}-${registry.fallbackIdCounter++}`;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Guard synchronous hydration boundaries against async/Promise callbacks.
 * Attaches a no-op rejection handler to avoid unhandled rejection crashes.
 */
export function assertSyncBoundaryResult<T>(result: T): T {
  if (isPromiseLike(result)) {
    const maybePromise = result as { catch?: (onRejected: () => void) => unknown };
    if (typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
    }
    throw new TypeError('hydrationBoundary() requires a synchronous callback');
  }
  return result;
}

/**
 * Execute `render` inside a scoped hydration boundary so its marker IDs
 * (`<scope>:<id>`) and generated IDs are isolated from sibling boundaries.
 */
export function hydrationBoundary<T>(scope: string, render: () => T): T {
  const ctx = getActiveSsrContext();
  const result = ctx ? ctx.runInBoundary(scope, render) : render();
  return assertSyncBoundaryResult(result);
}
