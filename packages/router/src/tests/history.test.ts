// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { createRouter, type RouterHistory } from '../index';

describe('history outside a browser', () => {
  it('keeps programmatic navigation available without a history implementation', async () => {
    const router = createRouter({ routes: [], origin: 'https://example.org' });
    const stop = router.start();
    await router.navigate('/movies?q=one#results');
    expect(router.getState().url.href).toBe('https://example.org/movies?q=one#results');
    router.back();
    router.forward();
    stop();
    router.destroy();
  });

  it('delegates writes and traversal, reads external changes without echoing them, and releases listeners', async () => {
    let url = new URL('https://example.org/app/start?q=1#top');
    const listeners = new Set<() => void>();
    const unsubscribe = vi.fn((listener: () => void) => listeners.delete(listener));
    const write = (href: string) => {
      url = new URL(href, url);
    };
    const history: RouterHistory = {
      current: () => url,
      push: vi.fn(write),
      replace: vi.fn(write),
      back: vi.fn(),
      forward: vi.fn(),
      listen(listener) {
        listeners.add(listener);
        return () => unsubscribe(listener);
      },
    };
    const router = createRouter({ routes: [], base: '/app/', history });
    expect(router.getState().path).toBe('/start');
    const stop = router.start();
    expect(router.start()).toBe(stop);
    expect(history.replace).toHaveBeenCalledWith('/app/start?q=1#top', null);
    await router.navigate('/next', { state: { page: 2 } });
    expect(history.push).toHaveBeenCalledWith('/app/next', { page: 2 });
    await router.replace('/end', 3);
    expect(history.replace).toHaveBeenCalledWith('/app/end', 3);
    router.back();
    router.forward();
    expect(history.back).toHaveBeenCalledOnce();
    expect(history.forward).toHaveBeenCalledOnce();

    write('/app/external?q=2#more');
    for (const listener of listeners) listener();
    expect(router.getState().url.href).toBe('https://example.org/app/external?q=2#more');
    expect(router.getState().path).toBe('/external');
    expect(history.push).toHaveBeenCalledOnce();
    expect(history.replace).toHaveBeenCalledTimes(2);

    stop();
    router.start({ initialNavigation: false });
    stop();
    expect(listeners.size).toBe(1);
    router.destroy();
    router.start();
    expect(listeners.size).toBe(0);
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });
});
