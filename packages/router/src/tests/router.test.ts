import { BaseComponent, Control } from '@control.ts/control';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { attachRouterLink, createRouterLink, createRouterOutlet } from '../dom';
import { createBrowserHistory } from '../history';
import { defineRoute } from '../matcher';
import { createRouter } from '../router';

class RawControl extends Control<HTMLDivElement> {
  protected _node: HTMLDivElement;
  protected children: Control[] = [];

  constructor(text: string) {
    super();
    this._node = document.createElement('div');
    this._node.textContent = text;
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createRouter', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('lets navigation started by an abort listener win over the aborting navigation', async () => {
    const pending = deferred<void>();
    let redirect: Promise<boolean> | undefined;
    const router = createRouter({
      routes: [
        defineRoute({
          path: '/slow',
          loader: ({ signal }) => {
            signal.addEventListener('abort', () => {
              redirect = router.navigate('/redirect');
            });
            return pending.promise;
          },
          component: () => new RawControl('slow'),
        }),
        defineRoute({ path: '/redirect', component: () => new RawControl('redirect') }),
      ],
    });
    const first = router.navigate('/slow');
    await Promise.resolve();
    const interrupted = router.navigate('/other');
    pending.resolve();
    expect(await first).toBe(false);
    expect(await interrupted).toBe(false);
    expect(await redirect).toBe(true);
    expect(router.getState().path).toBe('/redirect');
    expect(window.location.pathname).toBe('/redirect');
    router.destroy();
  });

  it('settles a failed history write and allows another navigation', async () => {
    const router = createRouter({ routes: [defineRoute({ path: '/', component: () => new RawControl('home') })] });
    await router.navigate('/');
    const home = router.getState().component;
    const pending = router.navigate('/');
    const error = new DOMException('History denied', 'SecurityError');
    vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
      throw error;
    });
    expect(await router.navigate('/other')).toBe(false);
    expect(await pending).toBe(false);
    expect(router.getState()).toMatchObject({ path: '/', isNavigating: false, error });
    expect(router.getState().component).toBe(home);
    expect(await router.navigate('/')).toBe(true);
    expect(router.getState().error).toBeUndefined();
    router.destroy();
  });

  it('matches Unicode links and routes under a base with encoded browser paths', async () => {
    const router = createRouter({
      base: '/app',
      routes: [defineRoute({ path: '/café', component: () => new RawControl('coffee') })],
    });
    const link = createRouterLink(router, { to: '/café', activeClass: 'active' });
    expect(await router.navigate('/café?q=1')).toBe(true);
    expect(router.isActive('/app/caf%C3%A9', true)).toBe(true);
    expect(link.node.getAttribute('aria-current')).toBe('page');
    expect(link.node.classList.contains('active')).toBe(true);
    link.destroy();
    router.destroy();
  });

  it('evicts unseen prefetch keys at expiry and cancels pending cleanup on destroy', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const loader = vi.fn(() => 'data');
    const router = createRouter({
      routes: [defineRoute({ path: '/:id', loader, revalidate: 1, component: () => new RawControl('page') })],
    });
    await router.prefetch('/one');
    await router.prefetch('/two');
    vi.advanceTimersByTime(1001);
    // Rewind wall time to distinguish eviction from a lazy timestamp check.
    vi.setSystemTime(start);
    await router.prefetch('/one');
    await router.prefetch('/two');
    expect(loader).toHaveBeenCalledTimes(4);
    router.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('destroys a raw control exactly once when replacing it with another raw control', async () => {
    const first = new RawControl('first');
    const destroy = vi.spyOn(first, 'destroy');
    const router = createRouter({
      routes: [
        defineRoute({ path: '/', component: () => first }),
        defineRoute({ path: '/next', component: () => new RawControl('second') }),
      ],
    });
    const outlet = createRouterOutlet(router);
    await router.navigate('/');
    await router.navigate('/next');
    expect(outlet.node.textContent).toBe('second');
    expect(destroy).toHaveBeenCalledTimes(1);
    router.destroy();
    outlet.destroy();
  });

  it('uses the injected history for real back and forward traversal without pushing new entries', async () => {
    const history = createBrowserHistory(window);
    const push = vi.spyOn(history, 'push');
    const router = createRouter({
      history,
      routes: [defineRoute({ path: '/:page', component: ({ params }) => new RawControl(params.page) })],
    });
    router.start({ initialNavigation: false });
    await router.navigate('/first?tab=1#title');
    await router.navigate('/second');
    router.back();
    await vi.waitFor(() => expect(router.getState().path).toBe('/first'));
    expect(router.getState().url.hash).toBe('#title');
    expect(router.getState().url.search).toBe('?tab=1');
    router.forward();
    await vi.waitFor(() => expect(router.getState().path).toBe('/second'));
    expect(push).toHaveBeenCalledTimes(2);
    router.destroy();
  });

  it('starts idempotently with replaceState, handles popstate, and cleans up', async () => {
    window.history.replaceState(null, '', '/movies/7?tab=info');
    const pushSpy = vi.spyOn(window.history, 'pushState');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    const routes = [
      defineRoute({
        path: '/',
        component: () => new BaseComponent({ tag: 'div', txt: 'home' }),
      }),
      defineRoute({
        path: '/movies/:id',
        component: ({ params, url }) =>
          new BaseComponent({ tag: 'div', txt: `movie:${params.id}:${url.searchParams.get('tab')}` }),
      }),
    ];

    const router = createRouter({ routes });
    const stop1 = router.start();
    const stop2 = router.start();
    expect(stop1).toBe(stop2);

    await vi.waitFor(() => {
      expect(router.getState().component?.node.textContent).toBe('movie:7:info');
    });
    expect(pushSpy).not.toHaveBeenCalled();
    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/movies/7?tab=info');

    await router.navigate('/');
    expect(router.getState().path).toBe('/');
    expect(pushSpy).toHaveBeenCalledWith(null, '', '/');

    window.history.replaceState(null, '', '/movies/9?tab=cast');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => {
      expect(router.getState().component?.node.textContent).toBe('movie:9:cast');
    });

    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const forwardSpy = vi.spyOn(window.history, 'forward').mockImplementation(() => undefined);
    router.back();
    router.forward();
    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(forwardSpy).toHaveBeenCalledTimes(1);

    stop1();
    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await Promise.resolve();
    expect(router.getState().path).toBe('/movies/9');

    router.destroy();
  });

  it('ignores only trailing slashes when comparing long active paths', async () => {
    const router = createRouter({ routes: [] });
    const path = '/movies' + '/'.repeat(50_000) + 'details';
    await router.navigate(path + '///');
    expect(router.isActive(path, true)).toBe(true);
    expect(router.isActive('/movies/details', true)).toBe(false);
    router.destroy();
  });

  it('supports initialNavigation: false and base path href/isActive', async () => {
    window.history.replaceState(null, '', '/movie-app/movies/42');
    const renderHome = vi.fn(() => new BaseComponent({ tag: 'div', txt: 'home' }));
    const router = createRouter({
      base: '/movie-app/',
      routes: [
        defineRoute({ path: '/', component: renderHome }),
        defineRoute({
          path: '/movies/:id',
          component: ({ params }) => new BaseComponent({ tag: 'div', txt: params.id }),
        }),
      ],
    });

    const stop = router.start({ initialNavigation: false });
    expect(renderHome).not.toHaveBeenCalled();
    expect(router.href('/')).toBe('/movie-app/');
    expect(router.href('/movies/42?x=1')).toBe('/movie-app/movies/42?x=1');

    await router.navigate('/movies/42');
    expect(window.location.pathname).toBe('/movie-app/movies/42');
    expect(router.isActive('/')).toBe(false);
    expect(router.isActive('/movies')).toBe(true);
    expect(router.isActive('/movies', true)).toBe(false);
    expect(router.isActive('/movies/42', true)).toBe(true);
    expect(router.isActive('/movies-2')).toBe(false);

    stop();
    router.destroy();
  });

  it('handles fallback route, unmatched route without fallback, and loader errors', async () => {
    const oldHome = new BaseComponent({ tag: 'div', txt: 'old-home' });
    const oldDestroy = vi.spyOn(oldHome, 'destroy');
    const boom = new Error('loader exploded');

    const router = createRouter({
      routes: [
        defineRoute({ path: '/', component: () => oldHome }),
        defineRoute({
          path: '/fail',
          loader: async () => {
            throw boom;
          },
          component: () => new BaseComponent({ tag: 'div', txt: 'never' }),
        }),
      ],
      fallback: ({ path }) => new BaseComponent({ tag: 'div', txt: `404:${path}` }),
    });

    expect(await router.navigate('/')).toBe(true);
    expect(await router.replace('/missing')).toBe(true);
    expect(oldDestroy).toHaveBeenCalledTimes(1);
    expect(router.getState().component?.node.textContent).toBe('404:/missing');

    expect(await router.navigate('/fail')).toBe(false);
    expect(router.getState().isNavigating).toBe(false);
    expect(router.getState().error).toBe(boom);
    router.destroy();

    const routerNoFallback = createRouter({
      routes: [defineRoute({ path: '/', component: () => new BaseComponent({ tag: 'div', txt: 'home' }) })],
    });
    expect(await routerNoFallback.navigate('/')).toBe(true);
    expect(await routerNoFallback.navigate('/missing')).toBe(false);
    expect(routerNoFallback.getState().component).toBeNull();
    routerNoFallback.destroy();
  });

  it('aborts stale loader navigations and destroys stale async components', async () => {
    const loaderA = deferred<string>();
    const compB = deferred<BaseComponent>();
    const signalEvents: boolean[] = [];
    const renderA = vi.fn(() => new BaseComponent({ tag: 'div', txt: 'A' }));

    const staleB = new BaseComponent({ tag: 'div', txt: 'stale-B' });
    const staleBDestroy = vi.spyOn(staleB, 'destroy');
    const winnerC = new BaseComponent({ tag: 'div', txt: 'winner-C' });

    const router = createRouter({
      routes: [
        defineRoute({
          path: '/a',
          loader: async ({ signal }) => {
            signal.addEventListener('abort', () => signalEvents.push(true));
            return loaderA.promise;
          },
          component: renderA,
        }),
        defineRoute({
          path: '/b',
          component: () => compB.promise,
        }),
        defineRoute({
          path: '/c',
          component: () => winnerC,
        }),
      ],
    });

    const navA = router.navigate('/a');
    await vi.waitFor(() => {
      expect(signalEvents).toEqual([]);
    });

    const navB = router.navigate('/b');
    expect(signalEvents).toEqual([true]);

    loaderA.resolve('done');
    expect(await navA).toBe(false);
    expect(renderA).not.toHaveBeenCalled();

    const navC = router.navigate('/c');
    expect(await navC).toBe(true);
    expect(router.getState().component).toBe(winnerC);

    compB.resolve(staleB);
    expect(await navB).toBe(false);
    expect(staleBDestroy).toHaveBeenCalledTimes(1);
    expect(router.getState().component).toBe(winnerC);

    router.destroy();
  });

  it('destroys components resolving after router.destroy()', async () => {
    const pending = deferred<BaseComponent>();
    const late = new BaseComponent({ tag: 'div', txt: 'late' });
    const lateDestroy = vi.spyOn(late, 'destroy');
    let renderStarted = false;

    const router = createRouter({
      routes: [
        defineRoute({
          path: '/late',
          component: () => {
            renderStarted = true;
            return pending.promise;
          },
        }),
      ],
    });

    const nav = router.navigate('/late');
    await vi.waitFor(() => {
      expect(renderStarted).toBe(true);
    });
    router.destroy();
    pending.resolve(late);

    expect(await nav).toBe(false);
    expect(lateDestroy).toHaveBeenCalledTimes(1);
  });

  it('prefetches preload/loader without calling component(), caches by TTL, and evicts errors', async () => {
    vi.useFakeTimers();
    const preload = vi.fn(async () => undefined);
    const loader = vi.fn(async ({ url }: { url: URL }) => `data:${url.searchParams.get('p')}`);
    const component = vi.fn(({ data }: { data: string }) => new BaseComponent({ tag: 'div', txt: data }));

    const router = createRouter({
      routes: [
        defineRoute({
          path: '/list',
          revalidate: 10,
          preload,
          loader,
          component,
        }),
      ],
    });

    await router.prefetch('/list?p=1');
    expect(preload).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(component).not.toHaveBeenCalled();

    expect(await router.navigate('/list?p=1')).toBe(true);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(component).toHaveBeenCalledTimes(1);
    expect(router.getState().component?.node.textContent).toBe('data:1');

    // Different search param misses cache.
    expect(await router.navigate('/list?p=2')).toBe(true);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(router.getState().component?.node.textContent).toBe('data:2');

    // Advancing past TTL invalidates cache.
    vi.advanceTimersByTime(10_001);
    expect(await router.navigate('/list?p=1')).toBe(true);
    expect(loader).toHaveBeenCalledTimes(3);

    router.destroy();
  });

  it('does not cache failed prefetches or revalidate: 0 routes, and ignores preload rejection', async () => {
    let attempts = 0;
    const zeroLoader = vi.fn(async () => ++attempts);
    const failingLoader = vi.fn(async () => {
      if (failingLoader.mock.calls.length === 1) throw new Error('temp');
      return 'recovered';
    });

    const router = createRouter({
      routes: [
        defineRoute({
          path: '/zero',
          revalidate: 0,
          loader: zeroLoader,
          component: ({ data }) => new BaseComponent({ tag: 'div', txt: String(data) }),
        }),
        defineRoute({
          path: '/flaky',
          preload: async () => {
            throw new Error('preload failed');
          },
          loader: failingLoader,
          component: ({ data }) => new BaseComponent({ tag: 'div', txt: data }),
        }),
      ],
    });

    await router.prefetch('/zero');
    expect(await router.navigate('/zero')).toBe(true);
    expect(zeroLoader).toHaveBeenCalledTimes(2);

    await router.prefetch('/flaky');
    expect(await router.navigate('/flaky')).toBe(true);
    expect(failingLoader).toHaveBeenCalledTimes(2);
    expect(router.getState().component?.node.textContent).toBe('recovered');

    router.destroy();
  });
});

describe('DOM helpers: createRouterOutlet, attachRouterLink, createRouterLink', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('renders BaseComponent and raw Control in outlet, swaps cleanly, and disposes on destroy', async () => {
    const first = new BaseComponent({ tag: 'section', txt: 'first' });
    const firstDestroy = vi.spyOn(first, 'destroy');
    const second = new RawControl('second');
    const secondDestroy = vi.spyOn(second, 'destroy');
    const third = new BaseComponent({ tag: 'main', txt: 'third' });
    const thirdDestroy = vi.spyOn(third, 'destroy');

    const router = createRouter<Control>({
      routes: [
        defineRoute({ path: '/', component: () => first }),
        defineRoute({ path: '/raw', component: () => second }),
        defineRoute({ path: '/third', component: () => third }),
      ],
    });

    const outlet = createRouterOutlet(router, { className: 'outlet' });
    document.body.append(outlet.node);

    await router.navigate('/');
    expect(outlet.node.textContent).toBe('first');
    expect(outlet.node.firstElementChild?.tagName).toBe('SECTION');

    await router.navigate('/raw');
    expect(firstDestroy).toHaveBeenCalledTimes(1);
    expect(outlet.node.textContent).toBe('second');

    await router.navigate('/third');
    expect(secondDestroy).toHaveBeenCalled();
    expect(outlet.node.textContent).toBe('third');

    outlet.destroy();
    expect(thirdDestroy).toHaveBeenCalledTimes(1);

    // Destroying router afterward is idempotent.
    router.destroy();
    expect(thirdDestroy.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('handles router link clicks, modifiers, active state, aria-current, hover prefetch, and cleanup', async () => {
    const loader = vi.fn(async () => 'movies');
    const router = createRouter({
      base: '/app',
      routes: [
        defineRoute({ path: '/', component: () => new BaseComponent({ tag: 'div', txt: 'home' }) }),
        defineRoute({
          path: '/movies',
          loader,
          component: ({ data }) => new BaseComponent({ tag: 'div', txt: data }),
        }),
        defineRoute({
          path: '/movies/:id',
          component: ({ params }) => new BaseComponent({ tag: 'div', txt: params.id }),
        }),
      ],
    });

    const moviesLink = createRouterLink(router, {
      to: '/movies',
      activeClass: 'is-active',
      prefetchOnHover: true,
      txt: 'Movies',
    });
    const exactHomeEl = document.createElement('a');
    const detachHome = attachRouterLink(exactHomeEl, router, {
      to: '/',
      exact: true,
      activeClass: 'active',
    });

    expect(moviesLink.node.getAttribute('href')).toBe('/app/movies');
    expect(exactHomeEl.getAttribute('href')).toBe('/app/');

    // Hover / focus triggers prefetch.
    moviesLink.node.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
    });

    // Plain left-click navigates.
    const plainClick = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    moviesLink.node.dispatchEvent(plainClick);
    expect(plainClick.defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(router.getState().path).toBe('/movies');
    });
    expect(moviesLink.node.getAttribute('aria-current')).toBe('page');
    expect(moviesLink.node.classList.contains('is-active')).toBe(true);
    expect(exactHomeEl.getAttribute('aria-current')).toBeNull();
    expect(exactHomeEl.classList.contains('active')).toBe(false);

    // Modified clicks / middle-click / download / target="_blank" are NOT intercepted.
    for (const init of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      exactHomeEl.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }

    exactHomeEl.target = '_blank';
    const blankEvent = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    exactHomeEl.dispatchEvent(blankEvent);
    expect(blankEvent.defaultPrevented).toBe(false);
    exactHomeEl.target = '';

    exactHomeEl.setAttribute('download', '');
    const dlEvent = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    exactHomeEl.dispatchEvent(dlEvent);
    expect(dlEvent.defaultPrevented).toBe(false);
    exactHomeEl.removeAttribute('download');

    // Non-exact prefix match keeps moviesLink active on /movies/42.
    await router.navigate('/movies/42');
    expect(moviesLink.node.getAttribute('aria-current')).toBe('page');

    // Cleanup stops listeners and subscriptions.
    moviesLink.destroy();
    detachHome();
    await router.navigate('/');
    expect(moviesLink.node.getAttribute('aria-current')).toBe('page');
    expect(exactHomeEl.getAttribute('aria-current')).toBeNull();

    const afterDestroyClick = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true });
    moviesLink.node.dispatchEvent(afterDestroyClick);
    expect(afterDestroyClick.defaultPrevented).toBe(false);

    router.destroy();
  });
});
