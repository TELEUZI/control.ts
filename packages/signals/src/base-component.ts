import {
  type AnyBaseComponent,
  applyDomProp,
  applyStyle,
  applyText,
  BaseComponent as CoreBaseComponent,
  isIgnoredDomProp,
  type PossibleChild,
  type Props,
  type StyleProps,
} from '@control.ts/control';
import type { ReadonlySignal } from '@preact/signals-core';

import { $$ } from './signals';
import { isSignal } from './utils';

export type SignalProps<T extends HTMLElement = HTMLElement> = {
  [K in keyof Props<T>]: ReadonlySignal<Props<T>[K]> | Props<T>[K];
} & {
  tag?: keyof HTMLElementTagNameMap;
  style?: StyleProps | ReadonlySignal<StyleProps | undefined>;
};

export type BaseComponentProps<T extends HTMLElement = HTMLElement> = SignalProps<T>;

export type BaseComponentChild<T extends HTMLElement = HTMLElement> =
  | PossibleChild<T, BaseComponent<T>>
  | PossibleChild<T, AnyBaseComponent>
  | ReadonlySignal<BaseComponent<T> | null>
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
    const hasTxt = Object.prototype.hasOwnProperty.call(props, 'txt') && props.txt !== undefined;
    if (hasTxt) {
      if (isSignal(props.txt)) {
        this.subscriptions.push(props.txt.subscribe((newValue) => applyText(this._node, newValue)));
      } else {
        applyText(this._node, props.txt);
      }
    }
    if (props.style !== undefined) {
      if (isSignal(props.style)) {
        let previousStyle: StyleProps | undefined;
        this.subscriptions.push(
          props.style.subscribe((newStyle) => {
            applyStyle(this._node, newStyle, previousStyle);
            previousStyle = newStyle ? { ...newStyle } : undefined;
          }),
        );
      } else if (props.style && typeof props.style === 'object') {
        applyStyle(this._node, props.style);
      }
    }
    for (const [key, value] of Object.entries(props)) {
      if (isIgnoredDomProp(key)) {
        continue;
      }
      if (key === 'textContent' && hasTxt) {
        continue;
      }
      if (isSignal(value)) {
        this.subscriptions.push(value.subscribe((newValue) => applyDomProp(this._node, key, newValue)));
      } else {
        applyDomProp(this._node, key, value);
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

  private appendSignalChild(signal: ReadonlySignal<BaseComponent | null>, reuse: boolean): void {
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
