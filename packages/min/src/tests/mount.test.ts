import { expect, it, vi } from 'vitest';

import { div$ } from '../component-tags';
import { mount } from '../mount';

it('cleans up replaced managed roots once and preserves markup outside the container', () => {
  const shell = document.createElement('main');
  const neighbor = document.createElement('aside');
  const container = document.createElement('section');
  shell.append(neighbor, container);
  container.textContent = 'loading';
  const first = div$({ id: 'first' });
  const second = div$({ id: 'second' });
  const firstCleanup = vi.fn();
  const secondCleanup = vi.fn();
  first.subscribe(firstCleanup);
  second.subscribe(secondCleanup);

  mount(container, first);
  mount(container, first);
  expect(container.childNodes).toHaveLength(1);
  expect(container.firstChild).toBe(first.node);
  expect(firstCleanup).not.toHaveBeenCalled();

  mount(container, second);
  expect(container.firstChild).toBe(second.node);
  expect(firstCleanup).toHaveBeenCalledTimes(1);
  expect(secondCleanup).not.toHaveBeenCalled();

  const plain = document.createElement('article');
  mount(container, plain);
  mount(container, document.createElement('div'));
  expect(plain.parentNode).toBeNull();
  expect(firstCleanup).toHaveBeenCalledTimes(1);
  expect(secondCleanup).toHaveBeenCalledTimes(1);
  expect(shell.firstChild).toBe(neighbor);
});

it('keeps a root alive when remounting it in a different container', () => {
  const first = document.createElement('section');
  const second = document.createElement('section');
  const app = div$({});
  const cleanup = vi.fn();
  app.subscribe(cleanup);

  mount(first, app);
  mount(second, app);
  mount(first, document.createElement('div'));

  expect(second.firstChild).toBe(app.node);
  expect(cleanup).not.toHaveBeenCalled();
  mount(second, document.createElement('div'));
  expect(cleanup).toHaveBeenCalledTimes(1);
});

it('can transfer a managed descendant by node to a different container', () => {
  const first = document.createElement('section');
  const second = document.createElement('section');
  const child = div$({});
  const app = div$({}, div$({}, child));
  const cleanup = vi.fn();
  child.subscribe(cleanup);

  mount(first, app);
  mount(second, child.node);
  mount(first, document.createElement('div'));

  expect(second.firstChild).toBe(child.node);
  expect(child.parent).toBeNull();
  expect(cleanup).not.toHaveBeenCalled();
  mount(second, document.createElement('div'));
  expect(cleanup).toHaveBeenCalledTimes(1);
});

it.each(['component', 'node'])('can promote a child passed as a %s without destroying it', (input) => {
  const container = document.createElement('section');
  const child = div$({});
  const previous = div$({}, child);
  const childCleanup = vi.fn();
  const rootCleanup = vi.fn();
  child.subscribe(childCleanup);
  previous.subscribe(rootCleanup);

  mount(container, previous);
  mount(container, input === 'component' ? child : child.node);

  expect(container.firstChild).toBe(child.node);
  expect(child.parent).toBeNull();
  expect(rootCleanup).toHaveBeenCalledTimes(1);
  expect(childCleanup).not.toHaveBeenCalled();
  mount(container, document.createElement('div'));
  expect(childCleanup).toHaveBeenCalledTimes(1);
});

it('keeps the previous root mounted if the replacement cannot be inserted', () => {
  const container = document.createElement('section');
  const previous = div$({});
  const cleanup = vi.fn();
  previous.subscribe(cleanup);
  mount(container, previous);

  expect(() => mount(container, container)).toThrow(DOMException);
  expect(container.firstChild).toBe(previous.node);
  expect(cleanup).not.toHaveBeenCalled();

  mount(container, document.createElement('div'));
  expect(cleanup).toHaveBeenCalledTimes(1);
});

it('preserves a nested mount triggered by a custom element connecting', () => {
  const container = document.createElement('section');
  const first = div$({});
  const second = div$({});
  const final = div$({});
  const firstCleanup = vi.fn();
  const secondCleanup = vi.fn();
  const finalCleanup = vi.fn();
  first.subscribe(firstCleanup);
  second.subscribe(secondCleanup);
  final.subscribe(finalCleanup);
  customElements.define(
    'mount-on-connect',
    class extends HTMLElement {
      public connectedCallback(): void {
        mount(container, final);
      }
    },
  );
  second.node.append(document.createElement('mount-on-connect'));

  document.body.append(container);
  try {
    mount(container, first);
    mount(container, second);

    expect(container.firstChild).toBe(final.node);
    expect(firstCleanup).toHaveBeenCalledTimes(1);
    expect(secondCleanup).toHaveBeenCalledTimes(1);
    expect(finalCleanup).not.toHaveBeenCalled();
    mount(container, document.createElement('div'));
    expect(finalCleanup).toHaveBeenCalledTimes(1);
  } finally {
    container.remove();
  }
});

it('keeps a sibling moved outside the container during removal', () => {
  const container = document.createElement('section');
  const outside = document.createElement('aside');
  const sibling = document.createElement('span');
  customElements.define(
    'move-sibling-on-disconnect',
    class extends HTMLElement {
      public disconnectedCallback(): void {
        outside.append(sibling);
      }
    },
  );
  container.append(document.createElement('move-sibling-on-disconnect'), sibling);

  document.body.append(container, outside);
  try {
    mount(container, div$({}));

    expect(outside.firstChild).toBe(sibling);
  } finally {
    container.remove();
    outside.remove();
  }
});

it('keeps a mount requested during cleanup as the current root', () => {
  const container = document.createElement('section');
  const first = div$({});
  const second = div$({});
  const final = div$({});
  const secondCleanup = vi.fn();
  const finalCleanup = vi.fn();
  first.subscribe(() => mount(container, final));
  second.subscribe(secondCleanup);
  final.subscribe(finalCleanup);

  mount(container, first);
  mount(container, second);

  expect(container.firstChild).toBe(final.node);
  expect(secondCleanup).toHaveBeenCalledTimes(1);
  expect(finalCleanup).not.toHaveBeenCalled();
  mount(container, document.createElement('div'));
  expect(finalCleanup).toHaveBeenCalledTimes(1);
});

it('keeps the replacement registered when destruction of the old root throws', () => {
  const container = document.createElement('section');
  const first = div$({});
  const second = div$({});
  const cleanup = vi.fn();
  first.subscribe(() => {
    throw new Error('cleanup failed');
  });
  second.subscribe(cleanup);
  mount(container, first);

  expect(() => mount(container, second)).toThrow('cleanup failed');
  expect(container.firstChild).toBe(second.node);

  mount(container, document.createElement('div'));
  expect(cleanup).toHaveBeenCalledTimes(1);
});
