import { Control, type PossibleChild, type Props } from './control';
import { isNotNullable } from './utils';

export type AnyBaseComponent = BaseComponent<HTMLElement, Record<string, unknown>, unknown>;

export class BaseComponent<
  T extends HTMLElement = HTMLElement,
  P extends { tag?: keyof HTMLElementTagNameMap; txt?: unknown; style?: unknown } & Record<string, unknown> = Props<T>,
  C = PossibleChild<T, AnyBaseComponent>,
> extends Control<T> {
  protected _node: T;

  public children: AnyBaseComponent[] = [];
  public parent: AnyBaseComponent | null = null;
  private onChildRelease?: () => void;

  constructor(p: P, ...children: C[]) {
    super();
    this._node = document.createElement(p.tag ?? 'div') as T;
    this.applyProps(p);
    if (children.length > 0) {
      this.appendChildren(children);
    }
  }

  protected applyProps(p: P): void {
    if (p.txt && typeof p.txt === 'string') {
      this._node.textContent = p.txt;
    }
    Object.assign(this._node, p);
    if (p.style && typeof p.style === 'object') {
      this.applyStyle(p.style as Partial<CSSStyleDeclaration>);
    }
  }

  public append(child: NonNullable<C>): void {
    if (child instanceof BaseComponent) {
      this._node.append(child.node);
      this.adoptChild(child, null);
    } else if (child instanceof HTMLElement) {
      this._node.append(child);
    }
  }

  public appendChildren(possibleChildren: (C | null)[]): void {
    const children = possibleChildren.filter(isNotNullable);
    for (const child of children) {
      this.append(child);
    }
  }

  public replaceWith(child: AnyBaseComponent | HTMLElement | Comment): void {
    const node = child instanceof BaseComponent ? child.node : child;
    const container = this._node.parentNode;
    if (!container || node === this._node) return;

    this._node.replaceWith(node);
    if (child instanceof BaseComponent) {
      if (this.parent?.node === container) {
        this.parent.adoptChild(child, this);
      } else {
        child.releaseParent();
      }
    }
    this.releaseParent();
  }

  public remove(): void {
    if (this.parent) {
      this.parent.removeChild(this);
    }
    this._node.remove();
    this.releaseParent();
  }

  public override appendTo(parent: HTMLElement): void {
    super.appendTo(parent);
    const owner = this.parent;
    if (owner?.node === parent) {
      owner.adoptChild(this, null);
    } else {
      this.releaseParent();
    }
  }

  public override destroy(): void {
    try {
      super.destroy();
    } finally {
      if (this.parent?.node !== this._node.parentNode) this.releaseParent();
    }
  }

  public override destroyChildren(): void {
    while (this.children.length > 0) {
      try {
        for (const child of this.children) {
          if (child.parent !== this) continue;

          const container = child.node.parentNode;
          child.parent = null;
          try {
            child.destroy();
          } catch (error) {
            if (child.parent === null && child.node.parentNode === container) child.parent = this;
            throw error;
          }
        }
      } finally {
        // Compact once per pass so sibling cleanup stays linear.
        this.children = this.children.filter((child) => child.parent === this);
      }
    }
  }

  public override removeChild(child: AnyBaseComponent): void {
    const index = this.children.indexOf(child);
    if (index > -1) {
      this.children.splice(index, 1);
      child.parent = null;
      child.node.remove();
      child.notifyChildRelease();
    }
  }

  public moveTo(newParent: AnyBaseComponent, index?: number): void {
    if (this.parent) {
      const oldIndex = this.parent.children.indexOf(this);
      if (oldIndex > -1) {
        this.parent.children.splice(oldIndex, 1);
      }
    }
    this._node.remove();

    if (index !== undefined && index < newParent.children.length) {
      const referenceNode = newParent.children[index]?.node;
      if (!referenceNode) {
        throw new Error('Reference node not found');
      }
      newParent._node.insertBefore(this._node, referenceNode);
      newParent.children.splice(index, 0, this);
    } else {
      newParent._node.append(this._node);
      newParent.children.push(this);
    }
    this.parent = newParent;
    this.notifyChildRelease();
  }

  protected insertChildBeforeNode(child: AnyBaseComponent, reference: ChildNode | null): void {
    this._node.insertBefore(child.node, reference);
    const next = this.children.find(
      (candidate) =>
        candidate.node.parentNode === this._node &&
        (child.node.compareDocumentPosition(candidate.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    this.adoptChild(child, next ?? null);
  }

  protected trackChildRelease(child: AnyBaseComponent, onRelease: () => void): () => void {
    child.notifyChildRelease();
    child.onChildRelease = onRelease;
    return () => {
      if (child.onChildRelease === onRelease) child.onChildRelease = undefined;
    };
  }

  public insertBefore(child: AnyBaseComponent, reference: AnyBaseComponent | null): void {
    if (!(child instanceof BaseComponent)) {
      throw new Error('Child is not a BaseComponent');
    }
    if (reference) {
      if (child !== reference && this.children.includes(reference)) {
        this._node.insertBefore(child.node, reference.node);
        this.adoptChild(child, reference);
      }
    } else {
      this.append(child as unknown as NonNullable<C>);
    }
  }

  private adoptChild(child: AnyBaseComponent, reference: AnyBaseComponent | null): void {
    child.releaseParent();
    if (reference) {
      this.children.splice(this.children.indexOf(reference), 0, child);
    } else {
      this.children.push(child);
    }
    child.parent = this;
  }

  private releaseParent(): void {
    this.parent?.removeFromChildren(this);
    this.parent = null;
    this.notifyChildRelease();
  }

  private notifyChildRelease(): void {
    const onRelease = this.onChildRelease;
    this.onChildRelease = undefined;
    onRelease?.();
  }
}
