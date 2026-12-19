import type { AnyBaseComponent } from '@control.ts/control';
import { effect, type ReadonlySignal, untracked } from '@preact/signals-core';

import type { BaseComponent } from './base-component';

export interface KeyedListOptions<T, K, C extends AnyBaseComponent = BaseComponent> {
  items: ReadonlySignal<readonly T[]>;
  key: (item: T) => K;
  render: (item: T, key: K) => C;
  update?: (component: C, item: T, key: K) => void;
  pool?: Map<K, C>;
  disposeRemoved?: boolean;
}

export function syncKeyedList<T, K, C extends AnyBaseComponent = BaseComponent>(
  container: AnyBaseComponent,
  options: KeyedListOptions<T, K, C>,
): () => void {
  const ownedMap = new Map<K, C>();
  const pool = options.pool ?? ownedMap;
  const disposeRemoved = options.disposeRemoved ?? !options.pool;
  let activeKeys: K[] = [];
  let stopped = false;

  const reconcile = (nextItems: readonly T[]): void => {
    if (stopped) return;

    const uniqueItems: Array<{ item: T; key: K }> = [];
    const nextKeySet = new Set<K>();
    for (const item of nextItems) {
      const itemKey = options.key(item);
      if (nextKeySet.has(itemKey)) continue;
      nextKeySet.add(itemKey);
      uniqueItems.push({ item, key: itemKey });
    }

    for (const oldKey of activeKeys) {
      if (nextKeySet.has(oldKey)) continue;
      const oldComp = ownedMap.get(oldKey);
      ownedMap.delete(oldKey);
      if (!oldComp) continue;
      if (disposeRemoved) {
        if (pool === ownedMap) {
          pool.delete(oldKey);
        }
        oldComp.destroy();
      } else if (oldComp.parent === container) {
        oldComp.remove();
      }
    }

    const ordered: C[] = [];
    for (const { item, key: itemKey } of uniqueItems) {
      let comp = pool.get(itemKey);
      if (!comp) {
        comp = options.render(item, itemKey);
        pool.set(itemKey, comp);
      } else {
        options.update?.(comp, item, itemKey);
      }
      ownedMap.set(itemKey, comp);
      ordered.push(comp);
    }

    const { ownerDocument } = container.node;
    const focused = ownerDocument.activeElement;

    for (let i = 0; i < ordered.length; i++) {
      const comp = ordered[i]!;
      const current = container.children[i];
      if (comp.parent === container && current === comp) continue;
      if (current && current !== comp) {
        container.insertBefore(comp, current);
      } else {
        container.append(comp);
      }
    }

    if (focused instanceof HTMLElement && focused !== ownerDocument.activeElement && container.node.contains(focused)) {
      focused.focus({ preventScroll: true });
    }

    activeKeys = uniqueItems.map((entry) => entry.key);
  };

  let disposeEffect: (() => void) | null = null;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    const subIndex = container.subscriptions.indexOf(stop);
    if (subIndex !== -1) {
      container.subscriptions.splice(subIndex, 1);
    }
    disposeEffect?.();
  };

  container.subscribe(stop);
  disposeEffect = effect(() => {
    if (stopped) return;
    const nextItems = options.items.value;
    untracked(() => reconcile(nextItems));
  });
  if (stopped) {
    disposeEffect();
  }

  return stop;
}
