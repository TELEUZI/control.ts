import { describe, expect, it, vi } from 'vitest';

interface TestComponent<T> {
  node: HTMLElement;
  children: readonly unknown[];
  parent: unknown;
  append(child: T): void;
  insertBefore(child: T, reference: T): void;
  replaceWith(child: T | Comment): void;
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
