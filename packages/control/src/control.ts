import { applyStyle as applyNodeStyle, type AriaAndDataAttributes, type StyleProps } from './dom-props';

export type { AriaAndDataAttributes, AttributeValue, StyleProps } from './dom-props';

export type Unsubscribe = () => void;

interface ListenerRecord {
  target: EventTarget;
  event: string;
  callback: EventListenerOrEventListenerObject;
  capture: boolean;
  cleanup: Unsubscribe;
}

export type PossibleChild<C extends HTMLElement, Component> = C | Component | null;

export type ComponentProps<T extends HTMLElement = HTMLElement> = Props<T>;

export type ComponentChild<T extends HTMLElement = HTMLElement, Component extends Control = Control> = PossibleChild<
  T,
  Component
>;

export type Props<T extends HTMLElement = HTMLElement> = Partial<
  Omit<T, 'style' | 'classList' | 'children' | 'tagName'>
> &
  AriaAndDataAttributes & {
    txt?: string;
    tag?: keyof HTMLElementTagNameMap;
    style?: StyleProps;
  };

export abstract class Control<T extends HTMLElement = HTMLElement> {
  /** @internal Look up an existing wrapper during a mount transfer. */
  public static findByNode(root: Control, node: HTMLElement): Control | undefined {
    let control: Control | undefined = root;
    while (control && control.node !== node) {
      control = control.children.find((child) => child.node.contains(node));
    }
    return control;
  }

  private static isCapture(options?: AddEventListenerOptions | boolean): boolean {
    return typeof options === 'boolean' ? options : Boolean(options?.capture);
  }

  protected abstract _node: T;

  protected abstract children: Control[];

  public subscriptions: Unsubscribe[] = [];

  private eventCleanups?: ListenerRecord[];

  public get node(): T {
    return this._node;
  }

  public setTextContent(text: string): void {
    this._node.textContent = text;
  }

  public addClass(className: string): void {
    this._node.classList.add(className);
  }

  public toggleClass(className: string, force?: boolean): void {
    this._node.classList.toggle(className, force);
  }

  public removeClass(className: string): void {
    this._node.classList.remove(className);
  }

  public destroyChildren(): void {
    for (const child of this.children) {
      child.destroy();
    }
    this.children = [];
  }

  public destroy(): void {
    this.destroyChildren();
    this._node.remove();
    this.unsubscribeAll();
  }

  public toString(): string {
    return this._node.outerHTML;
  }

  public subscribe(subscription: Unsubscribe): void {
    this.subscriptions.push(subscription);
  }

  public unsubscribeAll(): void {
    let failure: { error: unknown } | undefined;
    while (this.subscriptions.length > 0) {
      const subscriptions = this.subscriptions;
      this.subscriptions = [];
      for (const unsubscribe of subscriptions) {
        try {
          unsubscribe();
        } catch (error) {
          failure ??= { error };
        }
      }
    }
    if (failure) throw failure.error;
  }

  public appendTo(parent: HTMLElement): void {
    parent.append(this._node);
  }

  public listen<K extends keyof WindowEventMap>(
    target: Window,
    event: K,
    callback: (e: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public listen<K extends keyof DocumentEventMap>(
    target: Document,
    event: K,
    callback: (e: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    event: K,
    callback: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public listen(
    target: EventTarget,
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public listen(
    target: EventTarget,
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe {
    const capture = Control.isCapture(options);
    const isOnce = typeof options === 'object' && options !== null && Boolean(options.once);

    let active = true;
    const cleanup: Unsubscribe = () => {
      if (!active) return;
      active = false;
      target.removeEventListener(event, actualListener, options);
      const subIndex = this.subscriptions.indexOf(cleanup);
      if (subIndex !== -1) this.subscriptions.splice(subIndex, 1);
      if (this.eventCleanups) {
        const recIndex = this.eventCleanups.indexOf(record);
        if (recIndex !== -1) this.eventCleanups.splice(recIndex, 1);
      }
    };

    const actualListener: EventListenerOrEventListenerObject = isOnce
      ? (e: Event) => {
          cleanup();
          if (typeof callback === 'function') {
            callback.call(target, e);
          } else {
            callback.handleEvent(e);
          }
        }
      : callback;

    const record: ListenerRecord = {
      target,
      event,
      callback,
      capture,
      cleanup,
    };

    target.addEventListener(event, actualListener, options);
    this.eventCleanups ??= [];
    this.eventCleanups.push(record);
    this.subscriptions.push(cleanup);

    return cleanup;
  }

  public on<K extends keyof HTMLElementEventMap>(
    event: K,
    callback: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public on(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public on(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe {
    return this.listen(this._node, event, callback, options);
  }

  public once<K extends keyof HTMLElementEventMap>(
    event: K,
    callback: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public once(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe;
  public once(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): Unsubscribe {
    return this.listen(
      this._node,
      event,
      callback,
      typeof options === 'boolean' ? { capture: options, once: true } : { ...options, once: true },
    );
  }

  public off<K extends keyof HTMLElementEventMap>(
    event: K,
    callback: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  public off(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void;
  public off(
    event: string,
    callback: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void {
    const capture = Control.isCapture(options);
    const matching = this.eventCleanups?.filter(
      (record) =>
        record.target === this._node &&
        record.event === event &&
        record.callback === callback &&
        record.capture === capture,
    );
    if (matching && matching.length > 0) {
      for (const record of matching) {
        record.cleanup();
      }
      return;
    }
    this._node.removeEventListener(event, callback, options);
  }

  public setAttribute(name: string, value: string): void {
    this._node.setAttribute(name, value);
  }

  public removeAttribute(name: string): void {
    this._node.removeAttribute(name);
  }

  protected applyStyle<K extends StyleProps>(style: K): void {
    applyNodeStyle(this._node, style);
  }

  public removeChild(child: Control): void {
    this._node.removeChild(child.node);
    this.removeFromChildren(child);
  }

  protected removeFromChildren(child: Control): void {
    this.children = this.children.filter((c) => c !== child);
  }

  public destroyChild(child: Control): void {
    child.destroy();
  }

  public getPropertyFromNode(key: keyof HTMLElement) {
    return this._node[key];
  }

  public stylize<K extends keyof CSSStyleDeclaration>(style: K, value: CSSStyleDeclaration[K]): void;
  public stylize(style: Partial<CSSStyleDeclaration>): void;
  public stylize<K extends keyof CSSStyleDeclaration>(
    style: K | Partial<CSSStyleDeclaration>,
    value?: CSSStyleDeclaration[K],
  ): void {
    if (typeof style !== 'object' && value) {
      this._node.style[style] = value;
      return;
    }

    Object.assign(this._node.style, style);
  }

  public unstylize<K extends keyof CSSStyleDeclaration>(...keys: K[]) {
    keys.forEach((key) => this._node.style.removeProperty(key.toString()));
  }
}
