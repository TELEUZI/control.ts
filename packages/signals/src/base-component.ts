import type { AnyBaseComponent, Props } from '@control.ts/control';
import { BaseComponent as CoreBaseComponent, type PossibleChild } from '@control.ts/control';
import { type Signal, untracked } from '@preact/signals-core';

import { $$ } from './signals';
import { getValue$, isSignal } from './utils';

export type SignalProps<T extends HTMLElement = HTMLElement> = {
  [K in keyof Props<T>]: Signal<Props<T>[K]> | Props<T>[K];
} & {
  tag?: keyof HTMLElementTagNameMap;
  // Allow plain style OR a reactive signal that resolves to Partial<CSSStyleDeclaration>
  style?: Partial<CSSStyleDeclaration> | Signal<Partial<CSSStyleDeclaration> | undefined>;
};

export type BaseComponentProps<T extends HTMLElement = HTMLElement> = SignalProps<T>;

export type BaseComponentChild<T extends HTMLElement = HTMLElement> =
  | PossibleChild<T, BaseComponent<T>>
  | PossibleChild<T, AnyBaseComponent>
  | Signal<BaseComponent<T> | null>
  | (() => BaseComponent<T> | null);

interface ChildSlot {
  stop(): void;
  dispose(): void;
}

export class BaseComponent<T extends HTMLElement = HTMLElement> extends CoreBaseComponent<
  T,
  SignalProps<T>,
  BaseComponentChild<HTMLElement>
> {
  private static readonly readonlyProps = new Set(['tag', 'tagName', 'txt', 'style']);
  // Keep slots created by a subclass during applyProps in the core constructor.
  declare private childSlots?: Set<ChildSlot>;

  constructor(props: SignalProps<T>, ...children: BaseComponentChild<HTMLElement>[]) {
    super(props);
    if (children.length === 0) return;
    try {
      this.appendChildren(children);
    } catch (error) {
      for (const slot of this.childSlots ?? []) slot.stop();
      for (const child of this.children) {
        this.subscribe(() => {
          if (child.parent === this) child.destroy();
        });
      }
      try {
        this.unsubscribeAll();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Failed to render and clean up children', {
          cause: cleanupError,
        });
      }
      throw error;
    }
  }

  protected override applyProps(props: SignalProps<T>): void {
    if (props.txt) {
      (props as unknown as Record<string, unknown>).textContent = props.txt;
    }
    if (props.style) {
      if (isSignal(props.style)) {
        // Reactive style — apply initial value then subscribe
        const initial = props.style.peek();
        if (initial) this.applyStyle(initial);
        this.subscriptions.push(
          props.style.subscribe((newStyle) => {
            if (newStyle) this.applyStyle(newStyle);
          }),
        );
      } else {
        this.applyStyle(props.style);
      }
    }
    const node = this._node as Record<string, unknown>;
    for (const [key, value] of Object.entries(props)) {
      if (BaseComponent.readonlyProps.has(key)) {
        continue;
      }
      node[key] = untracked(() => getValue$(value));
      if (isSignal(value)) {
        this.subscriptions.push(value.subscribe((newValue) => (node[key] = newValue)));
      }
    }
  }

  public override append(child: NonNullable<BaseComponentChild<HTMLElement>>): void {
    if (child == null) {
      return;
    }
    if (child instanceof CoreBaseComponent || child instanceof HTMLElement) {
      super.append(child);
    } else if (typeof child === 'function') {
      this.appendSignalChild($$(child), false);
    } else if (isSignal(child)) {
      this.appendSignalChild(child, true);
    }
  }

  public override destroyChildren(): void {
    do {
      for (const slot of this.childSlots ?? []) slot.stop();
      for (const slot of this.childSlots ?? []) slot.dispose();
      super.destroyChildren();
    } while (this.childSlots?.size);
  }

  private appendSignalChild(signal: Signal<BaseComponent | null>, reuse: boolean): void {
    const anchor = document.createComment('');
    this._node.append(anchor);
    const slots = (this.childSlots ??= new Set());
    const hidden = new Set<BaseComponent>();
    let active: BaseComponent | null = null;
    let untrackActive: (() => void) | undefined;
    let unsubscribe: (() => void) | undefined;
    let stopped = false;
    const slot: ChildSlot = {
      stop() {
        stopped = true;
        const stop = unsubscribe;
        unsubscribe = undefined;
        stop?.();
      },
      dispose: () => {
        slot.stop();
        untrackActive?.();
        active = null;
        anchor.remove();
        for (const branch of hidden) branch.destroy();
        slots.delete(slot);
        const index = this.subscriptions.indexOf(slot.dispose);
        if (index !== -1) this.subscriptions.splice(index, 1);
      },
    };
    slots.add(slot);
    this.subscribe(slot.dispose);

    try {
      unsubscribe = signal.subscribe((next) => {
        if (stopped || next === active) return;
        const previous = active;
        previous?.remove();
        const retained = reuse && !stopped ? previous : null;
        if (retained) {
          hidden.add(retained);
          this.trackChildRelease(retained, () => hidden.delete(retained));
        }
        try {
          if (next && !stopped) {
            this.insertChildBeforeNode(next, anchor.nextSibling);
            if (next.parent === this && next.node.parentNode === this._node) {
              active = next;
              untrackActive = this.trackChildRelease(next, () => {
                active = null;
                untrackActive = undefined;
              });
            }
          }
        } finally {
          if (!retained) previous?.destroy();
        }
      });
      if (stopped) slot.stop();
    } catch (error) {
      slot.dispose();
      throw error;
    }
  }
}
