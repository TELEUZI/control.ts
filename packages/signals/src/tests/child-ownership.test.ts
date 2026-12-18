import { describe, expect, it, vi } from 'vitest';

import { div$ } from '../component-tags';
import { $ } from '../signals';

describe('reactive child ownership', () => {
  it('does not claim a reactive branch transferred by a connected callback', () => {
    const branch = div$({});
    const target = div$({});
    const current = $<typeof branch | null>(null);
    const host = div$({}, current);
    const cleanup = vi.fn();
    branch.subscribe(cleanup);
    customElements.define(
      'signal-redirect-branch',
      class extends HTMLElement {
        public connectedCallback(): void {
          if (branch.node.parentNode === host.node) branch.moveTo(target);
        }
      },
    );
    branch.node.append(document.createElement('signal-redirect-branch'));
    document.body.append(host.node, target.node);

    try {
      current.value = branch;
      current.value = null;
      host.destroy();
      expect(target.node.firstChild).toBe(branch.node);
      expect(target.children).toEqual([branch]);
      expect(branch.parent).toBe(target);
      expect(cleanup).not.toHaveBeenCalled();
      target.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    } finally {
      host.node.remove();
      target.node.remove();
    }
  });

  it('reuses a hidden branch in its original position and releases all owned branches on destroy', () => {
    const text = $('initial');
    const click = vi.fn();
    const first = div$({ id: 'first', txt: text, onclick: click });
    const second = div$({ id: 'second', txt: text });
    const neighbor = div$({ id: 'neighbor' });
    const firstCleanup = vi.fn();
    const secondCleanup = vi.fn();
    first.subscribe(firstCleanup);
    second.subscribe(secondCleanup);
    const current = $<typeof first | null>(first);
    const host = div$({}, current, neighbor);

    current.value = second;
    expect([...host.node.children]).toEqual([second.node, neighbor.node]);
    expect(host.children).toEqual([second, neighbor]);
    expect(first.parent).toBeNull();

    current.value = null;
    expect(host.children).toEqual([neighbor]);
    expect(second.parent).toBeNull();

    current.value = first;
    expect(host.node.firstElementChild).toBe(first.node);
    expect(host.children).toEqual([first, neighbor]);
    first.node.click();
    expect(click).toHaveBeenCalledTimes(1);
    expect(firstCleanup).not.toHaveBeenCalled();
    expect(secondCleanup).not.toHaveBeenCalled();

    host.destroy();
    text.value = 'after destroy';
    current.value = div$({ id: 'later' });

    expect(host.children).toEqual([]);
    expect(host.node.childNodes).toHaveLength(0);
    expect(first.node.textContent).toBe('initial');
    expect(second.node.textContent).toBe('initial');
    expect(firstCleanup).toHaveBeenCalledTimes(1);
    expect(secondCleanup).toHaveBeenCalledTimes(1);
  });

  it('releases a branch hidden by null when its host is destroyed', () => {
    const text = $('before');
    const branch = div$({ txt: text });
    const current = $<typeof branch | null>(branch);
    const host = div$({}, current);

    current.value = null;
    host.destroy();
    text.value = 'after';

    expect(branch.parent).toBeNull();
    expect(branch.node.textContent).toBe('before');
  });

  it('disposes each factory branch as it is replaced and stops evaluating the factory on destroy', () => {
    const step = $(0);
    const text = $('initial');
    const cleanup = vi.fn();
    const render = vi.fn(() => {
      const branch = div$({ id: `branch-${step.value}`, txt: text });
      branch.subscribe(cleanup);
      return branch;
    });
    const host = div$({}, render);
    const first = host.node.firstElementChild;
    if (!first) throw new Error('Expected the first branch to be rendered');

    for (let index = 1; index <= 1000; index++) step.value = index;

    expect(host.children).toHaveLength(1);
    expect(host.node.childElementCount).toBe(1);
    expect(host.children[0]?.node.id).toBe('branch-1000');
    expect(cleanup).toHaveBeenCalledTimes(1000);
    text.value = 'active';
    expect(first.textContent).toBe('initial');
    const last = host.node.firstElementChild;
    expect(last?.textContent).toBe('active');

    host.destroy();
    step.value++;
    text.value = 'after destroy';
    expect(render).toHaveBeenCalledTimes(1001);
    expect(cleanup).toHaveBeenCalledTimes(1001);
    expect(last?.textContent).toBe('active');
  });

  it.each(['active', 'hidden'])('does not destroy a transferred %s branch', (visibility) => {
    const branch = div$({});
    const cleanup = vi.fn();
    branch.subscribe(cleanup);
    const current = $<typeof branch | null>(branch);
    const host = div$({}, current);
    const target = div$({});
    if (visibility === 'hidden') current.value = null;

    target.append(branch);
    current.value = null;
    expect(target.node.firstElementChild).toBe(branch.node);
    branch.remove();
    host.destroy();

    expect(cleanup).not.toHaveBeenCalled();
    branch.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('releases ownership when a hidden branch is mounted in a plain HTMLElement', () => {
    const branch = div$({});
    const current = $<typeof branch | null>(branch);
    const host = div$({}, current);
    const target = document.createElement('section');

    current.value = null;
    branch.appendTo(target);
    host.destroy();

    expect(target.firstElementChild).toBe(branch.node);
    expect(branch.parent).toBeNull();
  });

  it('stops every slot before child cleanup can trigger another render', () => {
    const update = $(false);
    const render = vi.fn(() => (update.value ? div$({ id: 'unexpected' }) : null));
    const staticChild = div$({});
    const hidden = div$({});
    const current = $<typeof hidden | null>(hidden);
    const host = div$({}, staticChild, current, render);
    hidden.subscribe(() => {
      update.value = true;
    });
    staticChild.subscribe(() => {
      current.value = div$({ id: 'unexpected' });
    });
    current.value = null;

    host.destroyChildren();

    expect(render).toHaveBeenCalledTimes(1);
    expect(host.children).toEqual([]);
    expect(host.node.childNodes).toHaveLength(0);
    expect(host.subscriptions).toHaveLength(0);
  });

  it('disposes a slot created by a child during destroyChildren', () => {
    const child = div$({});
    const host = div$({}, child);
    const update = $(false);
    child.subscribe(() => host.append(() => (update.value ? div$({}) : null)));

    host.destroyChildren();
    update.value = true;

    expect(host.children).toEqual([]);
    expect(host.node.childNodes).toHaveLength(0);
    expect(host.subscriptions).toHaveLength(0);
  });

  it('cleans up earlier slots when a later child fails during construction', () => {
    const branch = div$({});
    const cleanup = vi.fn();
    branch.subscribe(cleanup);
    const current = $(branch);

    expect(() =>
      div$({}, current, () => {
        throw new Error('render failed');
      }),
    ).toThrow('render failed');

    const next = div$({});
    current.value = next;
    expect(next.parent).toBeNull();
    expect(branch.parent).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('continues construction rollback if an earlier child also throws during cleanup', () => {
    const failing = div$({});
    const sibling = div$({});
    const renderFailure = new Error('render failed');
    const cleanupFailure = new Error('cleanup failed');
    failing.subscribe(() => {
      throw cleanupFailure;
    });
    const cleanup = vi.fn();
    sibling.subscribe(cleanup);

    expect(() =>
      div$({}, $(failing), $(sibling), () => {
        throw renderFailure;
      }),
    ).toThrow(expect.objectContaining({ errors: [renderFailure, cleanupFailure] }));

    expect(sibling.parent).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('keeps the new branch owned when cleanup of the previous factory branch throws', () => {
    const step = $(0);
    const cleanup = vi.fn();
    const host = div$({}, () => {
      const branch = div$({ id: `branch-${step.value}` });
      branch.subscribe(cleanup);
      return branch;
    });
    host.children[0]?.subscribe(() => {
      throw new Error('cleanup failed');
    });

    expect(() => {
      step.value = 1;
    }).toThrow('cleanup failed');

    expect(host.children[0]?.node.id).toBe('branch-1');
    host.destroy();
    expect(cleanup).toHaveBeenCalledTimes(2);
  });
});
