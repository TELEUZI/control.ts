import {
  type AnyBaseComponent,
  BaseComponent,
  type Control,
  type PossibleChild,
  type Props,
  type Unsubscribe,
} from '@control.ts/control';

import type { Router, RouterLinkTarget } from './router';

export interface RouterLinkOptions {
  to: string;
  replace?: boolean;
  exact?: boolean;
  activeClass?: string;
  prefetchOnHover?: boolean;
}

export type RouterLinkProps = Omit<Props<HTMLAnchorElement>, 'tag'> & RouterLinkOptions;

/** @internal Shared outlet binding reused by both core and signals outlets. */
export function bindRouterOutlet<TComponent extends Control>(
  outlet: AnyBaseComponent,
  router: Router<TComponent>,
): Unsubscribe {
  let active: TComponent | null = null;

  const render = (next: TComponent | null): void => {
    if (next === active) return;

    const previous = active;
    active = next;

    if (previous) {
      if (previous instanceof BaseComponent) {
        previous.remove();
      } else {
        previous.node.remove();
      }
    }

    if (!next) return;

    if (next instanceof BaseComponent) {
      outlet.append(next);
    } else {
      // The router owns teardown. mount() would also destroy the outgoing control.
      next.appendTo(outlet.node);
    }
  };

  render(router.getState().component);
  const unsubscribe = router.subscribe((nextState) => {
    render(nextState.component);
  });
  outlet.subscribe(unsubscribe);
  return unsubscribe;
}

export const createRouterOutlet = /* @__PURE__ */ function createRouterOutlet<TComponent extends Control = Control>(
  router: Router<TComponent>,
  props: Props<HTMLElement> = {},
): BaseComponent<HTMLElement> {
  const outlet = new BaseComponent<HTMLElement>(props);
  bindRouterOutlet(outlet as AnyBaseComponent, router);
  return outlet;
};

export function attachRouterLink(
  target: Control<HTMLAnchorElement> | HTMLAnchorElement,
  router: RouterLinkTarget,
  options: RouterLinkOptions,
): Unsubscribe {
  const isElement = target instanceof HTMLElement;
  const anchor = isElement ? target : target.node;
  anchor.href = router.href(options.to);

  const onClick = (event: MouseEvent): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      anchor.hasAttribute('download') ||
      (anchor.target && anchor.target !== '_self')
    ) {
      return;
    }
    event.preventDefault();
    void router.navigate(options.to, { replace: options.replace });
  };

  const onPrefetch = options.prefetchOnHover
    ? (): void => {
        void router.prefetch(options.to);
      }
    : undefined;

  const syncActive = (): void => {
    const isActive = router.isActive(options.to, options.exact);
    if (isActive) {
      anchor.setAttribute('aria-current', 'page');
    } else {
      anchor.removeAttribute('aria-current');
    }
    if (options.activeClass) {
      anchor.classList.toggle(options.activeClass, isActive);
    }
  };

  anchor.addEventListener('click', onClick);
  if (onPrefetch) {
    anchor.addEventListener('mouseenter', onPrefetch);
    anchor.addEventListener('focus', onPrefetch);
  }
  syncActive();
  const unsubscribeRouter = router.subscribe(syncActive);

  let alive = true;
  const cleanup: Unsubscribe = () => {
    if (!alive) return;
    alive = false;
    anchor.removeEventListener('click', onClick);
    if (onPrefetch) {
      anchor.removeEventListener('mouseenter', onPrefetch);
      anchor.removeEventListener('focus', onPrefetch);
    }
    unsubscribeRouter();
  };

  if (!isElement) {
    target.subscribe(cleanup);
  }

  return cleanup;
}

export const createRouterLink = /* @__PURE__ */ function createRouterLink(
  router: RouterLinkTarget,
  props: RouterLinkProps,
  ...children: (BaseComponent | HTMLElement | null)[]
): BaseComponent<HTMLAnchorElement> {
  const { to, replace, exact, activeClass, prefetchOnHover, ...rest } = props;
  const link = new BaseComponent<HTMLAnchorElement>(
    { ...rest, tag: 'a' },
    ...(children as PossibleChild<HTMLAnchorElement, AnyBaseComponent>[]),
  );
  attachRouterLink(link, router, { to, replace, exact, activeClass, prefetchOnHover });
  return link;
};
