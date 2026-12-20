import { $, BaseComponent, effect } from '@control.ts/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defineRoute } from '../matcher';
import { createSignalRouter, RouterLink$, RouterOutlet$ } from '../signals';

describe('@control.ts/router/signals', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('publishes the final snapshot when destroyed during navigation', async () => {
    const router = createSignalRouter({
      routes: [defineRoute({ path: '/', component: () => new BaseComponent({}) })],
    });
    await router.navigate('/');
    const pending = router.navigate('/');
    expect(router.component$.value).not.toBeNull();
    expect(router.isNavigating$.value).toBe(true);
    router.destroy();
    expect(await pending).toBe(false);
    expect(router.state$.value).toBe(router.getState());
    expect(router.component$.value).toBeNull();
    expect(router.isNavigating$.value).toBe(false);
  });

  it('exposes reactive signals, batches transitions, and updates RouterOutlet$ and RouterLink$', async () => {
    const label$ = $('Movies');
    const router = createSignalRouter({
      routes: [
        defineRoute({
          path: '/',
          component: () => new BaseComponent({ tag: 'div', txt: 'home' }),
        }),
        defineRoute({
          path: '/movies/:id',
          component: ({ params }) => new BaseComponent({ tag: 'div', txt: `movie:${params.id}` }),
        }),
      ],
    });

    const isMoviesActive$ = router.isActive$('/movies');
    const snapshots: Array<{ path: string; id: string | undefined; navigating: boolean; active: boolean }> = [];
    const disposeEffect = effect(() => {
      snapshots.push({
        path: router.path$.value,
        id: router.params$.value.id,
        navigating: router.isNavigating$.value,
        active: isMoviesActive$.value,
      });
    });

    const outlet = RouterOutlet$(router, { className: 'signal-outlet' });
    const link = RouterLink$(router, { to: '/movies/42', activeClass: 'active', txt: label$ });
    document.body.append(outlet.node, link.node);

    await router.navigate('/movies/42');
    expect(router.path$.value).toBe('/movies/42');
    expect(router.url$.value.pathname).toBe('/movies/42');
    expect(router.params$.value).toEqual({ id: '42' });
    expect(router.isNavigating$.value).toBe(false);
    expect(router.error$.value).toBeUndefined();
    expect(isMoviesActive$.value).toBe(true);
    expect(outlet.node.textContent).toBe('movie:42');
    expect(link.node.getAttribute('aria-current')).toBe('page');
    expect(link.node.classList.contains('active')).toBe(true);
    expect(link.node.textContent).toBe('Movies');

    label$.value = 'Watch Movie';
    expect(link.node.textContent).toBe('Watch Movie');

    const last = snapshots[snapshots.length - 1];
    expect(last).toEqual({ path: '/movies/42', id: '42', navigating: false, active: true });

    const activeComp = router.component$.value;
    expect(activeComp).not.toBeNull();
    const destroySpy = activeComp ? vi.spyOn(activeComp, 'destroy') : undefined;

    link.destroy();
    outlet.destroy();
    label$.value = 'After Destroy';
    expect(link.node.textContent).toBe('Watch Movie');

    await router.navigate('/');
    expect(outlet.node.textContent).toBe('');
    expect(destroySpy).toHaveBeenCalled();

    disposeEffect();
    router.destroy();
  });

  it('does not spuriously re-run path$ or isActive$ effects when only isNavigating changes', async () => {
    let resolveLoader!: (value: string) => void;
    const router = createSignalRouter({
      routes: [
        defineRoute({
          path: '/',
          component: () => new BaseComponent({ tag: 'div', txt: 'home' }),
        }),
        defineRoute({
          path: '/async',
          loader: () =>
            new Promise<string>((resolve) => {
              resolveLoader = resolve;
            }),
          component: ({ data }) => new BaseComponent({ tag: 'div', txt: data }),
        }),
      ],
    });

    const isAsyncActive$ = router.isActive$('/async');
    const seenPaths: string[] = [];
    const seenActive: boolean[] = [];
    const seenNavigating: boolean[] = [];

    const stopPath = effect(() => {
      seenPaths.push(router.path$.value);
    });
    const stopActive = effect(() => {
      seenActive.push(isAsyncActive$.value);
    });
    const stopNavigating = effect(() => {
      seenNavigating.push(router.isNavigating$.value);
    });

    expect(seenPaths).toEqual(['/']);
    expect(seenActive).toEqual([false]);
    expect(seenNavigating).toEqual([false]);

    const nav = router.navigate('/async');
    await vi.waitFor(() => {
      expect(seenNavigating).toEqual([false, true]);
    });
    // While navigating (before commit), path$ and isActive$ have NOT changed.
    expect(seenPaths).toEqual(['/']);
    expect(seenActive).toEqual([false]);

    resolveLoader('loaded');
    await nav;

    expect(seenPaths).toEqual(['/', '/async']);
    expect(seenActive).toEqual([false, true]);
    expect(seenNavigating).toEqual([false, true, false]);

    // Navigating to the same route flips isNavigating true -> false without re-running path$ / isActive$.
    const reload = router.navigate('/async');
    await vi.waitFor(() => {
      expect(seenNavigating).toEqual([false, true, false, true]);
    });
    resolveLoader('reloaded');
    await reload;

    expect(seenPaths).toEqual(['/', '/async']);
    expect(seenActive).toEqual([false, true]);
    expect(seenNavigating).toEqual([false, true, false, true, false]);

    stopPath();
    stopActive();
    stopNavigating();
    router.destroy();
  });
});
