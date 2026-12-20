import type { AnyBaseComponent, Control } from '@control.ts/control';
import {
  $,
  $$,
  BaseComponent,
  type BaseComponentChild,
  type ReadonlySignal,
  type SignalProps,
} from '@control.ts/signals';

import { attachRouterLink, bindRouterOutlet, type RouterLinkOptions } from './dom';
import type { AnyRoute, RouteComponent } from './matcher';
import { createRouter, type Router, type RouterLinkTarget, type RouterOptions, type RouterState } from './router';

export interface SignalRouter<TComponent extends Control = BaseComponent> extends Router<TComponent> {
  readonly state$: ReadonlySignal<RouterState<TComponent>>;
  readonly path$: ReadonlySignal<string>;
  readonly url$: ReadonlySignal<URL>;
  readonly params$: ReadonlySignal<Record<string, string>>;
  readonly component$: ReadonlySignal<TComponent | null>;
  readonly isNavigating$: ReadonlySignal<boolean>;
  readonly error$: ReadonlySignal<unknown>;
  isActive$(to: string, exact?: boolean): ReadonlySignal<boolean>;
}

export type SignalRouterLinkProps = Omit<SignalProps<HTMLAnchorElement>, 'tag'> & RouterLinkOptions;

export function createSignalRouter<TComponent extends Control = BaseComponent>(
  options: RouterOptions<TComponent>,
): SignalRouter<TComponent>;
export function createSignalRouter<TRoutes extends readonly AnyRoute[]>(
  options: Omit<RouterOptions<RouteComponent<TRoutes[number]>>, 'routes'> & { routes: TRoutes },
): SignalRouter<RouteComponent<TRoutes[number]>>;
export function createSignalRouter<TComponent extends Control = BaseComponent>(
  options: RouterOptions<TComponent>,
): SignalRouter<TComponent> {
  const router = createRouter(options);
  const state$ = $(router.getState());
  const path$ = $$(() => state$.value.path);
  const url$ = $$(() => state$.value.url);
  const params$ = $$(() => state$.value.params);
  const component$ = $$(() => state$.value.component);
  const isNavigating$ = $$(() => state$.value.isNavigating);
  const error$ = $$(() => state$.value.error);

  router.subscribe((next) => {
    state$.value = next;
  });

  return {
    ...router,
    state$,
    path$,
    url$,
    params$,
    component$,
    isNavigating$,
    error$,
    isActive$(to, exact) {
      return $$(() => {
        void path$.value;
        return router.isActive(to, exact);
      });
    },
    destroy() {
      try {
        router.destroy();
      } finally {
        state$.value = router.getState();
      }
    },
  };
}

export const RouterOutlet$ = /* @__PURE__ */ function RouterOutlet$<TComponent extends Control = BaseComponent>(
  router: SignalRouter<TComponent> | Router<TComponent>,
  props: SignalProps<HTMLElement> = {},
): BaseComponent<HTMLElement> {
  const outlet = new BaseComponent<HTMLElement>(props);
  bindRouterOutlet(outlet as AnyBaseComponent, router);
  return outlet;
};

export const RouterLink$ = /* @__PURE__ */ function RouterLink$(
  router: RouterLinkTarget,
  props: SignalRouterLinkProps,
  ...children: BaseComponentChild<HTMLElement>[]
): BaseComponent<HTMLAnchorElement> {
  const { to, replace, exact, activeClass, prefetchOnHover, ...rest } = props;
  const link = new BaseComponent<HTMLAnchorElement>({ ...rest, tag: 'a' }, ...children);
  attachRouterLink(link, router, { to, replace, exact, activeClass, prefetchOnHover });
  return link;
};
