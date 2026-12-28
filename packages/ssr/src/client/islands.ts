import type { Control } from '@control.ts/control';

import type { DataSerializer, IslandTrigger } from '../shared/types';
import { type HydrateOptions, hydrateWithScope } from './hydrate';
import { destroyIfControl } from './hydration/session';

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
  let destroyed = false;

  const hydrateElement = (el: HTMLElement, name: string, renderer: IslandRenderer): void => {
    if (destroyed) return;
    const rawProps = el.getAttribute('data-island-props');
    const props =
      rawProps === null ? undefined : options.serializer ? options.serializer.parse(rawProps) : JSON.parse(rawProps);
    const scope = el.getAttribute('data-island-scope') ?? `i:${name}`;
    const result = hydrateWithScope(
      el,
      () => renderer(props),
      {
        ...options,
        document: options.document ?? el.ownerDocument,
        stopEventReplay: false,
      },
      scope,
    );
    if (destroyed) {
      claimedIslands.delete(el);
      destroyIfControl(result.app);
      return;
    }
    claimedIslands.add(el);
    hydrated.set(el, result.app);
  };

  const release = (el: HTMLElement): void => {
    if (claimed.delete(el) && !hydrated.has(el)) claimedIslands.delete(el);
  };

  const fail = (error: unknown, el: HTMLElement, name: string): void => {
    release(el);
    if (options.onError) options.onError(error, el, name);
    else console.error(error);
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
      if (started || stopped || destroyed) return;
      if (!isInRoot(root, el)) return release(el);
      started = true;

      let loaded: ReturnType<IslandLoader>;
      try {
        loaded = loader();
      } catch (error) {
        fail(error, el, name);
        return;
      }

      if (stopped || destroyed) return;

      if (typeof loaded === 'function') {
        dequeueEvent(inFlightEvent);
        try {
          hydrateElement(el, name, loaded);
        } catch (error) {
          fail(error, el, name);
        }
        return;
      }

      void Promise.resolve(loaded).then(
        (mod) => {
          if (stopped || destroyed) return;
          if (!isInRoot(root, el)) return release(el);
          try {
            const renderer = typeof mod === 'function' ? mod : mod?.default;
            if (typeof renderer !== 'function') {
              throw new TypeError(`Island "${name}" did not resolve to a renderer function`);
            }
            hydrateElement(el, name, renderer);
          } catch (error) {
            fail(error, el, name);
          }
        },
        (error: unknown) => {
          if (stopped || destroyed) return;
          fail(error, el, name);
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
    for (const el of claimed) release(el);
  };

  return {
    hydrated,
    stop,
    destroy(): void {
      destroyed = true;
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
