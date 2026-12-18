import { applyStyle as applyNodeStyle, type AriaAndDataAttributes, type StyleProps } from './dom-props';

export type { AriaAndDataAttributes, AttributeValue, StyleProps } from './dom-props';

export type Unsubscribe = () => void;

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

  protected abstract _node: T;

  protected abstract children: Control[];

  public subscriptions: Unsubscribe[] = [];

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

  public on(event: string, callback: (e: Event) => void): void {
    this._node.addEventListener(event, callback);
  }

  public once(event: string, callback: (e: Event) => void) {
    this._node.addEventListener(event, callback, { once: true });
  }

  public off(event: string, callback: (e: Event) => void): void {
    this._node.removeEventListener(event, callback);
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
