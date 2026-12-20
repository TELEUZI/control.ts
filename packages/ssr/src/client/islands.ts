import type { Control } from '@control.ts/control';

import { hydrationBoundary } from '../shared/context';
import type { DataSerializer, IslandTrigger } from '../shared/types';
import { destroyIfControl, hydrate, type HydrateOptions } from './hydrate';

export type IslandRenderer = (props: unknown) => Control | HTMLElement;

export type IslandLoader = () => Promise<IslandRenderer | { default: IslandRenderer }> | IslandRenderer;

export interface HydrateIslandsOptions extends Omit<HydrateOptions, 'stopEventReplay'> {
  /** Root node to scan for `[data-control-island]` elements. Defaults to `options.document ?? document`. */
  root?: ParentNode;
  /** Optional custom serializer (e.g. `devalue` / `superjson`) matching `renderIsland()`. */
  serializer?: DataSerializer;
  /** Called if parsing props, loading, or hydrating an island throws or rejects. */
  onError?: (error: unknown, element: HTMLElement, name: string) => void;
}

export interface IslandsController {
  /** Map of island container elements to their hydrated root instance. */
  readonly hydrated: ReadonlyMap<HTMLElement, Control | HTMLElement>;
  /** Cancel all pending island triggers without destroying already-hydrated islands. */
  stop(): void;
  /** Cancel pending triggers and destroy every hydrated `Control` island. */
  destroy(): void;
}

const INTERACTION_EVENTS = ['pointerdown', 'focusin', 'keydown'] as const;
const claimedIslands = new WeakSet<HTMLElement>();

function parseIslandProps(el: HTMLElement, serializer?: DataSerializer): unknown {
  const raw = el.getAttribute('data-island-props');
  if (raw === null) return undefined;
  return serializer ? serializer.parse(raw) : JSON.parse(raw);
}

function dequeueEvent(event: Event | undefined): void {
  if (!event || typeof window === 'undefined') return;
  const q = (window as unknown as { __CONTROL_EVENT_REPLAY__?: { queue?: unknown[] } }).__CONTROL_EVENT_REPLAY__?.queue;
  if (!Array.isArray(q)) return;
  const idx = q.indexOf(event);
  if (idx !== -1) q.splice(idx, 1);
}

function isInRoot(root: ParentNode, el: HTMLElement): boolean {
  return typeof (root as Node).contains === 'function' ? (root as Node).contains(el) : el.isConnected;
}

function hydrateElement(
  el: HTMLElement,
  name: string,
  renderer: IslandRenderer,
  options: HydrateIslandsOptions,
  hydrated: Map<HTMLElement, Control | HTMLElement>,
): void {
  const props = parseIslandProps(el, options.serializer);
  const scope = el.getAttribute('data-island-scope') ?? `i:${name}`;
  const result = hydrate(el, () => hydrationBoundary(scope, () => renderer(props)), {
    mismatchStrategy: options.mismatchStrategy,
    onMismatch: options.onMismatch,
    onFallback: options.onFallback,
    document: options.document ?? el.ownerDocument,
    stopEventReplay: false,
  });
  hydrated.set(el, result.app);
}

/**
 * Scan `root` for `[data-control-island]` containers and hydrate each according
 * to its `data-hydrate` trigger (`load`, `visible`, `idle`, `media`, `interaction`).
 */
export function hydrateIslands(
  registry: Record<string, IslandLoader>,
  options: HydrateIslandsOptions = {},
): IslandsController {
  const root = options.root ?? options.document ?? document;
  const hydrated = new Map<HTMLElement, Control | HTMLElement>();
  const claimed = new Set<HTMLElement>();
  const cleanups: Array<() => void> = [];
  let stopped = false;

  const reportError = (error: unknown, el: HTMLElement, name: string): void => {
    if (options.onError) {
      options.onError(error, el, name);
    } else {
      console.error(error);
    }
  };

  const nodes = root.querySelectorAll<HTMLElement>('[data-control-island]');
  for (const el of nodes) {
    if (claimedIslands.has(el)) continue;
    const name = el.getAttribute('data-control-island');
    if (!name || !Object.prototype.hasOwnProperty.call(registry, name)) continue;
    const loader = registry[name];
    if (typeof loader !== 'function') continue;

    claimedIslands.add(el);
    claimed.add(el);

    let started = false;
    const run = (inFlightEvent?: Event): void => {
      if (started || stopped || !isInRoot(root, el)) return;
      started = true;

      let loaded: ReturnType<IslandLoader>;
      try {
        loaded = loader();
      } catch (error) {
        reportError(error, el, name);
        return;
      }

      if (typeof loaded === 'function') {
        dequeueEvent(inFlightEvent);
        try {
          hydrateElement(el, name, loaded, options, hydrated);
        } catch (error) {
          reportError(error, el, name);
        }
        return;
      }

      void Promise.resolve(loaded).then(
        (mod) => {
          if (stopped || !isInRoot(root, el)) return;
          try {
            const renderer = typeof mod === 'function' ? mod : mod?.default;
            if (typeof renderer !== 'function') {
              throw new TypeError(`Island "${name}" did not resolve to a renderer function`);
            }
            hydrateElement(el, name, renderer, options, hydrated);
          } catch (error) {
            reportError(error, el, name);
          }
        },
        (error: unknown) => {
          reportError(error, el, name);
        },
      );
    };

    const trigger = (el.getAttribute('data-hydrate') ?? 'load') as IslandTrigger;
    if (trigger === 'visible' && typeof IntersectionObserver === 'function') {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          run();
        }
      });
      observer.observe(el);
      cleanups.push(() => observer.disconnect());
    } else if (trigger === 'idle') {
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(() => run());
        cleanups.push(() => {
          if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id);
        });
      } else {
        const id = setTimeout(() => run(), 1);
        cleanups.push(() => clearTimeout(id));
      }
    } else if (trigger === 'media') {
      const query = el.getAttribute('data-hydrate-media');
      if (!query || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        run();
      } else {
        const mql = window.matchMedia(query);
        if (mql.matches) {
          run();
        } else {
          const onChange = (event: MediaQueryListEvent): void => {
            if (event.matches) {
              mql.removeEventListener('change', onChange);
              run();
            }
          };
          mql.addEventListener('change', onChange);
          cleanups.push(() => mql.removeEventListener('change', onChange));
        }
      }
    } else if (trigger === 'interaction') {
      const onInteract = (event: Event): void => {
        detach();
        run(event);
      };
      const detach = (): void => {
        for (const ev of INTERACTION_EVENTS) {
          el.removeEventListener(ev, onInteract, true);
        }
      };
      for (const ev of INTERACTION_EVENTS) {
        el.addEventListener(ev, onInteract, { capture: true, passive: true });
      }
      cleanups.push(detach);
    } else {
      run();
    }
  }

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    for (const el of claimed) {
      if (!hydrated.has(el)) claimedIslands.delete(el);
    }
  };

  return {
    hydrated,
    stop,
    destroy(): void {
      stop();
      let firstError: unknown;
      let hasError = false;
      for (const [el, app] of hydrated) {
        claimedIslands.delete(el);
        try {
          destroyIfControl(app);
        } catch (error) {
          if (!hasError) {
            hasError = true;
            firstError = error;
          }
        }
      }
      hydrated.clear();
      claimed.clear();
      if (hasError) throw firstError;
    },
  };
}
