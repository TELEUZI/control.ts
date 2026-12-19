import { describe, expect, it, vi } from 'vitest';

import { BaseComponent } from '../base-component';
import { Control } from '../control';
import { mount } from '../mount';

describe('mount()', () => {
  it('mounts and replaces plain HTMLElements while preserving siblings outside the container', () => {
    const shell = document.createElement('main');
    const neighbor = document.createElement('aside');
    const container = document.createElement('section');
    shell.append(neighbor, container);
    container.textContent = 'loading';

    const first = document.createElement('article');
    const second = document.createElement('div');

    mount(container, first);
    expect(container.childNodes).toHaveLength(1);
    expect(container.firstChild).toBe(first);

    mount(container, second);
    expect(container.childNodes).toHaveLength(1);
    expect(container.firstChild).toBe(second);
    expect(first.parentNode).toBeNull();
    expect(shell.firstChild).toBe(neighbor);
  });

  it('destroys replaced BaseComponent roots once and preserves subscriptions when remounting the same instance', () => {
    const container = document.createElement('section');
    const first = new BaseComponent({ tag: 'div', id: 'first' });
    const second = new BaseComponent({ tag: 'div', id: 'second' });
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

    mount(container, document.createElement('p'));
    expect(firstCleanup).toHaveBeenCalledTimes(1);
    expect(secondCleanup).toHaveBeenCalledTimes(1);
  });

  it('keeps a mounted component alive when transferring it to a different container', () => {
    const source = document.createElement('section');
    const target = document.createElement('section');
    const app = new BaseComponent({ tag: 'div' });
    const cleanup = vi.fn();
    app.subscribe(cleanup);

    mount(source, app);
    mount(target, app);
    mount(source, document.createElement('div'));

    expect(target.firstChild).toBe(app.node);
    expect(cleanup).not.toHaveBeenCalled();

    mount(target, document.createElement('div'));
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('transfers a managed descendant by node to a different container without destroying it', () => {
    const source = document.createElement('section');
    const target = document.createElement('section');
    const child = new BaseComponent({ tag: 'span' });
    const app = new BaseComponent({ tag: 'div' }, new BaseComponent({ tag: 'div' }, child));
    const childCleanup = vi.fn();
    const rootCleanup = vi.fn();
    child.subscribe(childCleanup);
    app.subscribe(rootCleanup);

    mount(source, app);
    mount(target, child.node);
    mount(source, document.createElement('div'));

    expect(target.firstChild).toBe(child.node);
    expect(child.parent).toBeNull();
    expect(rootCleanup).toHaveBeenCalledTimes(1);
    expect(childCleanup).not.toHaveBeenCalled();

    mount(target, document.createElement('div'));
    expect(childCleanup).toHaveBeenCalledTimes(1);
  });

  it.each(['component', 'node'] as const)('promotes a managed child passed as a %s without destroying it', (input) => {
    const container = document.createElement('section');
    const child = new BaseComponent({ tag: 'span' });
    const previous = new BaseComponent({ tag: 'div' }, child);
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

  it('registers direct Control subclasses and keeps Control.findByNode working', () => {
    class CustomControl extends Control<HTMLDivElement> {
      protected _node = document.createElement('div');
      protected children: Control[] = [];

      public add(child: Control): void {
        this.children.push(child);
        this._node.append(child.node);
      }
    }

    const container = document.createElement('section');
    const root = new CustomControl();
    const leaf = new CustomControl();
    root.add(leaf);
    const rootCleanup = vi.fn();
    const leafCleanup = vi.fn();
    root.subscribe(rootCleanup);
    leaf.subscribe(leafCleanup);

    expect(Control.findByNode(root, root.node)).toBe(root);
    expect(Control.findByNode(root, leaf.node)).toBe(leaf);
    expect(Control.findByNode(root, document.createElement('div'))).toBeUndefined();

    mount(container, root);
    expect(container.firstChild).toBe(root.node);

    mount(container, document.createElement('div'));
    expect(rootCleanup).toHaveBeenCalledTimes(1);
    expect(leafCleanup).toHaveBeenCalledTimes(1);
  });

  it('keeps the previous root mounted if inserting the replacement throws', () => {
    const container = document.createElement('section');
    const previous = new BaseComponent({ tag: 'div' });
    const cleanup = vi.fn();
    previous.subscribe(cleanup);
    mount(container, previous);

    expect(() => mount(container, container)).toThrow(DOMException);
    expect(container.firstChild).toBe(previous.node);
    expect(cleanup).not.toHaveBeenCalled();

    mount(container, document.createElement('div'));
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
