// @vitest-environment jsdom
import { createRequire } from 'node:module';
import path from 'node:path';

import { mount } from '@control.ts/control/mount';
import { BaseComponent, div, input, label, option, select } from '@control.ts/min';
import { $, $$, button$, div$, span$, syncKeyedList, table$, tbody$, td$, tr$ } from '@control.ts/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hydrate, HydrationMismatchError, readSsrData, replayQueuedEvents } from '../client';
import { createId, hydrationBoundary, isServer } from '../index';
import { renderEventReplayScript, renderToString, serializeSsrData } from '../server';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createContainer(html: string): HTMLDivElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
}

function resetEventReplay(): void {
  const win = window as unknown as {
    __CONTROL_EVENT_REPLAY__?: { queue: Event[]; stop: () => void };
    __CONTROL_EVENT_QUEUE__?: Event[];
  };
  win.__CONTROL_EVENT_REPLAY__?.stop();
  delete win.__CONTROL_EVENT_REPLAY__;
  delete win.__CONTROL_EVENT_QUEUE__;
}

afterEach(() => {
  document.body.innerHTML = '';
  resetEventReplay();
});

describe('hydrate (@control.ts/ssr/client)', () => {
  it('preserves live DOM node identity, strips data-ch markers, and keeps focus', () => {
    const build = () =>
      div$(
        { className: 'card' },
        label({ htmlFor: 'name-input', txt: 'Name' }),
        input({ id: 'name-input', type: 'text', value: 'Ada' }),
        button$({ type: 'button', txt: 'Save' }),
      );

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);

    const serverCard = container.firstElementChild as HTMLElement;
    const serverLabel = container.querySelector('label') as HTMLLabelElement;
    const serverInput = container.querySelector('input') as HTMLInputElement;
    const serverButton = container.querySelector('button') as HTMLButtonElement;
    serverInput.focus();
    expect(document.activeElement).toBe(serverInput);

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.app.node).toBe(serverCard);
    expect(container.querySelector('label')).toBe(serverLabel);
    expect(container.querySelector('input')).toBe(serverInput);
    expect(container.querySelector('button')).toBe(serverButton);
    expect(document.activeElement).toBe(serverInput);
    expect(container.querySelectorAll('[data-ch]').length).toBe(0);
  });

  it('hydrates SVG elements with exact namespace and localName casing', () => {
    const build = () => {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const defs = document.createElementNS(SVG_NS, 'defs');
      const grad = document.createElementNS(SVG_NS, 'linearGradient');
      grad.setAttribute('id', 'g1');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', 'M0 0h24v24H0z');
      defs.append(grad);
      svg.append(defs, path);
      return svg as unknown as HTMLElement;
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const serverSvg = container.querySelector('svg');
    const serverGrad = container.querySelector('linearGradient');
    const serverPath = container.querySelector('path');

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.app).toBe(serverSvg);
    expect(container.querySelector('linearGradient')).toBe(serverGrad);
    expect(container.querySelector('path')).toBe(serverPath);
    expect(container.querySelector('linearGradient')?.namespaceURI).toBe(SVG_NS);
    expect(container.querySelectorAll('[data-ch]').length).toBe(0);
  });

  it('preserves plain element closures created before their parent container', () => {
    let readChecked: (() => boolean) | undefined;
    const build = () => {
      const checkbox = input({ type: 'checkbox' });
      const checkBtn = button$({
        type: 'button',
        txt: 'Check',
        onclick: () => {
          readChecked = () => checkbox.checked;
        },
      });
      return div$({}, checkbox, checkBtn);
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const serverCheckbox = container.querySelector('input') as HTMLInputElement;
    const serverButton = container.querySelector('button') as HTMLButtonElement;

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);

    serverCheckbox.checked = true;
    serverButton.click();
    expect(readChecked?.()).toBe(true);
  });

  it('preserves pre-hydration user input values and cleans up guards afterwards', () => {
    const build = () => {
      const text = input({ type: 'text', value: 'server' });
      const checkbox = input({ type: 'checkbox', checked: false });
      const area = document.createElement('textarea');
      area.value = 'initial';
      return div({}, text, checkbox, area);
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const textEl = container.querySelector('input[type="text"]') as HTMLInputElement;
    const checkEl = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const areaEl = container.querySelector('textarea') as HTMLTextAreaElement;

    textEl.value = 'user typed';
    checkEl.checked = true;
    areaEl.value = 'user note';

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(textEl.value).toBe('user typed');
    expect(checkEl.checked).toBe(true);
    expect(areaEl.value).toBe('user note');

    // Own-property guards must be removed after hydrate() finishes.
    expect(Object.prototype.hasOwnProperty.call(textEl, 'value')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(checkEl, 'checked')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(areaEl, 'value')).toBe(false);

    textEl.value = 'updated programmatically';
    checkEl.checked = false;
    areaEl.value = 'updated note';
    expect(textEl.value).toBe('updated programmatically');
    expect(checkEl.checked).toBe(false);
    expect(areaEl.value).toBe('updated note');
  });

  it('attaches Control listeners to live server nodes and cleans them up on destroy()', () => {
    const onClick = vi.fn();
    const build = () => {
      const btn = button$({ txt: 'Press' });
      btn.on('click', onClick);
      return btn;
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const serverBtn = container.querySelector('button') as HTMLButtonElement;

    const { app, hydrated } = hydrate(container, build);
    expect(hydrated).toBe(true);
    expect(app.node).toBe(serverBtn);

    serverBtn.click();
    expect(onClick).toHaveBeenCalledTimes(1);

    app.destroy();
    serverBtn.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('hydrates signals reactive props, conditional child slots, and mixed leading text', () => {
    const createApp = () => {
      const count = $(0);
      const cls = $('idle');
      const show = $(true);
      const root = div$({ className: cls, txt: $$(() => `Count: ${count.value}`) }, () =>
        show.value ? span$({ className: 'badge', txt: 'Active' }) : null,
      );
      return { root, count, cls, show };
    };

    const { html } = renderToString(() => createApp().root, { hydrate: true });
    const container = createContainer(html);
    const serverBadge = container.querySelector('.badge');

    let client!: ReturnType<typeof createApp>;
    const result = hydrate(container, () => {
      client = createApp();
      return client.root;
    });
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(container.querySelector('.badge')).toBe(serverBadge);

    // Comment anchor data must be reset.
    const comments: Comment[] = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_COMMENT);
    let node: Node | null;
    while ((node = walker.nextNode())) comments.push(node as Comment);
    expect(comments.every((c) => c.data === '')).toBe(true);

    client.cls.value = 'active';
    client.show.value = false;
    expect(container.firstElementChild?.className).toBe('active');
    expect(container.querySelector('.badge')).toBeNull();

    client.show.value = true;
    expect(container.querySelector('.badge')?.textContent).toBe('Active');
    client.root.destroy();
  });

  it('patches benign leaf text mismatches in place without destroying DOM nodes', () => {
    const { html } = renderToString(() => span$({ txt: 'Server' }), { hydrate: true });
    const container = createContainer(html);
    const serverSpan = container.querySelector('span') as HTMLSpanElement;
    const onMismatch = vi.fn();

    const result = hydrate(container, () => span$({ txt: 'Client' }), { onMismatch });
    expect(result.hydrated).toBe(true);
    expect(result.app.node).toBe(serverSpan);
    expect(serverSpan.textContent).toBe('Client');
    expect(onMismatch).toHaveBeenCalledTimes(1);
    expect(result.mismatches).toMatchObject([{ kind: 'text', id: '0', expected: 'Client', actual: 'Server' }]);
  });

  it('hydrates syncKeyedList with exact row identity and supports live reorder/add/remove', () => {
    interface Row {
      id: number;
      label: string;
    }

    const createList = (initial: Row[]) => {
      const items = $(initial);
      const list = div$({ className: 'list' });
      syncKeyedList(list, {
        items,
        key: (item) => item.id,
        render: (item) => div$({ 'data-id': item.id, txt: item.label }),
      });
      return { list, items };
    };

    const initial: Row[] = [
      { id: 1, label: 'Alpha' },
      { id: 2, label: 'Beta' },
      { id: 3, label: 'Gamma' },
    ];
    const { html } = renderToString(() => createList(initial).list, { hydrate: true });
    const container = createContainer(html);
    const serverRows = Array.from(container.querySelectorAll('[data-id]'));

    let client!: ReturnType<typeof createList>;
    const result = hydrate(container, () => {
      client = createList(initial);
      return client.list;
    });
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(Array.from(container.querySelectorAll('[data-id]'))).toEqual(serverRows);

    client.items.value = [
      { id: 3, label: 'Gamma' },
      { id: 1, label: 'Alpha' },
      { id: 4, label: 'Delta' },
    ];
    const updated = Array.from(container.querySelectorAll('[data-id]'));
    expect(updated.map((el) => el.textContent)).toEqual(['Gamma', 'Alpha', 'Delta']);
    expect(updated[0]).toBe(serverRows[2]);
    expect(updated[1]).toBe(serverRows[0]);
    client.list.destroy();
  });

  it('rejects implicit <tbody> ownership mismatch and hydrates explicit <tbody> cleanly', () => {
    let cleanupCalls = 0;
    const buildImplicit = () => {
      const row = tr$({}, td$({ txt: 'A' }));
      row.subscribe(() => {
        cleanupCalls++;
      });
      const tbl = table$({}, row);
      return { tbl, row };
    };

    const { html: implicitHtml } = renderToString(() => buildImplicit().tbl, { hydrate: true });
    cleanupCalls = 0;
    const implicitContainer = createContainer(implicitHtml);
    expect(implicitContainer.querySelector('tbody')).not.toBeNull();

    // Default 'recover' falls back cleanly so ownership & destroy() stay intact.
    let recoveredRow!: ReturnType<typeof tr$>;
    const recovered = hydrate(implicitContainer, () => {
      const built = buildImplicit();
      recoveredRow = built.row;
      return built.tbl;
    });
    expect(recovered.hydrated).toBe(false);
    expect(recovered.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);
    expect(recoveredRow.parent).toBe(recovered.app);
    const cleanupsAfterPartialDestroy = cleanupCalls;
    expect(cleanupsAfterPartialDestroy).toBe(1);
    recovered.app.destroy();
    expect(cleanupCalls).toBe(2);

    // 'throw' rejects implicit <tbody> ownership mismatch with HydrationMismatchError.
    const throwContainer = createContainer(implicitHtml);
    expect(() => hydrate(throwContainer, () => buildImplicit().tbl, { mismatchStrategy: 'throw' })).toThrow(
      HydrationMismatchError,
    );

    // Explicit <tbody> hydrates cleanly with full ownership and destroy() propagation.
    let explicitCleanups = 0;
    const buildExplicit = () => {
      const row = tr$({}, td$({ txt: 'A' }));
      row.subscribe(() => {
        explicitCleanups++;
      });
      const body = tbody$({}, row);
      body.subscribe(() => {
        explicitCleanups++;
      });
      const tbl = table$({}, body);
      return { tbl, body, row };
    };
    const { html: explicitHtml } = renderToString(() => buildExplicit().tbl, { hydrate: true });
    explicitCleanups = 0;
    const explicitContainer = createContainer(explicitHtml);
    const serverTr = explicitContainer.querySelector('tr');
    const serverTbody = explicitContainer.querySelector('tbody');

    let clientExplicit!: ReturnType<typeof buildExplicit>;
    const explicitResult = hydrate(explicitContainer, () => {
      clientExplicit = buildExplicit();
      return clientExplicit.tbl;
    });
    expect(explicitResult.hydrated).toBe(true);
    expect(explicitResult.mismatches).toEqual([]);
    expect(explicitContainer.querySelector('tbody')).toBe(serverTbody);
    expect(explicitContainer.querySelector('tr')).toBe(serverTr);
    expect(clientExplicit.row.parent).toBe(clientExplicit.body);
    expect(clientExplicit.body.parent).toBe(clientExplicit.tbl);
    clientExplicit.tbl.destroy();
    expect(explicitCleanups).toBe(2);
  });

  it('guards appendChild adoption, avoids duplicating text in append(), and protects deep textContent subtrees', () => {
    const buildTextMix = () => {
      const root = div({});
      const child = span$({ txt: 'World' });
      root.append('Hello ', child.node);
      return root;
    };
    const { html } = renderToString(buildTextMix, { hydrate: true });
    const container = createContainer(html);
    const serverSpan = container.querySelector('span');

    const r1 = hydrate(container, buildTextMix);
    expect(r1.hydrated).toBe(true);
    expect(r1.mismatches).toEqual([]);
    expect(container.querySelector('span')).toBe(serverSpan);
    expect(container.textContent).toBe('Hello World');

    // Deep textContent setter must not wipe nested [data-ch] descendants
    const deepHtml = renderToString(
      () => {
        const root = div({});
        const child = span$({ txt: 'Keep' });
        root.append(child.node);
        return root;
      },
      { hydrate: true },
    ).html;
    const deepContainer = createContainer(deepHtml);
    const deepSpan = deepContainer.querySelector('span');
    const r3 = hydrate(deepContainer, () => {
      const root = div({});
      root.textContent = 'Note';
      const child = span$({ txt: 'Keep' });
      root.append(child.node);
      return root;
    });
    expect(r3.hydrated).toBe(true);
    expect(deepContainer.querySelector('span')).toBe(deepSpan);
  });

  it('allows multiple writes to untouched inputs and preserves pre-hydration <select> choices', () => {
    const { html } = renderToString(
      () => {
        const text = input({ type: 'text', value: 'initial' });
        const sel = document.createElement('select');
        const optA = document.createElement('option');
        optA.value = 'a';
        optA.textContent = 'A';
        optA.selected = true;
        optA.defaultSelected = true;
        const optB = document.createElement('option');
        optB.value = 'b';
        optB.textContent = 'B';
        sel.append(optA, optB);
        return div({}, text, sel);
      },
      { hydrate: true },
    );
    const container = createContainer(html);
    const textEl = container.querySelector('input[type="text"]') as HTMLInputElement;
    const selEl = container.querySelector('select') as HTMLSelectElement;
    const optB = selEl.options[1]!;

    // Leave text input untouched; change <select> pre-hydration.
    optB.selected = true;
    expect(selEl.value).toBe('b');

    const result = hydrate(container, () => {
      const text = input({ type: 'text', value: 'first' });
      text.value = 'second';
      const sel = document.createElement('select');
      const optA = document.createElement('option');
      optA.value = 'a';
      optA.textContent = 'A';
      optA.selected = true;
      const b = document.createElement('option');
      b.value = 'b';
      b.textContent = 'B';
      sel.append(optA, b);
      sel.value = 'a';
      return div({}, text, sel);
    });

    expect(result.hydrated).toBe(true);
    expect(textEl.value).toBe('second');
    expect(selEl.value).toBe('b');
    expect(Object.prototype.hasOwnProperty.call(selEl, 'value')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(selEl.options[0]!, 'selected')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(selEl.options[1]!, 'selected')).toBe(false);
  });

  it('detects duplicate data-ch marker keys, leaves no own document properties, keeps markers on error, and destroys app when onMismatch throws', () => {
    const dupContainer = createContainer('<div data-ch="0"><span data-ch="1">A</span><span data-ch="1">B</span></div>');
    const dupResult = hydrate(dupContainer, () => div$({}, span$({ txt: 'A' })), { mismatchStrategy: 'recover' });
    expect(dupResult.hydrated).toBe(false);
    expect(dupResult.mismatches.some((m) => m.id === '1')).toBe(true);

    // No own-property shadowing left on document after hydrate()
    expect(Object.prototype.hasOwnProperty.call(document, 'createElement')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(document, 'createElementNS')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(document, 'createComment')).toBe(false);

    // Mid-render throw leaves data-ch and comment markers intact
    const throwHtml = renderToString(() => div$({}, () => span$({ txt: 'X' })), { hydrate: true }).html;
    const throwContainer = createContainer(throwHtml);
    expect(() =>
      hydrate(throwContainer, () => {
        div$({});
        throw new Error('render-failed');
      }),
    ).toThrow('render-failed');
    expect(throwContainer.querySelectorAll('[data-ch]').length).toBeGreaterThan(0);

    // Throwing onMismatch on structural mismatch must still destroy partial Control app
    const mismatchHtml = renderToString(() => div$({}, span$({ txt: 'Server' })), { hydrate: true }).html;
    const mismatchContainer = createContainer(mismatchHtml);
    const sig = $(0);
    const spy = vi.fn();
    expect(() =>
      hydrate(
        mismatchContainer,
        () => {
          const root = div$({}, new BaseComponent({ tag: 'p', txt: 'Client' }));
          root.subscribe(sig.subscribe(spy));
          return root;
        },
        {
          onMismatch: () => {
            throw new Error('logger-boom');
          },
        },
      ),
    ).toThrow('logger-boom');

    spy.mockClear();
    sig.value = 1;
    expect(spy).not.toHaveBeenCalled();
  });

  it('stops global event replay on empty/unmarked fallback containers and prevents checkbox double-flip and nested island re-queueing', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };
    const scriptTag = renderEventReplayScript(['click', 'pointerdown']);
    runScriptTag(scriptTag);

    // Unmarked fallback stops global replay
    const unmarked = createContainer('<p>Static</p>');
    const fallbackRes = hydrate(unmarked, () => div({ txt: 'Fresh' }), { replayEvents: replayQueuedEvents });
    expect(fallbackRes.hydrated).toBe(false);
    const replayHandle = (
      window as unknown as { __CONTROL_EVENT_REPLAY__?: { queue: Event[]; paused: boolean; stop: () => void } }
    ).__CONTROL_EVENT_REPLAY__;
    expect(replayHandle?.paused).toBe(false);

    // Start fresh replay script for nested island & checkbox checks
    resetEventReplay();
    runScriptTag(scriptTag);

    // Nested island click inside already-hydrated island must NOT climb to outer shell [data-ch]
    const nested = createContainer(
      '<div data-ch="0"><div data-control-island="w"><button class="inner">Hi</button></div></div>',
    );
    const innerBtn = nested.querySelector('.inner') as HTMLButtonElement;
    innerBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect((window as unknown as { __CONTROL_EVENT_QUEUE__?: Event[] }).__CONTROL_EVENT_QUEUE__).toHaveLength(0);

    // Disconnected target is pruned during replayQueuedEvents
    const detached = document.createElement('button');
    const r = (window as unknown as { __CONTROL_EVENT_REPLAY__?: { queue: Array<{ type: string; target: Node }> } })
      .__CONTROL_EVENT_REPLAY__!;
    r.queue.push({ type: 'click', target: detached });
    r.queue.push({ type: 'pointerdown', target: innerBtn });
    // Target inside nested island is left untouched by outer container replay
    expect(replayQueuedEvents(nested)).toBe(0);
    expect(r.queue).toHaveLength(1);

    // Checkbox pre-hydration click replay preserves checked === true for listener and after replay
    const cbHtml = renderToString(() => input({ type: 'checkbox', checked: false }), { hydrate: true }).html;
    const cbContainer = createContainer(cbHtml);
    const cb = cbContainer.querySelector('input') as HTMLInputElement;
    cb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(cb.checked).toBe(true);

    const seenChecked: boolean[] = [];
    hydrate(
      cbContainer,
      () => {
        const el = input({ type: 'checkbox', checked: false });
        el.addEventListener('click', () => seenChecked.push(el.checked));
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seenChecked).toEqual([true]);
    expect(cb.checked).toBe(true);
  });

  it('generates deterministic matching createId() values across scoped boundaries', () => {
    const serverFlags: boolean[] = [];
    const build = () => {
      serverFlags.push(isServer());
      const rootId = createId('root');
      const scoped = hydrationBoundary('form', () => {
        const fieldId = createId('field');
        return div({}, label({ htmlFor: fieldId, txt: 'Email' }), input({ id: fieldId, type: 'email' }));
      });
      return div({ id: rootId }, scoped);
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const serverInput = container.querySelector('input') as HTMLInputElement;
    expect(serverInput.id).toBe('form:field-0');

    const result = hydrate(container, build);
    expect(serverFlags).toEqual([true, false]);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(container.firstElementChild?.id).toBe('root-0');
    expect(container.querySelector('input')?.id).toBe('form:field-0');
    expect(container.querySelector('label')?.htmlFor).toBe('form:field-0');
  });

  it('rejects async hydrationBoundary callbacks and invalid scopes', () => {
    const { html } = renderToString(() => div({ txt: 'ok' }), { hydrate: true });
    const container = createContainer(html);

    expect(() =>
      hydrate(container, () => {
        hydrationBoundary('async', () => Promise.resolve('nope'));
        return div({});
      }),
    ).toThrow(TypeError);

    expect(() =>
      hydrate(container, () => {
        hydrationBoundary('bad scope', () => div({}));
        return div({});
      }),
    ).toThrow(RangeError);
  });

  it('falls back cleanly for empty and unmarked containers', () => {
    const onFallback = vi.fn();
    const empty = createContainer('');
    const r1 = hydrate(empty, () => div({ txt: 'Fresh' }), { onFallback });
    expect(r1.hydrated).toBe(false);
    expect(r1.mismatches).toEqual([]);
    expect(empty.textContent).toBe('Fresh');
    expect(onFallback).toHaveBeenCalledWith('empty');

    const unmarked = createContainer('<p>Static</p>');
    const r2 = hydrate(unmarked, () => div({ txt: 'Mounted' }), { onFallback });
    expect(r2.hydrated).toBe(false);
    expect(unmarked.textContent).toBe('Mounted');
    expect(onFallback).toHaveBeenCalledWith('no-markers');
  });

  it('recovers cleanly on structural mismatch without leaving zombie subscriptions', () => {
    const { html } = renderToString(() => div$({}, span$({ txt: 'Server' })), { hydrate: true });
    const container = createContainer(html);
    const onMismatch = vi.fn();
    const onFallback = vi.fn();
    const signal = $('hello');
    const seen: string[] = [];

    const build = () => {
      const el = div$({}, new BaseComponent({ tag: 'p', txt: 'Client' }));
      el.subscribe(signal.subscribe((v) => seen.push(v)));
      return el;
    };

    const result = hydrate(container, build, { onMismatch, onFallback });
    expect(result.hydrated).toBe(false);
    expect(onMismatch).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledWith('mismatch');
    expect(result.mismatches.some((m) => m.kind === 'tag')).toBe(true);
    expect(container.querySelector('p')?.textContent).toBe('Client');

    // Only the recovered instance should remain subscribed.
    seen.length = 0;
    signal.value = 'world';
    expect(seen).toEqual(['world']);
    result.app.destroy();
  });

  it('destroys partial app and throws branded HydrationMismatchError when mismatchStrategy is throw', () => {
    const { html } = renderToString(() => div$({}, span$({ txt: 'A' }), span$({ txt: 'B' })), { hydrate: true });
    const container = createContainer(html);
    const signal = $(0);
    const spy = vi.fn();

    let thrown: unknown;
    try {
      hydrate(
        container,
        () => {
          const el = div$({}, span$({ txt: 'A' }));
          el.subscribe(signal.subscribe(spy));
          return el;
        },
        { mismatchStrategy: 'throw' },
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(HydrationMismatchError);
    expect((thrown as HydrationMismatchError).mismatches.some((m) => m.kind === 'unadopted-node')).toBe(true);

    spy.mockClear();
    signal.value = 1;
    expect(spy).not.toHaveBeenCalled();
  });

  it('records unexpected-child and namespace mismatches and always restores document factories', () => {
    const origCreateElement = document.createElement;
    const origCreateElementNS = document.createElementNS;
    const origCreateComment = document.createComment;

    const { html } = renderToString(() => div({}), { hydrate: true });
    const container = createContainer(html);

    const r1 = hydrate(container, () => {
      const root = div({});
      root.append(document.createElement('em'));
      return root;
    });
    expect(r1.hydrated).toBe(false);
    expect(r1.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);

    const { html: svgHtml } = renderToString(() => document.createElementNS(SVG_NS, 'svg') as unknown as HTMLElement, {
      hydrate: true,
    });
    const svgContainer = createContainer(svgHtml);
    const r2 = hydrate(svgContainer, () => div({}), { mismatchStrategy: 'recover' });
    expect(r2.hydrated).toBe(false);
    expect(r2.mismatches.some((m) => m.kind === 'namespace')).toBe(true);

    // Even when render() throws, document methods are restored.
    const errContainer = createContainer(html);
    expect(() =>
      hydrate(errContainer, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');

    expect(document.createElement).toBe(origCreateElement);
    expect(document.createElementNS).toBe(origCreateElementNS);
    expect(document.createComment).toBe(origCreateComment);
  });

  it('skips nested [data-control-island] elements during outer shell hydration', () => {
    const shellHtml = `<div data-ch="0" class="shell"><header data-ch="1">Top</header><div data-control-island="counter" data-hydrate="interaction"><button data-ch="i:counter:0">0</button></div></div>`;
    const container = createContainer(shellHtml);
    const islandBtn = container.querySelector('button') as HTMLButtonElement;

    const result = hydrate(container, () => {
      const root = div({ className: 'shell' });
      const header = document.createElement('header');
      header.textContent = 'Top';
      root.append(header);
      return root;
    });

    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(islandBtn.getAttribute('data-ch')).toBe('i:counter:0');
  });

  it('replays queued pre-hydration click and submit events and stops global capture', () => {
    const scriptTag = renderEventReplayScript(['click', 'submit']);
    const tpl = document.createElement('template');
    tpl.innerHTML = scriptTag;
    new Function(tpl.content.querySelector('script')?.textContent ?? '')();

    const { html } = renderToString(
      () => {
        const form = document.createElement('form');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Go';
        form.append(btn);
        return form;
      },
      { hydrate: true },
    );
    const container = createContainer(html);
    const serverBtn = container.querySelector('button') as HTMLButtonElement;
    const serverForm = container.querySelector('form') as HTMLFormElement;

    serverBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    serverForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    const events: string[] = [];
    const result = hydrate(
      container,
      () => {
        const form = document.createElement('form');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          events.push('submit');
        });
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Go';
        btn.addEventListener('click', () => events.push('click'));
        form.append(btn);
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );

    expect(result.hydrated).toBe(true);
    expect(events).toEqual(['click', 'submit']);

    // Queue must be empty and global listener stopped.
    expect(replayQueuedEvents(container)).toBe(0);
    serverBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(events).toEqual(['click', 'submit', 'click']);
    expect((window as unknown as { __CONTROL_EVENT_QUEUE__?: Event[] }).__CONTROL_EVENT_QUEUE__).toHaveLength(0);
  });

  it('deduplicates native submit and checkbox/radio input+change during event replay', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };

    // 1. Submit button click + queued submit fires submit exactly ONCE (with and without preventDefault)
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const formHtml = renderToString(
      () => {
        const form = document.createElement('form');
        const submitBtn = document.createElement('button');
        submitBtn.type = 'submit';
        submitBtn.textContent = 'Send';
        const defaultSubmitBtn = document.createElement('button');
        defaultSubmitBtn.textContent = 'DefaultSend';
        const inputSubmit = document.createElement('input');
        inputSubmit.type = 'submit';
        form.append(submitBtn, defaultSubmitBtn, inputSubmit);
        return form;
      },
      { hydrate: true },
    ).html;

    const formContainer = createContainer(formHtml);
    const serverSubmitBtn = formContainer.querySelectorAll('button')[0]!;
    serverSubmitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const formEvents: string[] = [];
    hydrate(
      formContainer,
      () => {
        const form = document.createElement('form');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          formEvents.push('submit');
        });
        const submitBtn = document.createElement('button');
        submitBtn.type = 'submit';
        submitBtn.textContent = 'Send';
        submitBtn.addEventListener('click', () => formEvents.push('click'));
        const defaultSubmitBtn = document.createElement('button');
        defaultSubmitBtn.textContent = 'DefaultSend';
        const inputSubmit = document.createElement('input');
        inputSubmit.type = 'submit';
        form.append(submitBtn, defaultSubmitBtn, inputSubmit);
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(formEvents).toEqual(['click', 'submit']);

    // Even when click calls preventDefault(), queued submit for that form is skipped
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const preventedContainer = createContainer(formHtml);
    const preventedBtn = preventedContainer.querySelectorAll('button')[1]!; // implicit submit
    preventedBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const preventedEvents: string[] = [];
    hydrate(
      preventedContainer,
      () => {
        const form = document.createElement('form');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          preventedEvents.push('submit');
        });
        const submitBtn = document.createElement('button');
        submitBtn.type = 'submit';
        submitBtn.textContent = 'Send';
        const defaultSubmitBtn = document.createElement('button');
        defaultSubmitBtn.textContent = 'DefaultSend';
        defaultSubmitBtn.addEventListener('click', (e) => {
          e.preventDefault();
          preventedEvents.push('click-prevented');
        });
        const inputSubmit = document.createElement('input');
        inputSubmit.type = 'submit';
        form.append(submitBtn, defaultSubmitBtn, inputSubmit);
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(preventedEvents).toEqual(['click-prevented']);

    // 2. Checkbox click + queued input/change fires input and change at most once
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const checkHtml = renderToString(
      () => {
        const cb = input({ type: 'checkbox', checked: false });
        const r = input({ type: 'radio', name: 'g', checked: false });
        return div({}, cb, r);
      },
      { hydrate: true },
    ).html;
    const checkContainer = createContainer(checkHtml);
    const serverCb = checkContainer.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const serverRadio = checkContainer.querySelector('input[type="radio"]') as HTMLInputElement;
    serverCb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    serverRadio.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const cbLog: string[] = [];
    const radioLog: string[] = [];
    hydrate(
      checkContainer,
      () => {
        const cb = input({ type: 'checkbox', checked: false });
        cb.addEventListener('click', () => cbLog.push('click'));
        cb.addEventListener('input', () => cbLog.push('input'));
        cb.addEventListener('change', () => cbLog.push('change'));
        const r = input({ type: 'radio', name: 'g', checked: false });
        r.addEventListener('click', () => radioLog.push('click'));
        r.addEventListener('input', () => radioLog.push('input'));
        r.addEventListener('change', () => radioLog.push('change'));
        return div({}, cb, r);
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(cbLog.filter((e) => e === 'input').length).toBe(1);
    expect(cbLog.filter((e) => e === 'change').length).toBe(1);
    expect(radioLog.filter((e) => e === 'input').length).toBe(1);
    expect(radioLog.filter((e) => e === 'change').length).toBe(1);
    expect(serverCb.checked).toBe(true);
    expect(serverRadio.checked).toBe(true);
  });

  it('preserves user-selected <option> in bottom-up select({}, option({ selected: true }), option({})) composition', () => {
    const build = () => select({}, option({ value: 'a', selected: true, txt: 'A' }), option({ value: 'b', txt: 'B' }));
    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const selEl = container.querySelector('select') as HTMLSelectElement;
    expect(selEl.value).toBe('a');

    // User changes selection before hydration runs
    selEl.options[1]!.selected = true;
    expect(selEl.value).toBe('b');

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(selEl.value).toBe('b');
    expect(selEl.options[0]!.selected).toBe(false);
    expect(selEl.options[1]!.selected).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(selEl, 'value')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(selEl, 'selectedIndex')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(selEl.options[0]!, 'selected')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(selEl.options[1]!, 'selected')).toBe(false);
  });

  it('reconciles text nodes without duplication across append, appendChild, and insertBefore', () => {
    // 1. appendChild(createTextNode('Hi'))
    const buildAppendChild = () => {
      const p = document.createElement('p');
      p.appendChild(document.createTextNode('Hi'));
      return p;
    };
    const c1 = createContainer(renderToString(buildAppendChild, { hydrate: true }).html);
    const r1 = hydrate(c1, buildAppendChild);
    expect(r1.hydrated).toBe(true);
    expect(r1.mismatches).toEqual([]);
    expect(c1.querySelector('p')?.textContent).toBe('Hi');
    expect(c1.querySelector('p')?.childNodes.length).toBe(1);

    // 2. insertBefore(createTextNode('Hi'), ref)
    const buildInsertBefore = () => {
      const p = document.createElement('p');
      const ref = document.createElement('span');
      ref.textContent = '!';
      p.appendChild(ref);
      p.insertBefore(document.createTextNode('Hi'), ref);
      return p;
    };
    const c2 = createContainer(renderToString(buildInsertBefore, { hydrate: true }).html);
    const r2 = hydrate(c2, buildInsertBefore);
    expect(r2.hydrated).toBe(true);
    expect(r2.mismatches).toEqual([]);
    expect(c2.querySelector('p')?.textContent).toBe('Hi!');
    expect(c2.querySelector('p')?.childNodes.length).toBe(2);

    // 3. Changed text in append() patches in place instead of concatenating
    const c3 = createContainer(
      renderToString(
        () => {
          const p = document.createElement('p');
          p.append('Server');
          return p;
        },
        { hydrate: true },
      ).html,
    );
    const serverP = c3.querySelector('p')!;
    const r3 = hydrate(c3, () => {
      const p = document.createElement('p');
      p.append('Client');
      return p;
    });
    expect(r3.hydrated).toBe(true);
    expect(r3.app).toBe(serverP);
    expect(serverP.textContent).toBe('Client');
    expect(r3.mismatches).toMatchObject([{ kind: 'text', expected: 'Client', actual: 'Server' }]);
  });

  it('flags mismatched sibling order (server A B vs client B A) as structural mismatch', () => {
    const serverHtml = renderToString(
      () => {
        const root = div({});
        const a = document.createElement('span');
        a.textContent = 'A';
        const b = document.createElement('span');
        b.textContent = 'B';
        root.append(a, b);
        return root;
      },
      { hydrate: true },
    ).html;

    const c1 = createContainer(serverHtml);
    const r1 = hydrate(
      c1,
      () => {
        const root = div({});
        const a = document.createElement('span');
        a.textContent = 'A';
        const b = document.createElement('span');
        b.textContent = 'B';
        root.append(b, a);
        return root;
      },
      { mismatchStrategy: 'recover' },
    );
    expect(r1.hydrated).toBe(false);
    expect(r1.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);
    expect(c1.textContent).toBe('BA');

    // insertBefore reversed order
    const c2 = createContainer(serverHtml);
    const r2 = hydrate(
      c2,
      () => {
        const root = div({});
        const a = document.createElement('span');
        a.textContent = 'A';
        const b = document.createElement('span');
        b.textContent = 'B';
        root.appendChild(a);
        root.insertBefore(b, a);
        return root;
      },
      { mismatchStrategy: 'recover' },
    );
    expect(r2.hydrated).toBe(false);
    expect(r2.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);
  });

  it('preserves keyboard, pointer, mouse, and input event properties during replay', () => {
    const scriptTag = renderEventReplayScript(['keydown', 'click', 'input']);
    const tpl = document.createElement('template');
    tpl.innerHTML = scriptTag;
    new Function(tpl.content.querySelector('script')?.textContent ?? '')();

    const html = renderToString(() => input({ type: 'text' }), { hydrate: true }).html;
    const container = createContainer(html);
    const serverInput = container.querySelector('input') as HTMLInputElement;

    serverInput.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    serverInput.dispatchEvent(
      new MouseEvent('click', { button: 2, buttons: 2, clientX: 42, clientY: 84, altKey: true, bubbles: true }),
    );
    serverInput.dispatchEvent(new InputEvent('input', { data: 'a', inputType: 'insertText', bubbles: true }));

    let seenKey: KeyboardEvent | undefined;
    let seenMouse: MouseEvent | undefined;
    let seenInput: InputEvent | undefined;

    hydrate(
      container,
      () => {
        const el = input({ type: 'text' });
        el.addEventListener('keydown', (e) => (seenKey = e));
        el.addEventListener('click', (e) => (seenMouse = e));
        el.addEventListener('input', (e) => (seenInput = e as InputEvent));
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );

    expect(seenKey).toBeInstanceOf(KeyboardEvent);
    expect(seenKey?.key).toBe('Enter');
    expect(seenKey?.code).toBe('Enter');
    expect(seenKey?.ctrlKey).toBe(true);
    expect(seenKey?.shiftKey).toBe(true);

    expect(seenMouse).toBeInstanceOf(MouseEvent);
    expect(seenMouse?.button).toBe(2);
    expect(seenMouse?.buttons).toBe(2);
    expect(seenMouse?.clientX).toBe(42);
    expect(seenMouse?.clientY).toBe(84);
    expect(seenMouse?.altKey).toBe(true);

    expect(seenInput).toBeInstanceOf(InputEvent);
    expect(seenInput?.data).toBe('a');
    expect(seenInput?.inputType).toBe('insertText');
  });

  it('destroys Control subscriptions when onMismatch throws on a benign text mismatch', () => {
    const html = renderToString(() => span$({ txt: 'Server' }), { hydrate: true }).html;
    const container = createContainer(html);
    const sig = $(0);
    const spy = vi.fn();

    expect(() =>
      hydrate(
        container,
        () => {
          const root = span$({ txt: 'Client' });
          root.subscribe(sig.subscribe(spy));
          return root;
        },
        {
          onMismatch: () => {
            throw new Error('benign-logger-boom');
          },
        },
      ),
    ).toThrow('benign-logger-boom');

    spy.mockClear();
    sig.value = 1;
    expect(spy).not.toHaveBeenCalled();
  });

  it('preserves explicit Text node identity across append, appendChild, insertBefore, and splits', () => {
    // Full match via appendChild
    const c1 = createContainer(renderToString(() => div({ txt: '0' }), { hydrate: true }).html);
    let node1!: Text;
    const r1 = hydrate(c1, () => {
      const d = div({});
      node1 = document.createTextNode('0');
      const returned = d.appendChild(node1);
      expect(returned).toBe(node1);
      return d;
    });
    expect(r1.hydrated).toBe(true);
    expect(r1.mismatches).toEqual([]);
    node1.data = '1';
    expect(c1.textContent).toBe('1');

    // Mid-node match: string prefix + explicit Text node + trailing string suffix
    const c2 = createContainer(renderToString(() => div({ txt: 'Count: 0 items' }), { hydrate: true }).html);
    let countNode!: Text;
    const r2 = hydrate(c2, () => {
      const d = div({});
      countNode = document.createTextNode('0');
      d.append('Count: ', countNode, ' items');
      return d;
    });
    expect(r2.hydrated).toBe(true);
    expect(r2.mismatches).toEqual([]);
    countNode.data = '42';
    expect(c2.textContent).toBe('Count: 42 items');

    // Prefix mismatch preserves caller's Text node
    const c3 = createContainer(renderToString(() => div({ txt: 'Server' }), { hydrate: true }).html);
    let node3!: Text;
    const r3 = hydrate(c3, () => {
      const d = div({});
      node3 = document.createTextNode('Client');
      d.appendChild(node3);
      return d;
    });
    expect(r3.hydrated).toBe(true);
    expect(r3.mismatches).toMatchObject([{ kind: 'text', expected: 'Client', actual: 'Server' }]);
    node3.data = 'Updated';
    expect(c3.textContent).toBe('Updated');
  });

  it('reconciles shorter and empty client text by removing stale server content', () => {
    // 1. Shorter string prefix: "Loading…" -> "Loading"
    const cShort = createContainer(renderToString(() => span$({ txt: 'Loading…' }), { hydrate: true }).html);
    const rShort = hydrate(cShort, () => span$({ txt: 'Loading' }));
    expect(rShort.hydrated).toBe(true);
    expect(cShort.textContent).toBe('Loading');
    expect(rShort.mismatches).toHaveLength(1);
    expect(rShort.mismatches[0]?.kind).toBe('text');

    // 2. Empty string: "Server" -> ""
    const cEmpty = createContainer(renderToString(() => span$({ txt: 'Server' }), { hydrate: true }).html);
    const rEmpty = hydrate(cEmpty, () => {
      const s = span$({});
      s.node.append('');
      return s;
    });
    expect(rEmpty.hydrated).toBe(true);
    expect(cEmpty.textContent).toBe('');
    expect(rEmpty.mismatches).toHaveLength(1);
    expect(rEmpty.mismatches[0]?.kind).toBe('text');

    // 3. Empty explicit Text node: "Server" -> Text("")
    const cEmptyNode = createContainer(renderToString(() => span$({ txt: 'Server' }), { hydrate: true }).html);
    let emptyText!: Text;
    const rEmptyNode = hydrate(cEmptyNode, () => {
      const s = span$({});
      emptyText = document.createTextNode('');
      s.node.appendChild(emptyText);
      return s;
    });
    expect(rEmptyNode.hydrated).toBe(true);
    expect(cEmptyNode.textContent).toBe('');
    expect(rEmptyNode.mismatches).toHaveLength(1);
    expect(rEmptyNode.mismatches[0]?.kind).toBe('text');
    emptyText.data = 'Live';
    expect(cEmptyNode.textContent).toBe('Live');

    // 4. Replaced text: "Server" -> "Client"
    const cReplace = createContainer(renderToString(() => span$({ txt: 'Server' }), { hydrate: true }).html);
    const rReplace = hydrate(cReplace, () => span$({ txt: 'Client' }));
    expect(rReplace.hydrated).toBe(true);
    expect(cReplace.textContent).toBe('Client');
    expect(rReplace.mismatches).toHaveLength(1);
    expect(rReplace.mismatches[0]?.kind).toBe('text');
  });

  it('preserves cross-island radio group selection during replay and replays independent requestSubmit()', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };

    // 1. Cross-island radio group
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const islandAHtml = renderToString(() => input({ type: 'radio', name: 'plan', value: 'a' }), {
      hydrate: true,
    }).html;
    const islandBHtml = renderToString(() => input({ type: 'radio', name: 'plan', value: 'b' }), {
      hydrate: true,
    }).html;
    const islandA = createContainer(islandAHtml);
    const islandB = createContainer(islandBHtml);
    const radioA = islandA.querySelector('input') as HTMLInputElement;
    const radioB = islandB.querySelector('input') as HTMLInputElement;

    radioA.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    radioB.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(radioA.checked).toBe(false);
    expect(radioB.checked).toBe(true);

    hydrate(islandA, () => input({ type: 'radio', name: 'plan', value: 'a' }), {
      replayEvents: replayQueuedEvents,
      stopEventReplay: false,
    });
    expect(radioA.checked).toBe(false);
    expect(radioB.checked).toBe(true);

    // 2. click on submit button followed by independent requestSubmit() replays BOTH submits
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const formHtml = renderToString(
      () => {
        const form = document.createElement('form');
        const btn = document.createElement('button');
        btn.type = 'submit';
        btn.textContent = 'Go';
        form.append(btn);
        return form;
      },
      { hydrate: true },
    ).html;
    const formContainer = createContainer(formHtml);
    const formEl = formContainer.querySelector('form') as HTMLFormElement;
    const submitBtn = formContainer.querySelector('button') as HTMLButtonElement;
    submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    let submitCount = 0;
    hydrate(
      formContainer,
      () => {
        const form = document.createElement('form');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submitCount++;
        });
        const btn = document.createElement('button');
        btn.type = 'submit';
        btn.textContent = 'Go';
        form.append(btn);
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submitCount).toBe(2);
  });

  it('hydrates a flat list of 2,000 items cleanly in linear time', () => {
    const build = () => {
      const ul = document.createElement('ul');
      for (let i = 0; i < 2000; i++) {
        const li = document.createElement('li');
        li.textContent = `Item ${i}`;
        ul.appendChild(li);
      }
      return ul;
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const firstLi = container.querySelector('li');
    const lastLi = container.querySelectorAll('li')[1999];

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(container.querySelector('li')).toBe(firstLi);
    expect(container.querySelectorAll('li')[1999]).toBe(lastLi);
  });

  it('recognizes CJS Control instances across separate ESM/CJS module copies in mount() and hydrate()', () => {
    const require = createRequire(path.join(process.cwd(), 'package.json'));
    const signalsCjs = require('@control.ts/signals') as {
      div$: (props: { className?: string; txt?: string }) => {
        node: HTMLElement;
        destroy: () => void;
        subscribe: (fn: () => void) => void;
      };
    };

    let destroyed = 0;
    const buildCjs = () => {
      const el = signalsCjs.div$({ className: 'cjs-root', txt: 'Mixed' });
      el.subscribe(() => {
        destroyed++;
      });
      return el;
    };

    // mount() recognizes CJS Control via Symbol.for('control.ts/Control')
    const mountContainer = createContainer('');
    const cjsApp = buildCjs();
    mount(mountContainer, cjsApp as unknown as BaseComponent<HTMLElement>);
    expect(mountContainer.firstElementChild).toBe(cjsApp.node);
    mount(mountContainer, div({ txt: 'Replaced' }));
    expect(destroyed).toBe(1);

    // hydrate() destroys CJS Control on mismatch fallback
    destroyed = 0;
    const mismatchContainer = createContainer('<span data-ch="0">Wrong</span>');
    const res = hydrate(mismatchContainer, () => buildCjs() as unknown as BaseComponent<HTMLElement>, {
      mismatchStrategy: 'recover',
    });
    expect(res.hydrated).toBe(false);
    expect(destroyed).toBe(1);
    res.app.destroy();
    expect(destroyed).toBe(2);
  });

  it('skips already-adopted text nodes during repeated insertBefore() and after textContent assignment', () => {
    // (a) Multiple insertBefore(createTextNode(...), ref) before the same ref
    const c1 = createContainer(
      renderToString(
        () => {
          const p = document.createElement('p');
          p.append('AB');
          const ref = document.createElement('span');
          ref.textContent = '!';
          p.append(ref);
          return p;
        },
        { hydrate: true },
      ).html,
    );
    let t1!: Text;
    let t2!: Text;
    const r1 = hydrate(c1, () => {
      const p = document.createElement('p');
      const ref = document.createElement('span');
      ref.textContent = '!';
      p.append(ref);
      t1 = document.createTextNode('A');
      t2 = document.createTextNode('B');
      p.insertBefore(t1, ref);
      p.insertBefore(t2, ref);
      return p;
    });
    expect(r1.hydrated).toBe(true);
    expect(r1.mismatches).toEqual([]);
    expect(c1.textContent).toBe('AB!');
    t1.data = 'X';
    t2.data = 'Y';
    expect(c1.textContent).toBe('XY!');

    // (b) el.textContent = 'Hello'; el.append(' World')
    const c2 = createContainer(renderToString(() => div({ txt: 'Hello World' }), { hydrate: true }).html);
    const r2 = hydrate(c2, () => {
      const d = div({});
      d.textContent = 'Hello';
      d.append(' World');
      return d;
    });
    expect(r2.hydrated).toBe(true);
    expect(c2.textContent).toBe('Hello World');
  });

  it('validates intended sibling order for insertBefore prepends and detects reversed inserts before shared anchor', () => {
    // (a) Valid prepend: server [a, b, c], client appendChild(c); insertBefore(b, c); insertBefore(a, b)
    const validHtml = renderToString(
      () => {
        const root = div({});
        const a = document.createElement('span');
        a.textContent = 'a';
        const b = document.createElement('span');
        b.textContent = 'b';
        const c = document.createElement('span');
        c.textContent = 'c';
        root.append(a, b, c);
        return root;
      },
      { hydrate: true },
    ).html;
    const cValid = createContainer(validHtml);
    const rValid = hydrate(cValid, () => {
      const root = div({});
      const a = document.createElement('span');
      a.textContent = 'a';
      const b = document.createElement('span');
      b.textContent = 'b';
      const c = document.createElement('span');
      c.textContent = 'c';
      root.appendChild(c);
      root.insertBefore(b, c);
      root.insertBefore(a, b);
      return root;
    });
    expect(rValid.hydrated).toBe(true);
    expect(rValid.mismatches).toEqual([]);
    expect(cValid.textContent).toBe('abc');

    // (a2) Valid insertBefore(element, textNode) when another adopted element follows textNode
    const textRefBuild = () => {
      const d = document.createElement('div');
      const a = document.createElement('span');
      a.textContent = 'A';
      const b = document.createElement('span');
      b.textContent = 'B';
      const t = document.createTextNode('Hello');
      d.appendChild(b);
      d.insertBefore(t, b);
      d.insertBefore(a, t);
      return d;
    };
    const cTextRef = createContainer(renderToString(textRefBuild, { hydrate: true }).html);
    const rTextRef = hydrate(cTextRef, textRefBuild);
    expect(rTextRef.hydrated).toBe(true);
    expect(rTextRef.mismatches).toEqual([]);
    expect(cTextRef.textContent).toBe('AHelloB');

    // (b) Reversed insertBefore before shared anchor: server [item0, item1, anchor], client appendChild(anchor); insertBefore(item1, anchor); insertBefore(item0, anchor)
    const revHtml = renderToString(
      () => {
        const root = div({});
        const i0 = document.createElement('span');
        i0.textContent = '0';
        const i1 = document.createElement('span');
        i1.textContent = '1';
        const anchor = document.createElement('span');
        anchor.textContent = '|';
        root.append(i0, i1, anchor);
        return root;
      },
      { hydrate: true },
    ).html;
    const cRev = createContainer(revHtml);
    const rRev = hydrate(cRev, () => {
      const root = div({});
      const i0 = document.createElement('span');
      i0.textContent = '0';
      const i1 = document.createElement('span');
      i1.textContent = '1';
      const anchor = document.createElement('span');
      anchor.textContent = '|';
      root.appendChild(anchor);
      root.insertBefore(i1, anchor);
      root.insertBefore(i0, anchor);
      return root;
    });
    expect(rRev.hydrated).toBe(false);
    expect(rRev.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);
  });

  it('splits partially consumed server text cleanly for empty Text("") insertion, inserts missing text before nextChild, and reports accurate mid-node mismatch', () => {
    // 1. Empty Text('') mid-node split
    const splitHtml = renderToString(
      () => {
        const d = div({});
        d.append('Hello ', document.createTextNode(''), 'World');
        return d;
      },
      { hydrate: true },
    ).html;
    const cSplit = createContainer(splitHtml);
    let mid!: Text;
    const rSplit = hydrate(cSplit, () => {
      const d = div({});
      mid = document.createTextNode('');
      d.append('Hello ', mid, 'World');
      return d;
    });
    expect(rSplit.hydrated).toBe(true);
    expect(rSplit.mismatches).toEqual([]);
    mid.data = 'X';
    expect(cSplit.textContent).toBe('Hello XWorld');

    // 2. Missing text candidate inserts before state.nextChild (does not skip unadopted elements)
    const noLeadingHtml = renderToString(
      () => {
        const d = div({});
        const s = span$({ txt: 'A' });
        d.append(s.node);
        return d;
      },
      { hydrate: true },
    ).html;
    const cNoLead = createContainer(noLeadingHtml);
    const rNoLead = hydrate(cNoLead, () => {
      const d = div({});
      const s = span$({ txt: 'A' });
      d.append('Hello', s.node);
      return d;
    });
    expect(rNoLead.hydrated).toBe(true);
    expect(cNoLead.firstElementChild?.innerHTML).toBe('Hello<span>A</span>');

    // 3. Server <div><span>A</span>Hello</div> vs client d.append('Hello'); d.append(s.node)
    const trailingHtml = renderToString(
      () => {
        const d = div({});
        const s = span$({ txt: 'A' });
        d.append(s.node, 'Hello');
        return d;
      },
      { hydrate: true },
    ).html;
    const cTrail = createContainer(trailingHtml);
    const rTrail = hydrate(cTrail, () => {
      const d = div({});
      const s = span$({ txt: 'A' });
      d.append('Hello');
      d.append(s.node);
      return d;
    });
    expect(rTrail.hydrated).toBe(true);
    expect(cTrail.firstElementChild?.innerHTML).toBe('Hello<span>A</span>');

    // 4. Mid-node Text mismatch reports actual remainder before truncation
    const midHtml = renderToString(() => div({ txt: 'Hello World' }), { hydrate: true }).html;
    const cMid = createContainer(midHtml);
    const rMid = hydrate(cMid, () => {
      const d = div({});
      d.append('Hello ', document.createTextNode('Universe'));
      return d;
    });
    expect(rMid.hydrated).toBe(true);
    expect(cMid.textContent).toBe('Hello Universe');
    expect(rMid.mismatches).toMatchObject([{ kind: 'text', expected: 'Universe', actual: 'World' }]);
  });

  it('exposes only application cancellation to delegated click handlers during replay', () => {
    const tpl = document.createElement('template');
    tpl.innerHTML = renderEventReplayScript(['click', 'input', 'change']);
    new Function(tpl.content.querySelector('script')!.textContent!)();
    const build = () => {
      const wrapper = document.createElement('div');
      wrapper.appendChild(input({ type: 'checkbox' }));
      return wrapper;
    };
    const root = createContainer(renderToString(build, { hydrate: true }).html);
    const checkbox = root.querySelector('input')!;
    checkbox.click();
    checkbox.click();
    const seen: string[] = [];
    hydrate(
      root,
      () => {
        const wrapper = build();
        wrapper.querySelector('input')!.addEventListener(
          'click',
          (event) => {
            event.returnValue = false;
          },
          { once: true },
        );
        wrapper.addEventListener('click', (event) => seen.push(`${event.defaultPrevented}/${event.returnValue}`));
        wrapper.addEventListener('change', () => seen.push('change'));
        return wrapper;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seen).toEqual(['true/false', 'false/true', 'change']);
    expect(checkbox.checked).toBe(true);
  });

  it('skips queued input/change when checkbox click is defaultPrevented and preserves external form="id" radio groups', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };

    // 1. Prevented checkbox click skips queued input/change
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const cbHtml = renderToString(() => input({ type: 'checkbox', checked: false }), { hydrate: true }).html;
    const cbContainer = createContainer(cbHtml);
    const serverCb = cbContainer.querySelector('input') as HTMLInputElement;
    serverCb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const cbEvents: string[] = [];
    hydrate(
      cbContainer,
      () => {
        const el = input({ type: 'checkbox', checked: false });
        el.addEventListener('click', (e) => {
          e.preventDefault();
          cbEvents.push('click');
        });
        el.addEventListener('input', () => cbEvents.push('input'));
        el.addEventListener('change', () => cbEvents.push('change'));
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(cbEvents).toEqual(['click']);

    // 2. External form="id" radio controls across islands
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const extForm = document.createElement('form');
    extForm.id = 'ext-plan-form';
    document.body.appendChild(extForm);

    const buildRadio = (val: string) => {
      const el = input({ type: 'radio', name: 'plan', value: val });
      el.setAttribute('form', 'ext-plan-form');
      return el;
    };
    const islandA = createContainer(renderToString(() => buildRadio('a'), { hydrate: true }).html);
    const islandB = createContainer(renderToString(() => buildRadio('b'), { hydrate: true }).html);
    const radioA = islandA.querySelector('input') as HTMLInputElement;
    const radioB = islandB.querySelector('input') as HTMLInputElement;

    radioA.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    radioB.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(radioA.form).toBe(extForm);
    expect(radioB.form).toBe(extForm);
    expect(radioA.checked).toBe(false);
    expect(radioB.checked).toBe(true);

    hydrate(islandA, () => buildRadio('a'), {
      replayEvents: replayQueuedEvents,
      stopEventReplay: false,
    });
    expect(radioA.checked).toBe(false);
    expect(radioB.checked).toBe(true);
  });

  it('flags adopted-but-unattached child nodes as unadopted-node mismatch', () => {
    const menu = (showEdit: boolean) => {
      const button = document.createElement('button');
      button.textContent = 'Edit';
      return showEdit ? div({}, button) : div({});
    };

    const { html } = renderToString(() => menu(true), { hydrate: true });

    const recoverContainer = createContainer(html);
    const recovered = hydrate(recoverContainer, () => menu(false), { mismatchStrategy: 'recover' });
    expect(recovered.hydrated).toBe(false);
    expect(recoverContainer.innerHTML).toBe('<div></div>');
    expect(recovered.mismatches.length).toBeGreaterThan(0);
    expect(recovered.mismatches.some((m) => m.kind === 'unadopted-node')).toBe(true);

    const throwContainer = createContainer(html);
    expect(() => hydrate(throwContainer, () => menu(false), { mismatchStrategy: 'throw' })).toThrow(
      HydrationMismatchError,
    );
  });

  it('replays label-driven checkbox clicks (for and nested) and consecutive checkbox clicks accurately', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };

    // 1. <label for="newsletter">Subscribe</label><input id="newsletter" type="checkbox">
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const forBuild = () =>
      div({}, label({ htmlFor: 'newsletter', txt: 'Subscribe' }), input({ id: 'newsletter', type: 'checkbox' }));
    const forContainer = createContainer(renderToString(forBuild, { hydrate: true }).html);
    const forLabel = forContainer.querySelector('label') as HTMLLabelElement;
    const forCb = forContainer.querySelector('input') as HTMLInputElement;
    forLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(forCb.checked).toBe(true);

    const forCounts = { click: 0, input: 0, change: 0 };
    hydrate(
      forContainer,
      () => {
        const el = forBuild();
        const cb = el.querySelector('input')!;
        cb.addEventListener('click', () => forCounts.click++);
        cb.addEventListener('input', () => forCounts.input++);
        cb.addEventListener('change', () => forCounts.change++);
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(forCb.checked).toBe(true);
    expect(forCounts).toEqual({ click: 1, input: 1, change: 1 });

    // 2. Nested <label><input type="checkbox">Subscribe</label>
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const nestedBuild = () => {
      const el = label({}, input({ type: 'checkbox' }));
      el.append('Subscribe');
      return el;
    };
    const nestedContainer = createContainer(renderToString(nestedBuild, { hydrate: true }).html);
    const nestedLabel = nestedContainer.querySelector('label') as HTMLLabelElement;
    const nestedCb = nestedContainer.querySelector('input') as HTMLInputElement;
    nestedLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(nestedCb.checked).toBe(true);

    const nestedCounts = { click: 0, input: 0, change: 0 };
    hydrate(
      nestedContainer,
      () => {
        const el = nestedBuild();
        const cb = el.querySelector('input')!;
        cb.addEventListener('click', () => nestedCounts.click++);
        cb.addEventListener('input', () => nestedCounts.input++);
        cb.addEventListener('change', () => nestedCounts.change++);
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(nestedCb.checked).toBe(true);
    expect(nestedCounts).toEqual({ click: 1, input: 1, change: 1 });

    // 3. Two consecutive pre-hydration clicks on an unchecked checkbox
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const doubleContainer = createContainer(
      renderToString(() => input({ type: 'checkbox', checked: false }), { hydrate: true }).html,
    );
    const doubleCb = doubleContainer.querySelector('input') as HTMLInputElement;
    doubleCb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    doubleCb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(doubleCb.checked).toBe(false);

    const seenStates: boolean[] = [];
    const doubleCounts = { click: 0, input: 0, change: 0 };
    hydrate(
      doubleContainer,
      () => {
        const cb = input({ type: 'checkbox', checked: false });
        cb.addEventListener('click', () => {
          doubleCounts.click++;
          seenStates.push(cb.checked);
        });
        cb.addEventListener('input', () => doubleCounts.input++);
        cb.addEventListener('change', () => doubleCounts.change++);
        return cb;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seenStates).toEqual([true, false]);
    expect(doubleCb.checked).toBe(false);
    expect(doubleCounts).toEqual({ click: 2, input: 2, change: 2 });
  });

  it('allows client to set value on an untouched <select> with implicit default selection', () => {
    const buildServer = () => select({}, option({ value: 'a', txt: 'A' }), option({ value: 'b', txt: 'B' }));
    const { html } = renderToString(buildServer, { hydrate: true });
    const container = createContainer(html);
    const selEl = container.querySelector('select') as HTMLSelectElement;
    expect(selEl.value).toBe('a');

    const result = hydrate(container, () => {
      const sel = select({}, option({ value: 'a', txt: 'A' }), option({ value: 'b', txt: 'B' }));
      sel.value = 'b';
      return sel;
    });
    expect(result.hydrated).toBe(true);
    expect(selEl.value).toBe('b');
  });

  it('removes entirely omitted stale server text and reconciles trailing text in detached containers', () => {
    // 1. Server <div><span>A</span>old</div> vs client <div><span>A</span></div>
    const staleHtml = renderToString(
      () => {
        const d = div({});
        const s = span$({ txt: 'A' });
        d.append(s.node, 'old');
        return d;
      },
      { hydrate: true },
    ).html;
    const staleContainer = createContainer(staleHtml);
    const rStale = hydrate(staleContainer, () => {
      const d = div({});
      const s = span$({ txt: 'A' });
      d.append(s.node);
      return d;
    });
    expect(rStale.hydrated).toBe(true);
    expect(staleContainer.innerHTML).toBe('<div><span>A</span></div>');
    expect(rStale.mismatches).toHaveLength(1);
    expect(rStale.mismatches[0]).toMatchObject({ kind: 'text', expected: '', actual: 'old' });

    // 2. Detached container with partially matched text ("Loading…" -> "Loading")
    const detached = document.createElement('div');
    detached.innerHTML = renderToString(() => span$({ txt: 'Loading…' }), { hydrate: true }).html;
    const rDetached = hydrate(detached, () => {
      const s = span$({});
      s.node.append('Loading');
      return s;
    });
    expect(rDetached.hydrated).toBe(true);
    expect(detached.textContent).toBe('Loading');
    expect(rDetached.mismatches).toHaveLength(1);
    expect(rDetached.mismatches[0]).toMatchObject({ kind: 'text', expected: '', actual: '…' });
  });

  it('preserves SubmitEvent.submitter during event replay', () => {
    const runScriptTag = (html: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      new Function(tpl.content.querySelector('script')?.textContent ?? '')();
    };
    runScriptTag(renderEventReplayScript(['submit']));

    const formBuild = () => {
      const form = document.createElement('form');
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.textContent = 'Save';
      form.append(btn);
      return form;
    };
    const container = createContainer(renderToString(formBuild, { hydrate: true }).html);
    const formEl = container.querySelector('form') as HTMLFormElement;
    const submitBtn = container.querySelector('button') as HTMLButtonElement;
    formEl.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: submitBtn }));

    let seenSubmitter: HTMLElement | null | undefined;
    hydrate(
      container,
      () => {
        const form = formBuild();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          seenSubmitter = (e as SubmitEvent).submitter;
        });
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seenSubmitter).toBe(submitBtn);
  });

  it('destroys Control when replayEvents throws in empty fallback or structural mismatch recovery', () => {
    // 1. Empty fallback
    const emptyContainer = createContainer('');
    const emptySig = $(0);
    const emptySpy = vi.fn();
    expect(() =>
      hydrate(
        emptyContainer,
        () => {
          const root = div$({ txt: 'Fresh' });
          root.subscribe(emptySig.subscribe(emptySpy));
          return root;
        },
        {
          replayEvents: () => {
            throw new Error('empty-replay-boom');
          },
        },
      ),
    ).toThrow('empty-replay-boom');
    emptySpy.mockClear();
    emptySig.value = 1;
    expect(emptySpy).not.toHaveBeenCalled();

    // 2. Structural mismatch recovery
    const mismatchHtml = renderToString(() => div$({}, span$({ txt: 'Server' })), { hydrate: true }).html;
    const mismatchContainer = createContainer(mismatchHtml);
    const mismatchSig = $(0);
    const mismatchSpy = vi.fn();
    expect(() =>
      hydrate(
        mismatchContainer,
        () => {
          const root = div$({}, new BaseComponent({ tag: 'p', txt: 'Client' }));
          root.subscribe(mismatchSig.subscribe(mismatchSpy));
          return root;
        },
        {
          mismatchStrategy: 'recover',
          replayEvents: () => {
            throw new Error('recover-replay-boom');
          },
        },
      ),
    ).toThrow('recover-replay-boom');
    mismatchSpy.mockClear();
    mismatchSig.value = 1;
    expect(mismatchSpy).not.toHaveBeenCalled();
  });

  it('preserves <textarea> defaultValue without emitting bogus text mismatches', () => {
    const build = () => {
      const area = document.createElement('textarea');
      area.value = 'initial';
      return area;
    };
    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const res = hydrate(container, build);
    expect(res.hydrated).toBe(true);
    expect(res.mismatches).toEqual([]);
    const area = container.firstChild as HTMLTextAreaElement;
    expect(area.value).toBe('initial');
    expect(area.defaultValue).toBe('initial');
  });

  it('detects adopted children removed before render returns as unadopted mismatches', () => {
    const html = renderToString(() => div$({}, span$({ txt: 'A' })), { hydrate: true }).html;
    const container = createContainer(html);
    expect(() =>
      hydrate(
        container,
        () => {
          const root = div$({});
          const child = span$({ txt: 'A' });
          root.append(child);
          child.remove();
          return root;
        },
        { mismatchStrategy: 'throw' },
      ),
    ).toThrow(HydrationMismatchError);
  });

  it('does not treat all-disabled <select> as dirty', () => {
    const build = (pick?: string) => {
      const s = select(
        {},
        option({ value: 'a', disabled: true, txt: 'A' }),
        option({ value: 'b', disabled: true, txt: 'B' }),
      );
      if (pick) s.value = pick;
      return s;
    };
    const { html } = renderToString(() => build(), { hydrate: true });
    const container = createContainer(html);
    const res = hydrate(container, () => build('b'));
    expect(res.hydrated).toBe(true);
    expect((container.firstChild as HTMLSelectElement).value).toBe('b');
  });

  it('honors preventDefault() on label-activated control clicks and preserves prevented checkbox state', () => {
    const runScriptTag = (tag: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = tag;
      const script = tpl.content.querySelector('script');
      if (script?.textContent) (0, eval)(script.textContent);
    };

    // 1. Label click -> control click listener calls preventDefault() -> input/change skipped & checked stays false
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const html = renderToString(
      () => div({}, label({ htmlFor: 'sub', txt: 'Subscribe' }), input({ id: 'sub', type: 'checkbox' })),
      { hydrate: true },
    ).html;
    const container = createContainer(html);
    const serverLabel = container.querySelector('label') as HTMLLabelElement;
    const serverCb = container.querySelector('input') as HTMLInputElement;
    serverLabel.click();
    expect(serverCb.checked).toBe(true);

    const log: string[] = [];
    hydrate(
      container,
      () => {
        const lbl = label({ htmlFor: 'sub', txt: 'Subscribe' });
        const cb = input({ id: 'sub', type: 'checkbox' });
        cb.addEventListener('click', (e) => {
          e.preventDefault();
          log.push('click-prevented');
        });
        cb.addEventListener('input', () => log.push('input'));
        cb.addEventListener('change', () => log.push('change'));
        return div({}, lbl, cb);
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(log).toEqual(['click-prevented']);
    expect(serverCb.checked).toBe(false);

    // 2. Interactive <a> inside <label> does not swallow subsequent checkbox click
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const linkHtml = renderToString(
      () => {
        const link = document.createElement('a');
        link.href = '#terms';
        link.textContent = 'Terms';
        const lbl = label({ htmlFor: 'agree' });
        lbl.append(link);
        return div({}, lbl, input({ id: 'agree', type: 'checkbox' }));
      },
      { hydrate: true },
    ).html;
    const linkContainer = createContainer(linkHtml);
    const serverLink = linkContainer.querySelector('a') as HTMLAnchorElement;
    const serverAgree = linkContainer.querySelector('input') as HTMLInputElement;
    serverLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    serverAgree.click();

    const agreeLog: string[] = [];
    hydrate(
      linkContainer,
      () => {
        const link = document.createElement('a');
        link.href = '#terms';
        link.textContent = 'Terms';
        link.addEventListener('click', (e) => {
          e.preventDefault();
          agreeLog.push('link');
        });
        const lbl = label({ htmlFor: 'agree' });
        lbl.append(link);
        const cb = input({ id: 'agree', type: 'checkbox' });
        cb.addEventListener('click', () => agreeLog.push('cb-click'));
        cb.addEventListener('change', () => agreeLog.push('cb-change'));
        return div({}, lbl, cb);
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(agreeLog).toEqual(['link', 'cb-click', 'cb-change']);
    expect(serverAgree.checked).toBe(true);
  });

  it('never triggers native form submit on replay and distinguishes invalid clicks from independent requestSubmit()', () => {
    const runScriptTag = (tag: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = tag;
      const script = tpl.content.querySelector('script');
      if (script?.textContent) (0, eval)(script.textContent);
    };

    const buildForm = () => {
      const form = document.createElement('form');
      const field = input({ type: 'text', required: true });
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.textContent = 'Submit';
      const altBtn = document.createElement('button');
      altBtn.type = 'submit';
      altBtn.textContent = 'Alt';
      form.append(field, btn, altBtn);
      return form;
    };

    // 1. Invalid form click -> fill input -> replay click -> 0 submissions
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const c1 = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const f1 = c1.querySelector('form')!;
    const i1 = c1.querySelector('input')!;
    const b1 = c1.querySelectorAll('button')[0]!;
    const invalid = vi.fn();
    f1.addEventListener('invalid', invalid, true);
    b1.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(invalid).toHaveBeenCalledTimes(1);
    i1.value = 'filled';

    let submits1 = 0;
    let clicks1 = 0;
    hydrate(
      c1,
      () => {
        const form = buildForm();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submits1++;
        });
        form.querySelectorAll('button')[0]!.addEventListener('click', () => clicks1++);
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(clicks1).toBe(1);
    expect(submits1).toBe(0);

    // 2. Invalid click + independent submit, replayed click calls preventDefault() -> 1 submission
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const c2 = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const f2 = c2.querySelector('form')!;
    const i2 = c2.querySelector('input')!;
    const b2 = c2.querySelectorAll('button')[0]!;
    b2.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    i2.value = 'filled';
    f2.requestSubmit(b2);

    let submits2 = 0;
    hydrate(
      c2,
      () => {
        const form = buildForm();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submits2++;
        });
        form.querySelectorAll('button')[0]!.addEventListener('click', (e) => e.preventDefault());
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submits2).toBe(1);

    // 3. Valid click + submit -> 1 submission (0 when replayed click calls preventDefault())
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const c3 = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const f3 = c3.querySelector('form')!;
    const i3 = c3.querySelector('input')!;
    const b3 = c3.querySelectorAll('button')[0]!;
    i3.value = 'ok';
    f3.checkValidity = () => true;
    b3.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    let submits3 = 0;
    hydrate(
      c3,
      () => {
        const form = buildForm();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submits3++;
        });
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submits3).toBe(1);

    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const c3b = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const f3b = c3b.querySelector('form')!;
    const i3b = c3b.querySelector('input')!;
    const b3b = c3b.querySelectorAll('button')[0]!;
    i3b.value = 'ok';
    f3b.checkValidity = () => true;
    b3b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    let submits3b = 0;
    hydrate(
      c3b,
      () => {
        const form = buildForm();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submits3b++;
        });
        form.querySelectorAll('button')[0]!.addEventListener('click', (e) => e.preventDefault());
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submits3b).toBe(0);

    // 4. Valid click + independent requestSubmit() -> 2 submissions
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const c4 = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const f4 = c4.querySelector('form')!;
    const i4 = c4.querySelector('input')!;
    const b4 = c4.querySelectorAll('button')[0]!;
    const alt4 = c4.querySelectorAll('button')[1]!;
    i4.value = 'ok';
    f4.checkValidity = () => true;
    b4.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    f4.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: alt4 }));

    let submits4 = 0;
    hydrate(
      c4,
      () => {
        const form = buildForm();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submits4++;
        });
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submits4).toBe(2);

    // A listener already present during capture cancels the original click.
    // Neither independent submission belongs to that click.
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const container = createContainer(renderToString(buildForm, { hydrate: true }).html);
    const form = container.querySelector('form')!;
    const button = form.querySelector('button')!;
    form.querySelector('input')!.value = 'ok';
    button.addEventListener('click', (e) => e.preventDefault(), { once: true });
    button.click();
    form.requestSubmit();
    form.requestSubmit(button);
    const submitters: Array<HTMLElement | null> = [];
    hydrate(
      container,
      () => {
        const app = buildForm();
        app.querySelector('button')!.addEventListener('click', (e) => e.preventDefault());
        app.addEventListener('submit', (e) => submitters.push(e.submitter));
        return app;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submitters).toEqual([null, button]);
  });

  it('preserves user input and focus for text-first insertBefore and preserves existing reused Text nodes', () => {
    const build = () => {
      const root = document.createElement('div');
      const field = input({ value: 'seed' });
      const text = document.createTextNode('units');
      root.appendChild(text);
      root.insertBefore(field, text);
      return root;
    };

    const { html } = renderToString(build, { hydrate: true });
    const container = createContainer(html);
    const serverInput = container.querySelector('input') as HTMLInputElement;
    serverInput.value = 'typed';
    serverInput.focus();

    const result = hydrate(container, build);
    expect(result.hydrated).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(container.querySelector('input')).toBe(serverInput);
    expect(serverInput.value).toBe('typed');
    expect(document.activeElement).toBe(serverInput);
    expect(result.app.textContent).toBe('units');

    // Reusing an existing server Text node preserves its content without mismatch
    const reuseBuild = () => {
      const p = document.createElement('p');
      p.appendChild(p.firstChild ?? document.createTextNode('Hi'));
      return p;
    };
    const reuseContainer = createContainer(renderToString(reuseBuild, { hydrate: true }).html);
    const reuseRes = hydrate(reuseContainer, reuseBuild);
    expect(reuseRes.hydrated).toBe(true);
    expect(reuseRes.mismatches).toEqual([]);
    expect(reuseContainer.innerHTML).toBe('<p>Hi</p>');
  });

  it('produces distinct IDs for colliding nested hydrationBoundary segments', () => {
    const buildA = () =>
      hydrationBoundary('a/b', () => hydrationBoundary('c', () => div({ id: createId('el'), txt: 'A' })));
    const buildB = () =>
      hydrationBoundary('a', () => hydrationBoundary('b/c', () => div({ id: createId('el'), txt: 'B' })));

    const htmlA = renderToString(buildA, { hydrate: true }).html;
    const htmlB = renderToString(buildB, { hydrate: true }).html;
    const cA = createContainer(htmlA);
    const cB = createContainer(htmlB);
    const idA = cA.firstElementChild!.id;
    const idB = cB.firstElementChild!.id;
    expect(idA).not.toBe(idB);

    const resA = hydrate(cA, buildA);
    const resB = hydrate(cB, buildB);
    expect(resA.hydrated).toBe(true);
    expect(resB.hydrated).toBe(true);
    expect(resA.mismatches).toEqual([]);
    expect(resB.mismatches).toEqual([]);
  });

  it('handles manual checkbox clicks, capture stopPropagation, prevented multi-clicks, label preventDefault, and invalid label-submit', () => {
    const runScriptTag = (tag: string): void => {
      const tpl = document.createElement('template');
      tpl.innerHTML = tag;
      const script = tpl.content.querySelector('script');
      if (script?.textContent) (0, eval)(script.textContent);
    };

    // (a) 2 manual checkbox clicks without __ck see [true, false]
    resetEventReplay();
    (window as unknown as { __CONTROL_EVENT_REPLAY__: unknown }).__CONTROL_EVENT_REPLAY__ = {
      queue: [] as Array<{ type: string; target: Node }>,
      paused: false,
      stop() {},
    };
    const cManual = createContainer(renderToString(() => input({ type: 'checkbox' }), { hydrate: true }).html);
    const cbManual = cManual.querySelector('input') as HTMLInputElement;
    cbManual.checked = false;
    const rq = (window as unknown as { __CONTROL_EVENT_REPLAY__: { queue: Array<{ type: string; target: Node }> } })
      .__CONTROL_EVENT_REPLAY__.queue;
    rq.push({ type: 'click', target: cbManual }, { type: 'click', target: cbManual });

    const seenManual: boolean[] = [];
    hydrate(
      cManual,
      () => {
        const el = input({ type: 'checkbox' });
        el.addEventListener('click', () => seenManual.push(el.checked));
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seenManual).toEqual([true, false]);
    expect(cbManual.checked).toBe(false);

    // (b) Capture-phase stopPropagation() on invalid form click still produces 0 submits
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const formBuild = () => {
      const form = document.createElement('form');
      const field = input({ type: 'text', required: true });
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.textContent = 'Go';
      form.append(field, btn);
      return form;
    };
    const cStop = createContainer(renderToString(formBuild, { hydrate: true }).html);
    const fStop = cStop.querySelector('form')!;
    const iStop = cStop.querySelector('input')!;
    const bStop = cStop.querySelector('button')!;
    fStop.checkValidity = () => iStop.value.length > 0;
    bStop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    iStop.value = 'filled';

    let submitsStop = 0;
    hydrate(
      cStop,
      () => {
        const form = formBuild();
        form.addEventListener('click', (e) => e.stopPropagation(), true);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          submitsStop++;
        });
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(submitsStop).toBe(0);

    // (c) 2 consecutive checkbox clicks where every click calls preventDefault() end with cb.checked === false
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const cPrev2 = createContainer(renderToString(() => input({ type: 'checkbox' }), { hydrate: true }).html);
    const cbPrev2 = cPrev2.querySelector('input') as HTMLInputElement;
    cbPrev2.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    cbPrev2.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(cbPrev2.checked).toBe(false);

    const seenPrev2: boolean[] = [];
    hydrate(
      cPrev2,
      () => {
        const el = input({ type: 'checkbox' });
        el.addEventListener('click', (e) => {
          e.preventDefault();
          seenPrev2.push(el.checked);
        });
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(seenPrev2).toEqual([true, true]);
    expect(cbPrev2.checked).toBe(false);

    // (d) <label for="cb"> click where label listener calls preventDefault() ends with cb.checked === false
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'input', 'change']));
    const lblBuild = () =>
      div({}, label({ htmlFor: 'lbl-cb', txt: 'Opt-in' }), input({ id: 'lbl-cb', type: 'checkbox' }));
    const cLbl = createContainer(renderToString(lblBuild, { hydrate: true }).html);
    const lLbl = cLbl.querySelector('label') as HTMLLabelElement;
    const cbLbl = cLbl.querySelector('input') as HTMLInputElement;
    lLbl.click();
    expect(cbLbl.checked).toBe(true);

    let cbClicks = 0;
    hydrate(
      cLbl,
      () => {
        const el = lblBuild();
        el.querySelector('label')!.addEventListener('click', (e) => e.preventDefault());
        el.querySelector('input')!.addEventListener('click', () => cbClicks++);
        return el;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(cbClicks).toBe(0);
    expect(cbLbl.checked).toBe(false);

    // (e) <label for="go"> on invalid form + independent submit when label click calls preventDefault() -> 1 submit
    resetEventReplay();
    runScriptTag(renderEventReplayScript(['click', 'submit']));
    const lblSubmitBuild = () => {
      const form = document.createElement('form');
      const field = input({ type: 'text', required: true });
      const btn = document.createElement('button');
      btn.id = 'go';
      btn.type = 'submit';
      btn.textContent = 'Go';
      const lbl = label({ htmlFor: 'go', txt: 'Submit' });
      form.append(field, btn, lbl);
      return form;
    };
    const cLblSub = createContainer(renderToString(lblSubmitBuild, { hydrate: true }).html);
    const fLblSub = cLblSub.querySelector('form')!;
    const iLblSub = cLblSub.querySelector('input')!;
    const bLblSub = cLblSub.querySelector('button')!;
    const lLblSub = cLblSub.querySelector('label')!;
    fLblSub.checkValidity = () => iLblSub.value.length > 0;
    lLblSub.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    iLblSub.value = 'ok';
    fLblSub.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: bLblSub }));

    let lblSubmits = 0;
    hydrate(
      cLblSub,
      () => {
        const form = lblSubmitBuild();
        form.querySelector('label')!.addEventListener('click', (e) => e.preventDefault());
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          lblSubmits++;
        });
        return form;
      },
      { replayEvents: replayQueuedEvents },
    );
    expect(lblSubmits).toBe(1);
  });

  it('catches non-order refChild insertBefore, reconciles multi-text runs around insertBefore, and flags out-of-order self-candidate Text', () => {
    // 1. div.insertBefore(span, div.firstChild) against <div>Hello<span></span></div> -> unexpected-child
    const helloSpanHtml = renderToString(
      () => {
        const d = div({});
        d.append('Hello', span$({}).node);
        return d;
      },
      { hydrate: true },
    ).html;
    const c1 = createContainer(helloSpanHtml);
    const r1 = hydrate(c1, () => {
      const d = div({});
      const s = span$({}).node;
      d.append('Hello', s);
      d.insertBefore(s, d.firstChild);
      return d;
    });
    expect(r1.hydrated).toBe(false);
    expect(r1.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);

    // 2a. Multi-text run before insertBefore: appendChild(t1('Hello ')); appendChild(t2('World')); insertBefore(span, t1);
    const spanTextBuild = () => {
      const d = document.createElement('div');
      const s = document.createElement('span');
      const t1 = document.createTextNode('Hello ');
      const t2 = document.createTextNode('World');
      d.appendChild(t1);
      d.appendChild(t2);
      d.insertBefore(s, t1);
      return d;
    };
    const c2a = createContainer(renderToString(spanTextBuild, { hydrate: true }).html);
    const serverSpanA = c2a.querySelector('span');
    const r2a = hydrate(c2a, spanTextBuild);
    expect(r2a.hydrated).toBe(true);
    expect(r2a.mismatches).toEqual([]);
    expect(c2a.querySelector('span')).toBe(serverSpanA);
    expect(c2a.textContent).toBe('Hello World');

    // 2b. Interleaved text after insertBefore: appendChild(t1('Hello ')); insertBefore(span, t1); appendChild(t2('World'));
    const interleavedBuild = () => {
      const d = document.createElement('div');
      const s = document.createElement('span');
      const t1 = document.createTextNode('Hello ');
      const t2 = document.createTextNode('World');
      d.appendChild(t1);
      d.insertBefore(s, t1);
      d.appendChild(t2);
      return d;
    };
    const c2b = createContainer(renderToString(interleavedBuild, { hydrate: true }).html);
    const serverSpanB = c2b.querySelector('span');
    const r2b = hydrate(c2b, interleavedBuild);
    expect(r2b.hydrated).toBe(true);
    expect(r2b.mismatches).toEqual([]);
    expect(c2b.querySelector('span')).toBe(serverSpanB);
    expect(c2b.textContent).toBe('Hello World');

    // 3. Out-of-order self-candidate Text: div.insertBefore(div.lastChild, span) against <div><span></span>Hi</div>
    const spanHiHtml = renderToString(
      () => {
        const d = div({});
        d.append(span$({}).node, 'Hi');
        return d;
      },
      { hydrate: true },
    ).html;
    const c3 = createContainer(spanHiHtml);
    const r3 = hydrate(c3, () => {
      const d = div({});
      const s = span$({}).node;
      if (d.lastChild) d.insertBefore(d.lastChild, s);
      d.append(s);
      return d;
    });
    expect(r3.hydrated).toBe(false);
    expect(r3.mismatches.some((m) => m.kind === 'unexpected-child')).toBe(true);
  });

  it('encodes top-level hydrationBoundary scopes without colliding with nested boundaries or islands', () => {
    const htmlAB = renderToString(() => hydrationBoundary('a/b', () => div({ id: createId('x') })), {
      hydrate: true,
    }).html;
    const htmlA_B = renderToString(
      () => hydrationBoundary('a', () => hydrationBoundary('b', () => div({ id: createId('x') }))),
      { hydrate: true },
    ).html;
    const idAB = /id="([^"]+)"/.exec(htmlAB)?.[1];
    const idA_B = /id="([^"]+)"/.exec(htmlA_B)?.[1];
    expect(idAB).not.toBe(idA_B);

    const userIslandLike = renderToString(() => hydrationBoundary('i:Card:a:0', () => div({ id: createId('x') })), {
      hydrate: true,
    }).html;
    expect(userIslandLike).not.toContain('data-ch="i:Card:a:0:0"');
    expect(userIslandLike).toContain('data-ch="i%3ACard%3Aa%3A0:0"');
  });
});

describe('readSsrData (@control.ts/ssr/client)', () => {
  it('reads, validates, and optionally removes serialized SSR payload', () => {
    const tag = serializeSsrData({ v: 1, path: '/movies', data: { count: 3 } });
    document.body.insertAdjacentHTML('beforeend', tag);

    const payload = readSsrData<{ count: number }>();
    expect(payload).toEqual({ v: 1, path: '/movies', data: { count: 3 } });
    expect(document.getElementById('__CONTROL_SSR_DATA__')).not.toBeNull();

    const removed = readSsrData<{ count: number }>({ remove: true });
    expect(removed?.data?.count).toBe(3);
    expect(document.getElementById('__CONTROL_SSR_DATA__')).toBeNull();
  });

  it('preserves serializer receiver (this) and supports custom id', () => {
    const customSerializer = {
      tag: 'custom-v1',
      stringify(value: unknown) {
        return JSON.stringify(value);
      },
      parse(this: { tag: string }, raw: string) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        return { ...parsed, parsedBy: this.tag };
      },
    };
    document.body.insertAdjacentHTML(
      'beforeend',
      serializeSsrData({ v: 1, path: '/x' }, { id: 'MY_DATA', serializer: customSerializer }),
    );

    const payload = readSsrData({ id: 'MY_DATA', serializer: customSerializer }) as Record<string, unknown> | null;
    expect(payload).toEqual({ v: 1, path: '/x', parsedBy: 'custom-v1' });
  });

  it('returns null for missing, malformed, or invalid-schema payloads and accepts omitted v', () => {
    expect(readSsrData()).toBeNull();

    document.body.innerHTML = `<script id="__CONTROL_SSR_DATA__" type="application/json">{"path":"/movies","data":{"ok":true}}</script>`;
    expect(readSsrData()).toEqual({ path: '/movies', data: { ok: true } });

    document.body.innerHTML = `<script id="__CONTROL_SSR_DATA__" type="application/json">[]</script>`;
    expect(readSsrData()).toBeNull();

    document.body.innerHTML = `<script id="__CONTROL_SSR_DATA__" type="application/json">{bad json</script>`;
    expect(readSsrData()).toBeNull();

    document.body.innerHTML = `<script id="__CONTROL_SSR_DATA__" type="application/json">{"v":2,"path":"/"}</script>`;
    expect(readSsrData()).toBeNull();

    document.body.innerHTML = `<script id="__CONTROL_SSR_DATA__" type="application/json">{"v":1,"path":123}</script>`;
    expect(readSsrData()).toBeNull();
  });
});
