import type { Unsubscribe } from '@control.ts/control';

export interface RouterHistory {
  /** Return the current absolute URL, including the router base. */
  current(): URL;
  push(href: string, state: unknown): void;
  replace(href: string, state: unknown): void;
  back(): void;
  forward(): void;
  /** Notify only on external traversal. Router writes must not trigger this listener. */
  listen(listener: () => void): Unsubscribe;
}

export function createBrowserHistory(win: Window): RouterHistory {
  return {
    current: () => new URL(win.location.href),
    push: (href, state) => win.history.pushState(state, '', href),
    replace: (href, state) => win.history.replaceState(state, '', href),
    back: () => win.history.back(),
    forward: () => win.history.forward(),
    listen(listener) {
      win.addEventListener('popstate', listener);
      return () => win.removeEventListener('popstate', listener);
    },
  };
}

export function defaultHistory(win: Window | undefined = globalThis.window): RouterHistory | undefined {
  return win && createBrowserHistory(win);
}
