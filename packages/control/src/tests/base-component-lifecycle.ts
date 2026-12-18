import { describe, expect, it, vi } from 'vitest';

interface TestComponent<T> {
  node: HTMLElement;
  children: readonly unknown[];
  parent: unknown;
  append(child: T): void;
  insertBefore(child: T, reference: T): void;
  replaceWith(child: T | Comment): void;
  moveTo(parent: T, index?: number): void;
  appendTo(parent: HTMLElement): void;
  remove(): void;
  removeChild(child: T): void;
  destroy(): void;
  subscribe(cleanup: () => void): void;
}

export function testBaseComponentLifecycle<T extends TestComponent<T>>(
  div$: (props: { id?: string }, ...children: T[]) => T,
): void {
  describe('BaseComponent lifecycle', () => {
    it('transfers a child without letting the old parent destroy it', () => {
      const left = div$({});
      const right = div$({});
      const child = div$({});
      const cleanup = vi.fn();
      child.subscribe(cleanup);

      left.append(child);
      right.append(child);
      left.destroy();

      expect(right.node.firstChild).toBe(child.node);
      expect(right.children).toEqual([child]);
      expect(left.children).toEqual([]);
      expect(child.parent).toBe(right);
      expect(cleanup).not.toHaveBeenCalled();

      right.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('moves a child with insertBefore and keeps managed order when reordering it', () => {
      const child = div$({ id: 'moved' });
      const other = div$({ id: 'reordered' });
      const reference = div$({ id: 'reference' });
      const source = div$({}, child);
      const target = div$({}, other, reference);
      const cleanup = vi.fn();
      child.subscribe(cleanup);

      target.insertBefore(child, reference);
      target.insertBefore(other, reference);
      target.insertBefore(reference, reference);
      source.destroy();

      expect([...target.node.children]).toEqual([child.node, other.node, reference.node]);
      expect(target.children).toEqual([child, other, reference]);
      expect(child.parent).toBe(target);
      expect(cleanup).not.toHaveBeenCalled();
    });

    it('uses the final managed index for moveTo, including when plain DOM nodes are present', () => {
      const first = div$({ id: 'first' });
      const second = div$({ id: 'second' });
      const third = div$({ id: 'third' });
      const plain = document.createElement('span');
      const source = div$({}, first, second, third);
      const target = div$({});
      source.node.insertBefore(plain, third.node);
      const cleanup = vi.fn();
      first.subscribe(cleanup);

      first.moveTo(source, 1);
      expect(source.children).toEqual([second, first, third]);
      expect([...source.node.childNodes]).toEqual([second.node, plain, first.node, third.node]);
      third.moveTo(source, 0);
      expect(source.children).toEqual([third, second, first]);

      first.moveTo(target, 10);
      source.destroy();
      expect(target.node.firstChild).toBe(first.node);
      expect(target.children).toEqual([first]);
      expect(first.parent).toBe(target);
      expect(cleanup).not.toHaveBeenCalled();
      target.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it.each([-1, 0.5, NaN, Infinity])('preserves ownership after rejecting moveTo index %s', (index) => {
      const child = div$({});
      const source = div$({}, child);
      const target = div$({}, div$({}));

      expect(() => child.moveTo(target, index)).toThrow(RangeError);
      expect(child.parent).toBe(source);
      expect(source.children).toEqual([child]);
      expect(source.node.firstChild).toBe(child.node);
      expect(target.children).toHaveLength(1);
    });

    it('preserves ownership when the DOM rejects a move into a descendant', () => {
      const descendant = div$({});
      const child = div$({}, descendant);
      const source = div$({}, child);

      expect(() => child.moveTo(descendant)).toThrow(DOMException);
      expect(child.parent).toBe(source);
      expect(source.children).toEqual([child]);
      expect(source.node.firstChild).toBe(child.node);
      expect(child.node.firstChild).toBe(descendant.node);
    });

    it('keeps the owner chosen by a custom element during a nested move', () => {
      const child = div$({});
      const source = div$({}, child);
      const intermediate = div$({});
      const target = div$({});
      customElements.define(
        'lifecycle-redirect-child',
        class extends HTMLElement {
          public connectedCallback(): void {
            if (child.node.parentNode === intermediate.node) child.moveTo(target);
          }
        },
      );
      child.node.append(document.createElement('lifecycle-redirect-child'));
      document.body.append(source.node, intermediate.node, target.node);

      try {
        child.moveTo(intermediate);

        expect(source.children).toEqual([]);
        expect(intermediate.children).toEqual([]);
        expect(child.parent).toBe(target);
        expect(target.children).toEqual([child]);
        intermediate.destroy();
        expect(target.node.firstChild).toBe(child.node);
      } finally {
        source.node.remove();
        intermediate.node.remove();
        target.node.remove();
      }
    });

    it('tracks the actual insertion order if the reference moves during a custom element callback', () => {
      const first = div$({ id: 'first' });
      const reference = div$({ id: 'reference' });
      const second = div$({ id: 'second' });
      const third = div$({ id: 'third' });
      const child = div$({ id: 'moved' });
      const source = div$({}, child);
      const target = div$({}, first, reference, second, third);
      const elsewhere = div$({});
      customElements.define(
        'lifecycle-redirect-reference',
        class extends HTMLElement {
          public connectedCallback(): void {
            if (child.node.parentNode === target.node) reference.moveTo(elsewhere);
          }
        },
      );
      child.node.append(document.createElement('lifecycle-redirect-reference'));
      document.body.append(source.node, target.node, elsewhere.node);

      try {
        child.moveTo(target, 1);

        expect([...target.node.children]).toEqual([first.node, child.node, second.node, third.node]);
        expect(target.children).toEqual([first, child, second, third]);
        expect(elsewhere.children).toEqual([reference]);
      } finally {
        source.node.remove();
        target.node.remove();
        elsewhere.node.remove();
      }
    });

    it('releases the old owner if a raw append is redirected by a custom element', () => {
      const child = div$({});
      const source = div$({}, child);
      const intermediate = document.createElement('section');
      const target = document.createElement('section');
      customElements.define(
        'lifecycle-redirect-raw-append',
        class extends HTMLElement {
          public connectedCallback(): void {
            if (child.node.parentNode === intermediate) target.append(child.node);
          }
        },
      );
      child.node.append(document.createElement('lifecycle-redirect-raw-append'));
      document.body.append(source.node, intermediate, target);

      try {
        child.appendTo(intermediate);

        expect(child.parent).toBeNull();
        expect(source.children).toEqual([]);
        source.destroy();
        expect(target.firstChild).toBe(child.node);
      } finally {
        source.node.remove();
        intermediate.remove();
        target.remove();
      }
    });

    it.each(['remove', 'removeChild'])('detaches with %s and keeps subscriptions until destroy', (method) => {
      const child = div$({});
      const owner = div$({}, child);
      const next = div$({});
      const cleanup = vi.fn();
      child.subscribe(cleanup);

      next.removeChild(child);
      expect(owner.node.firstChild).toBe(child.node);
      for (let count = 0; count < 2; count++) {
        if (method === 'remove') child.remove();
        else owner.removeChild(child);
      }

      expect(child.node.parentNode).toBeNull();
      expect(child.parent).toBeNull();
      expect(owner.children).toEqual([]);
      owner.destroy();
      expect(cleanup).not.toHaveBeenCalled();

      next.append(child);
      next.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('does not remove a node from another container through its former owner', () => {
      const child = div$({});
      const owner = div$({}, child);
      const plain = document.createElement('section');
      plain.append(child.node);

      owner.removeChild(child);

      expect(plain.firstChild).toBe(child.node);
      expect(child.parent).toBeNull();
      expect(owner.children).toEqual([]);
    });

    it('replaces a managed child and transfers ownership without destroying the old child', () => {
      const before = div$({ id: 'before' });
      const original = div$({ id: 'original' });
      const after = div$({ id: 'after' });
      const target = div$({}, before, original, after);
      const replacement = div$({ id: 'replacement' });
      const source = div$({}, replacement);
      const originalCleanup = vi.fn();
      const replacementCleanup = vi.fn();
      original.subscribe(originalCleanup);
      replacement.subscribe(replacementCleanup);

      original.replaceWith(replacement);
      source.destroy();

      expect([...target.node.children]).toEqual([before.node, replacement.node, after.node]);
      expect(target.children).toEqual([before, replacement, after]);
      expect(original.parent).toBeNull();
      expect(replacement.parent).toBe(target);
      expect(replacementCleanup).not.toHaveBeenCalled();

      target.destroy();
      expect(originalCleanup).not.toHaveBeenCalled();
      expect(replacementCleanup).toHaveBeenCalledTimes(1);
      original.destroy();
      expect(originalCleanup).toHaveBeenCalledTimes(1);
    });

    it('replaces with a sibling and detaches the wrapper when replaced by a DOM node', () => {
      const first = div$({ id: 'first' });
      const middle = div$({ id: 'middle' });
      const last = div$({ id: 'last' });
      const parent = div$({}, first, middle, last);

      last.replaceWith(first);
      first.replaceWith(first);
      expect([...parent.node.children]).toEqual([middle.node, first.node]);
      expect(parent.children).toEqual([middle, first]);
      expect(last.parent).toBeNull();

      const marker = document.createComment('replacement');
      first.replaceWith(marker);
      expect([...parent.node.childNodes]).toEqual([middle.node, marker]);
      expect(parent.children).toEqual([middle]);
      expect(first.parent).toBeNull();
    });

    it('unlinks a directly destroyed child and cleans up the remaining siblings once', () => {
      const child = div$({});
      const firstSibling = div$({});
      const secondSibling = div$({});
      const parent = div$({}, child, firstSibling, secondSibling);
      const childCleanup = vi.fn();
      const firstCleanup = vi.fn();
      const secondCleanup = vi.fn();
      child.subscribe(childCleanup);
      firstSibling.subscribe(firstCleanup);
      secondSibling.subscribe(secondCleanup);

      child.destroy();
      child.destroy();

      expect(child.parent).toBeNull();
      expect(child.node.parentNode).toBeNull();
      expect(parent.children).toEqual([firstSibling, secondSibling]);
      expect(childCleanup).toHaveBeenCalledTimes(1);

      parent.destroy();
      expect(parent.children).toEqual([]);
      expect([firstSibling.parent, secondSibling.parent]).toEqual([null, null]);
      expect(childCleanup).toHaveBeenCalledTimes(1);
      expect(firstCleanup).toHaveBeenCalledTimes(1);
      expect(secondCleanup).toHaveBeenCalledTimes(1);
    });

    it('keeps a sibling that is transferred during parent cleanup', () => {
      const first = div$({});
      const sibling = div$({});
      const source = div$({}, first, sibling);
      const target = div$({});
      const cleanup = vi.fn();
      first.subscribe(() => target.append(sibling));
      sibling.subscribe(cleanup);

      source.destroy();

      expect(source.children).toEqual([]);
      expect(target.children).toEqual([sibling]);
      expect(target.node.firstChild).toBe(sibling.node);
      expect(sibling.parent).toBe(target);
      expect(cleanup).not.toHaveBeenCalled();
      target.destroy();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it.each(['child', 'parent'] as const)('can retry destroying the %s after a descendant cleanup throws', (start) => {
      const failing = div$({});
      const sibling = div$({});
      const child = div$({}, failing, sibling);
      const parent = div$({}, child);
      const cleanup = vi.fn();
      const afterFailure = vi.fn();
      const failingCleanup = vi.fn(() => {
        throw new Error('cleanup failed');
      });
      failing.subscribe(failingCleanup);
      failing.subscribe(afterFailure);
      sibling.subscribe(cleanup);

      expect(() => ({ child, parent })[start].destroy()).toThrow('cleanup failed');
      expect(afterFailure).toHaveBeenCalledTimes(1);
      expect(child.parent).toBe(parent);
      expect(parent.children).toEqual([child]);
      expect(parent.node.firstChild).toBe(child.node);

      parent.destroy();
      expect(child.node.parentNode).toBeNull();
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(failingCleanup).toHaveBeenCalledTimes(1);
      expect(afterFailure).toHaveBeenCalledTimes(1);
    });

    it('cleans up a new child appended during destruction', () => {
      const first = div$({});
      const lateChild = div$({});
      const parent = div$({}, first);
      const cleanup = vi.fn();
      first.subscribe(() => parent.append(lateChild));
      lateChild.subscribe(cleanup);

      parent.destroy();

      expect(parent.children).toEqual([]);
      expect(lateChild.parent).toBeNull();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });
  });
}
