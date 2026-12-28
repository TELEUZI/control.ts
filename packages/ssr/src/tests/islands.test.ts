// @vitest-environment jsdom
import { $, $$, button$, div$, input$, label$ } from '@control.ts/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hydrateIslands, replayQueuedEvents } from '../client';
import { createId } from '../index';
import { createRenderContext, renderEventReplayScript, renderIsland } from '../server';

function resetGlobals(): void {
  const win = window as unknown as {
    __CONTROL_EVENT_REPLAY__?: { queue: Event[]; stop: () => void };
    __CONTROL_EVENT_QUEUE__?: Event[];
  };
  win.__CONTROL_EVENT_REPLAY__?.stop();
  delete win.__CONTROL_EVENT_REPLAY__;
  delete win.__CONTROL_EVENT_QUEUE__;
}

function makeCounter(props: unknown) {
  const initial = (props as { initial?: number } | undefined)?.initial ?? 0;
  const count = $(initial);
  return button$({
    className: 'counter',
    txt: $$(() => `Count: ${count.value}`),
    onclick: () => {
      count.value++;
    },
  });
}

afterEach(() => {
  document.body.innerHTML = '';
  resetGlobals();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('hydrateIslands (@control.ts/ssr/client)', () => {
  it('hydrates load islands immediately (sync and async default export) and preserves DOM identity', async () => {
    const syncIsland = renderIsland('sync-counter', () => makeCounter({ initial: 5 }), {
      hydrate: 'load',
      props: { initial: 5 },
    });
    const asyncIsland = renderIsland('async-counter', () => makeCounter({ initial: 10 }), {
      hydrate: 'load',
      props: { initial: 10 },
    });

    document.body.innerHTML = syncIsland.html + asyncIsland.html;
    const [syncEl, asyncEl] = Array.from(document.querySelectorAll<HTMLElement>('[data-control-island]'));
    const serverSyncBtn = syncEl!.querySelector('button') as HTMLButtonElement;
    const serverAsyncBtn = asyncEl!.querySelector('button') as HTMLButtonElement;

    const controller = hydrateIslands({
      'sync-counter': () => makeCounter,
      'async-counter': async () => ({ default: makeCounter }),
    });

    expect(controller.hydrated.has(syncEl!)).toBe(true);
    serverSyncBtn.click();
    expect(serverSyncBtn.textContent).toBe('Count: 6');

    await Promise.resolve();
    await Promise.resolve();
    expect(controller.hydrated.has(asyncEl!)).toBe(true);
    serverAsyncBtn.click();
    expect(serverAsyncBtn.textContent).toBe('Count: 11');
    expect(asyncEl!.querySelector('button')).toBe(serverAsyncBtn);
    expect(document.querySelectorAll('[data-ch]').length).toBe(0);

    controller.destroy();
  });

  it('supports visible trigger with IntersectionObserver and falls back immediately when unavailable', () => {
    const { html } = renderIsland('vis', () => makeCounter({ initial: 1 }), {
      hydrate: 'visible',
      props: { initial: 1 },
    });
    document.body.innerHTML = html;
    const islandEl = document.querySelector<HTMLElement>('[data-control-island]')!;

    let callback: IntersectionObserverCallback | undefined;
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      public observe() {}
      public disconnect = disconnect;
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);

    const controller = hydrateIslands({ vis: () => makeCounter });
    expect(controller.hydrated.size).toBe(0);

    callback?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(controller.hydrated.size).toBe(0);

    callback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(controller.hydrated.has(islandEl)).toBe(true);
    controller.destroy();

    // Fallback when IntersectionObserver is unavailable
    vi.stubGlobal('IntersectionObserver', undefined);
    document.body.innerHTML = html;
    const fallbackEl = document.querySelector<HTMLElement>('[data-control-island]')!;
    const fallbackCtrl = hydrateIslands({ vis: () => makeCounter });
    expect(fallbackCtrl.hydrated.has(fallbackEl)).toBe(true);
    fallbackCtrl.destroy();
  });

  it('supports idle trigger with requestIdleCallback and setTimeout fallback', () => {
    const { html } = renderIsland('idle-box', () => makeCounter({ initial: 2 }), {
      hydrate: 'idle',
      props: { initial: 2 },
    });
    document.body.innerHTML = html;
    const el = document.querySelector<HTMLElement>('[data-control-island]')!;

    let idleCb: (() => void) | undefined;
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCb = cb;
      return 42;
    });
    vi.stubGlobal('cancelIdleCallback', cancel);

    const ctrl = hydrateIslands({ 'idle-box': () => makeCounter });
    expect(ctrl.hydrated.size).toBe(0);
    idleCb?.();
    expect(ctrl.hydrated.has(el)).toBe(true);
    ctrl.stop();

    // setTimeout fallback
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    document.body.innerHTML = html;
    const fallbackEl = document.querySelector<HTMLElement>('[data-control-island]')!;
    const fallbackCtrl = hydrateIslands({ 'idle-box': () => makeCounter });
    expect(fallbackCtrl.hydrated.size).toBe(0);
    vi.advanceTimersByTime(5);
    expect(fallbackCtrl.hydrated.has(fallbackEl)).toBe(true);
    fallbackCtrl.destroy();
  });

  it('supports media trigger with immediate match and deferred change event', () => {
    const { html } = renderIsland('mq', () => makeCounter({ initial: 3 }), {
      hydrate: 'media',
      media: '(min-width: 768px)',
      props: { initial: 3 },
    });
    document.body.innerHTML = html;
    const el = document.querySelector<HTMLElement>('[data-control-island]')!;

    let changeHandler: ((event: MediaQueryListEvent) => void) | undefined;
    const removeListener = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: (_type: string, handler: (event: MediaQueryListEvent) => void) => {
        changeHandler = handler;
      },
      removeEventListener: removeListener,
    });

    const ctrl = hydrateIslands({ mq: () => makeCounter });
    expect(ctrl.hydrated.size).toBe(0);

    changeHandler?.({ matches: true } as MediaQueryListEvent);
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(ctrl.hydrated.has(el)).toBe(true);
    ctrl.destroy();
  });

  it('supports interaction trigger and preserves queued events for other islands', () => {
    const scriptTag = renderEventReplayScript(['click']);
    const tpl = document.createElement('template');
    tpl.innerHTML = scriptTag;
    new Function(tpl.content.querySelector('script')?.textContent ?? '')();

    const a = renderIsland('a', () => makeCounter({ initial: 0 }), {
      hydrate: 'interaction',
      props: { initial: 0 },
    });
    const b = renderIsland('b', () => makeCounter({ initial: 0 }), {
      hydrate: 'interaction',
      props: { initial: 0 },
    });
    document.body.innerHTML = a.html + b.html;
    const [elA, elB] = Array.from(document.querySelectorAll<HTMLElement>('[data-control-island]'));
    const btnA = elA!.querySelector('button') as HTMLButtonElement;
    const btnB = elB!.querySelector('button') as HTMLButtonElement;

    // Queue pre-hydration clicks on both islands.
    btnA.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    btnB.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const ctrl = hydrateIslands(
      {
        a: () => makeCounter,
        b: () => makeCounter,
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(ctrl.hydrated.size).toBe(0);

    // Interact with island A: hydrates A and replays ONLY A's click.
    btnA.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(ctrl.hydrated.has(elA!)).toBe(true);
    expect(ctrl.hydrated.has(elB!)).toBe(false);
    expect(btnA.textContent).toBe('Count: 1');
    expect(btnB.textContent).toBe('Count: 0');

    // Interact with island B via focusin: replays B's queued click.
    btnB.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(ctrl.hydrated.has(elB!)).toBe(true);
    expect(btnB.textContent).toBe('Count: 1');
    ctrl.destroy();
  });

  it('supports custom serializer for data-island-props', () => {
    const serializer = {
      factor: 10,
      stringify(value: unknown) {
        return JSON.stringify(value);
      },
      parse(this: { factor: number }, raw: string) {
        const parsed = JSON.parse(raw) as { initial: number };
        return { initial: parsed.initial * this.factor };
      },
    };
    const { html } = renderIsland('scaled', () => makeCounter({ initial: 20 }), {
      hydrate: 'load',
      props: { initial: 2 },
      serializer,
    });
    document.body.innerHTML = html;
    const btn = document.querySelector('button') as HTMLButtonElement;

    const ctrl = hydrateIslands({ scaled: () => makeCounter }, { serializer });
    btn.click();
    expect(btn.textContent).toBe('Count: 21');
    ctrl.destroy();
  });

  it('stop() cancels pending triggers and async completions without destroying hydrated islands', async () => {
    let resolveAsync!: (fn: typeof makeCounter) => void;
    const syncHtml = renderIsland('s', () => makeCounter({ initial: 0 }), { hydrate: 'load' }).html;
    const asyncHtml = renderIsland('a', () => makeCounter({ initial: 0 }), { hydrate: 'load' }).html;
    const idleHtml = renderIsland('i', () => makeCounter({ initial: 0 }), { hydrate: 'idle' }).html;
    document.body.innerHTML = syncHtml + asyncHtml + idleHtml;

    const cancelIdle = vi.fn();
    vi.stubGlobal('requestIdleCallback', () => 99);
    vi.stubGlobal('cancelIdleCallback', cancelIdle);

    const ctrl = hydrateIslands({
      s: () => makeCounter,
      a: () => new Promise<typeof makeCounter>((r) => (resolveAsync = r)),
      i: () => makeCounter,
    });

    const syncBtn = document.querySelector('[data-control-island="s"] button') as HTMLButtonElement;
    expect(ctrl.hydrated.size).toBe(1);

    ctrl.stop();
    expect(cancelIdle).toHaveBeenCalledWith(99);

    // Resolving async loader after stop() must not hydrate.
    resolveAsync(makeCounter);
    await Promise.resolve();
    expect(ctrl.hydrated.size).toBe(1);

    // Already-hydrated island stays interactive after stop().
    syncBtn.click();
    expect(syncBtn.textContent).toBe('Count: 1');

    // destroy() tears down hydrated islands.
    ctrl.destroy();
    expect(ctrl.hydrated.size).toBe(0);
    syncBtn.click();
    expect(syncBtn.textContent).toBe('Count: 1');
  });

  it('ignores prototype keys, reports malformed props and rejected loaders to onError, prevents double-hydration, and skips detached async islands', async () => {
    const good = renderIsland('good', () => makeCounter({ initial: 1 }), {
      hydrate: 'load',
      props: { initial: 1 },
    }).html;
    const badProps = `<div data-control-island="bad-props" data-hydrate="load" data-island-props="{bad"><button data-ch="i:bad-props:0">x</button></div>`;
    const rejected = renderIsland('reject', () => makeCounter({ initial: 0 }), { hydrate: 'load' }).html;
    const detached = renderIsland('detached', () => makeCounter({ initial: 0 }), { hydrate: 'load' }).html;
    const proto = `<div data-control-island="toString" data-hydrate="load"><p data-ch="i:toString:0">hi</p></div>`;

    document.body.innerHTML = proto + badProps + rejected + detached + good;

    const errors: Array<{ name: string; error: unknown }> = [];
    let resolveDetached!: (fn: typeof makeCounter) => void;

    const ctrl = hydrateIslands(
      {
        'bad-props': () => makeCounter,
        reject: () => Promise.reject(new Error('chunk-failed')),
        detached: () => new Promise<typeof makeCounter>((r) => (resolveDetached = r)),
        good: () => makeCounter,
      },
      {
        onError: (error, _el, name) => errors.push({ name, error }),
      },
    );

    // Good island still hydrates despite bad siblings
    const goodEl = document.querySelector<HTMLElement>('[data-control-island="good"]')!;
    expect(ctrl.hydrated.has(goodEl)).toBe(true);

    // Detach async island before it resolves
    const detachedEl = document.querySelector<HTMLElement>('[data-control-island="detached"]')!;
    detachedEl.remove();
    resolveDetached(makeCounter);
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.hydrated.has(detachedEl)).toBe(false);
    expect(errors.map((e) => e.name).sort()).toEqual(['bad-props', 'reject']);

    // Repeated hydrateIslands() call must not double-hydrate live claimed islands
    const secondCtrl = hydrateIslands({ good: () => makeCounter });
    expect(secondCtrl.hydrated.size).toBe(0);

    ctrl.destroy();
    secondCtrl.destroy();
  });

  it('does not double-fire the in-flight interaction event when hydrating a sync interaction island', () => {
    const scriptTag = renderEventReplayScript(['pointerdown', 'click']);
    const tpl = document.createElement('template');
    tpl.innerHTML = scriptTag;
    new Function(tpl.content.querySelector('script')?.textContent ?? '')();

    const hits: string[] = [];
    const makeInteractive = () =>
      button$({
        className: 'pd',
        txt: 'Tap',
        onpointerdown: () => hits.push('pointerdown'),
        onclick: () => hits.push('click'),
      });

    const { html } = renderIsland('tap', makeInteractive, { hydrate: 'interaction' });
    document.body.innerHTML = html;
    const btn = document.querySelector('button') as HTMLButtonElement;

    const ctrl = hydrateIslands({ tap: () => makeInteractive }, { replayEvents: replayQueuedEvents });
    btn.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
    expect(hits).toEqual(['pointerdown']);

    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(hits).toEqual(['pointerdown', 'click']);
    ctrl.destroy();
  });

  it('hydrates repeated islands of the same name with unique scopes and HTML IDs', () => {
    const Card = () => {
      const id = createId('name');
      return div$({}, label$({ htmlFor: id, txt: 'Name' }), input$({ id, type: 'text' }));
    };

    const ctx = createRenderContext();
    const first = renderIsland('Card', Card, { context: ctx });
    const second = renderIsland('Card', Card, { context: ctx });
    document.body.innerHTML = first.html + second.html;

    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input'));
    expect(inputs).toHaveLength(2);
    expect(inputs[0]!.id).not.toBe(inputs[1]!.id);

    const mismatches: unknown[] = [];
    const ctrl = hydrateIslands({ Card: () => Card }, { onMismatch: (list) => mismatches.push(...list) });

    expect(ctrl.hydrated.size).toBe(2);
    expect(mismatches).toEqual([]);
    expect(document.querySelectorAll('[data-ch]').length).toBe(0);
    ctrl.destroy();
  });

  it('destroys and excludes an island if controller.destroy() is called during replayed events', async () => {
    const scriptTag = renderEventReplayScript(['click']);
    const tpl = document.createElement('template');
    tpl.innerHTML = scriptTag;
    new Function(tpl.content.querySelector('script')?.textContent ?? '')();

    let cleanupCalls = 0;
    const ctrlRef: { current?: ReturnType<typeof hydrateIslands> } = {};
    const makeAsyncIsland = () => {
      const btn = button$({
        txt: 'Boom',
        onclick: () => {
          ctrlRef.current?.destroy();
        },
      });
      btn.subscribe(() => {
        cleanupCalls++;
      });
      return btn;
    };

    const { html } = renderIsland('self-destruct', makeAsyncIsland, { hydrate: 'load' });
    cleanupCalls = 0;
    document.body.innerHTML = html;
    const btnEl = document.querySelector('button') as HTMLButtonElement;
    btnEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    ctrlRef.current = hydrateIslands(
      { 'self-destruct': async () => makeAsyncIsland },
      { replayEvents: replayQueuedEvents },
    );

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrlRef.current.hydrated.size).toBe(0);
    expect(cleanupCalls).toBe(1);
  });

  it('keeps an island claimed if controller.stop() is called during hydration so subsequent hydrateIslands() will not double-hydrate it', () => {
    let calls = 0;
    let stopCalls = 0;
    const ctrlRef: { current?: ReturnType<typeof hydrateIslands> } = {};
    const makeStopSelf = () => {
      calls++;
      stopCalls++;
      ctrlRef.current!.stop();
      return button$({ txt: 'Once' });
    };

    const { html } = renderIsland('stop-self', () => button$({ txt: 'Once' }), { hydrate: 'interaction' });
    calls = 0;
    stopCalls = 0;
    document.body.innerHTML = html;
    const btn = document.querySelector('button') as HTMLButtonElement;

    ctrlRef.current = hydrateIslands({ 'stop-self': () => makeStopSelf });
    btn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(stopCalls).toBe(1);
    expect(calls).toBe(1);
    expect(ctrlRef.current.hydrated.size).toBe(1);

    const secondCtrl = hydrateIslands({ 'stop-self': () => makeStopSelf });
    expect(secondCtrl.hydrated.size).toBe(0);
    expect(calls).toBe(1);

    ctrlRef.current.destroy();
    secondCtrl.destroy();
  });

  it('releases claim when an async island loader rejects so a subsequent hydrateIslands() can immediately retry', async () => {
    const { html } = renderIsland('flaky', () => makeCounter({ initial: 0 }), { hydrate: 'load' });
    document.body.innerHTML = html;
    const el = document.querySelector<HTMLElement>('[data-control-island]')!;

    const errors: unknown[] = [];
    const ctrl1 = hydrateIslands(
      { flaky: () => Promise.reject(new Error('network-down')) },
      { onError: (err) => errors.push(err) },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(1);
    expect(ctrl1.hydrated.size).toBe(0);

    // Retry without calling ctrl1.stop()
    const ctrl2 = hydrateIslands({ flaky: () => makeCounter });
    expect(ctrl2.hydrated.has(el)).toBe(true);
    const btn = el.querySelector('button') as HTMLButtonElement;
    btn.click();
    expect(btn.textContent).toBe('Count: 1');

    ctrl1.destroy();
    ctrl2.destroy();
  });

  it('releases a detached island when loading finishes and permits retry after reattachment', async () => {
    document.body.innerHTML = renderIsland('moved', () => makeCounter({ initial: 0 })).html;
    const el = document.querySelector<HTMLElement>('[data-control-island]')!;
    const first = hydrateIslands({ moved: () => Promise.resolve(makeCounter) });
    el.remove();
    await Promise.resolve();
    expect(first.hydrated.size).toBe(0);
    document.body.append(el);
    const second = hydrateIslands({ moved: () => makeCounter });
    expect(second.hydrated.has(el)).toBe(true);
    first.destroy();
    const third = hydrateIslands({ moved: () => makeCounter });
    expect(third.hydrated.size).toBe(0);
    second.destroy();
    third.destroy();
  });

  it('does not let a stale rejected loader after stop() release another controller claim', async () => {
    const { html } = renderIsland('race', () => makeCounter({ initial: 0 }), { hydrate: 'load' });
    document.body.innerHTML = html;
    const el = document.querySelector<HTMLElement>('[data-control-island]')!;

    let rejectSlow!: (reason: unknown) => void;
    const errors: unknown[] = [];
    const ctrl1 = hydrateIslands(
      {
        race: () =>
          new Promise<typeof makeCounter>((_resolve, reject) => {
            rejectSlow = reject;
          }),
      },
      { onError: (err) => errors.push(err) },
    );

    ctrl1.stop();

    let calls = 0;
    const ctrl2 = hydrateIslands({
      race: () => () => {
        calls++;
        return makeCounter({ initial: 0 });
      },
    });
    expect(ctrl2.hydrated.has(el)).toBe(true);
    expect(calls).toBe(1);

    // Reject ctrl1's stale promise after ctrl2 already hydrated el
    rejectSlow(new Error('stale-failure'));
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(0);

    // A third hydrateIslands() must NOT double-hydrate el
    const ctrl3 = hydrateIslands({
      race: () => () => {
        calls++;
        return makeCounter({ initial: 0 });
      },
    });
    expect(ctrl3.hydrated.size).toBe(0);
    expect(calls).toBe(1);

    ctrl2.destroy();
    ctrl3.destroy();
  });
});
