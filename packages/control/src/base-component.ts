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
      this.insertManagedChild(child, null);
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
    const container = this._node.parentNode;
    const owner = this.parent;
    if (owner?.node === container) owner.removeChild(this);
    else this.detachFrom(container);
  }

  public override appendTo(parent: HTMLElement): void {
    const owner = this.parent;
    if (owner?.node === parent) {
      owner.insertManagedChild(this, null);
    } else {
      super.appendTo(parent);
      this.releaseStaleParent();
    }
  }

  public override destroy(): void {
    try {
      super.destroy();
    } finally {
      this.releaseStaleParent();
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
    if (child.parent === this) child.detachFrom(this._node);
  }

  public moveTo(newParent: AnyBaseComponent, index?: number): void {
    if (index === undefined) {
      newParent.insertManagedChild(this, null);
      return;
    }
    if (!Number.isInteger(index) || index < 0) {
      throw new RangeError('The destination index must be a nonnegative integer');
    }

    // The destination index counts the managed children with this component excluded.
    const currentIndex = this.parent === newParent ? newParent.children.indexOf(this) : -1;
    const offset = currentIndex >= 0 && currentIndex <= index ? 1 : 0;
    const reference = newParent.children[index + offset] ?? null;
    newParent.insertManagedChild(this, reference);
  }

  protected insertChildBeforeNode(child: AnyBaseComponent, reference: ChildNode | null): void {
    this.insertChildAt(child, reference);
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
        this.insertManagedChild(child, reference);
      }
    } else {
      this.append(child as unknown as NonNullable<C>);
    }
  }

  private insertManagedChild(child: AnyBaseComponent, reference: AnyBaseComponent | null): void {
    this.insertChildAt(child, reference?.node ?? null, reference);
  }

  private insertChildAt(
    child: AnyBaseComponent,
    referenceNode: ChildNode | null,
    reference?: AnyBaseComponent | null,
  ): void {
    this._node.insertBefore(child.node, referenceNode);
    // Custom-element callbacks may have transferred the child or moved the reference.
    if (child.node.parentNode !== this._node) {
      if (child.parent) child.releaseStaleParent();
      return;
    }

    const next =
      reference !== undefined && child.node.nextSibling === referenceNode
        ? reference
        : this.children.find(
            (candidate) =>
              candidate.node.parentNode === this._node &&
              (child.node.compareDocumentPosition(candidate.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          );
    this.adoptChild(child, next ?? null);
  }

  private detachFrom(container: ParentNode | null): void {
    this.releaseParent();
    if (this._node.parentNode === container) this._node.remove();
  }

  private releaseStaleParent(): void {
    if (this.parent?.node !== this._node.parentNode) this.releaseParent();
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
