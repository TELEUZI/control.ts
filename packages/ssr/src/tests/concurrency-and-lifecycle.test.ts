import { div } from '@control.ts/min';
import { $, $$, div$, effect, li$, syncKeyedList, ul$ } from '@control.ts/signals';
import { describe, expect, it } from 'vitest';

import { createId, hydrationBoundary } from '../index';
import { createRenderContext, renderIsland, renderToString, renderToStringAsync, SsrDocument } from '../server';

describe('Concurrency isolation & lifecycle teardown', () => {
  it('isolates 50 interleaved async renders via AsyncLocalStorage', async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, index) => {
        const delayMs = (50 - index) % 7;
        return renderToStringAsync(
          async () => {
            const firstId = createId('req');
            const before = div({ className: `before-${index}`, txt: `${firstId}` });
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            const secondId = createId('req');
            const boundaryHtml = hydrationBoundary(`p:${index}`, () => {
              const innerId = createId('item');
              return div({ 'data-inner': innerId, txt: `req-${index}-${secondId}` });
            });
            return div({ 'data-request': String(index) }, before, boundaryHtml);
          },
          { hydrate: true },
        ).then((res) => ({ index, html: res.html }));
      }),
    );

    for (const { index, html } of results) {
      expect(html).toContain(`data-request="${index}"`);
      expect(html).toContain(`class="before-${index}"`);
      expect(html).toContain('>req-0<');
      expect(html).toContain(`data-inner="p%3A${index}:item-0"`);
      expect(html).toContain(`>req-${index}-req-1<`);
      expect(html).toContain(`data-ch="p%3A${index}:0"`);
    }
  });

  it('destroys returned Control components and tears down signal subscriptions & syncKeyedList', () => {
    const count = $(0);
    const items = $([{ id: 1, label: 'First' }]);
    let activeRuns = 0;
    let effectCleanups = 0;
    let destroyCalled = 0;

    const { html } = renderToString(() => {
      const list = ul$({});
      syncKeyedList(list, {
        items,
        key: (item) => item.id,
        render: (item) => li$({ txt: item.label }),
      });

      const root = div$({ txt: $$(() => String(count.value)) }, list);
      root.subscribe(
        effect(() => {
          void count.value;
          activeRuns++;
          return () => {
            effectCleanups++;
          };
        }),
      );
      root.subscribe(() => {
        destroyCalled++;
      });
      return root;
    });

    expect(html).toContain('0');
    expect(html).toContain('<li>First</li>');
    expect(destroyCalled).toBe(1);
    expect(effectCleanups).toBe(1);

    const runsAfterRender = activeRuns;
    count.value = 1;
    items.value = [
      { id: 1, label: 'Updated' },
      { id: 2, label: 'Second' },
    ];
    expect(activeRuns).toBe(runsAfterRender);
  });

  it('destroys Control even when an error is thrown after creation or destroy: false skips teardown', () => {
    let destroyedOnKeep = 0;
    renderToString(
      () => {
        const root = div$({ txt: 'keep' });
        root.subscribe(() => {
          destroyedOnKeep++;
        });
        return root;
      },
      { destroy: false },
    );
    expect(destroyedOnKeep).toBe(0);

    let destroyedOnThrow = 0;
    expect(() =>
      renderToString(() => {
        const root = div$({ txt: 'boom' });
        root.subscribe(() => {
          destroyedOnThrow++;
        });
        root.subscribe(() => {
          throw new Error('cleanup failure should not mask primary error');
        });
        // Trigger a serialization error after returning the Control.
        Object.defineProperty(root.node, 'outerHTML', {
          configurable: true,
          get() {
            throw new Error('primary render error');
          },
        });
        return root;
      }),
    ).toThrow('primary render error');
    expect(destroyedOnThrow).toBe(1);
  });

  it('rejects async/Promise callbacks in hydrationBoundary() and pops boundary frames cleanly', () => {
    expect(() => hydrationBoundary('outside', async () => 'nope')).toThrow(TypeError);
    expect(() => hydrationBoundary('outside-rej', async () => Promise.reject(new Error('ignored')))).toThrow(
      /synchronous/,
    );

    const doc = new SsrDocument({ hydrate: true });
    expect(() => doc.runInBoundary('direct', async () => 'nope')).toThrow(TypeError);
    expect(doc.createId('after')).toBe('after-0');

    expect(() =>
      renderToString(() => {
        hydrationBoundary('inside', async () => div({ txt: 'async' }));
        return div({});
      }),
    ).toThrow(TypeError);
  });

  it('renders and destroys cross-module Control-like objects branded with Symbol.for(control.ts/Control)', () => {
    let destroyed = 0;
    let unsubscribed = 0;

    const { html } = renderToString(() => {
      const node = div({ className: 'cjs-box', txt: 'cross-module' });
      const controlLike = {
        [Symbol.for('control.ts/Control')]: true,
        node,
        destroy() {
          destroyed++;
          controlLike.unsubscribeAll();
        },
        unsubscribeAll() {
          unsubscribed++;
        },
      };
      return controlLike as unknown as HTMLElement;
    });

    expect(html).toBe('<div class="cjs-box">cross-module</div>');
    expect(destroyed).toBe(1);
    expect(unsubscribed).toBe(1);

    // Unbranded objects with node/destroy are NOT treated as Control instances.
    let unbrandedDestroyed = 0;
    const res = renderToString(() => {
      const unbranded = {
        node: div({ className: 'plain', txt: 'x' }),
        destroy() {
          unbrandedDestroyed++;
        },
      };
      Object.defineProperty(unbranded, 'outerHTML', { value: '<div class="plain">x</div>' });
      return unbranded as unknown as HTMLElement;
    });
    expect(res.html).toBe('<div class="plain">x</div>');
    expect(unbrandedDestroyed).toBe(0);
  });

  it('separates explicit and automatic island scopes and avoids global standalone counters', () => {
    const standalone1 = renderIsland('Card', () => div({ txt: 'one' }));
    const standalone2 = renderIsland('Card', () => div({ txt: 'two' }));
    expect(standalone1.html).toContain('data-island-scope="i:Card:a:0"');
    expect(standalone2.html).toContain('data-island-scope="i:Card:a:0"');

    const ctx = createRenderContext();
    const auto0 = renderIsland('Card', () => div({ txt: 'a0' }), { context: ctx });
    const explicit0 = renderIsland('Card', () => div({ txt: 'x0' }), { context: ctx, instanceId: '0' });
    const auto1 = renderIsland('Card', () => div({ txt: 'a1' }), { context: ctx });
    expect(auto0.html).toContain('data-island-scope="i:Card:a:0"');
    expect(explicit0.html).toContain('data-island-scope="i:Card:x:0"');
    expect(auto1.html).toContain('data-island-scope="i:Card:a:1"');

    const otherCtx = createRenderContext();
    const otherAuto0 = renderIsland('Card', () => div({ txt: 'b0' }), { context: otherCtx });
    expect(otherAuto0.html).toContain('data-island-scope="i:Card:a:0"');
  });
});
