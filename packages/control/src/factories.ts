import type { Control, Props } from './control';
import { applyDomProps } from './dom-props';

export type TagName = keyof HTMLElementTagNameMap;
export type ElementFnProps<T extends HTMLElement = HTMLElement> = Omit<Props<T>, 'tag'>;

export function createElement<T extends TagName>(
  tag: T,
  props: ElementFnProps<HTMLElementTagNameMap[T]>,
  children: HTMLElement[],
) {
  const node = document.createElement(tag);
  applyDomProps(node, props as Record<string, unknown>);
  if (children.length > 0) {
    node.append(...children);
  }
  return node;
}

export function createElementFactory<T extends TagName>(tag: T) {
  return (props: ElementFnProps<HTMLElementTagNameMap[T]>, ...children: HTMLElement[]) =>
    createElement(tag, props, children);
}

export function createElementFactoryWithCustomProps<
  T extends TagName,
  P extends ElementFnProps<HTMLElementTagNameMap[T]>,
>(tag: T, props: P) {
  return (customProps: Partial<P>, ...children: HTMLElement[]) =>
    createElement<T>(tag, { ...props, ...customProps }, children);
}

export interface ElementFactory<
  Props extends Record<string, unknown>,
  Child,
  CompClass extends Control<HTMLElement>,
  Tag extends TagName,
> {
  (props: Props & { tag?: Tag }, ...children: Child[]): CompClass & { node: HTMLElementTagNameMap[Tag] };
}

export type ComponentConstructor<
  Props extends Record<string, unknown>,
  Child,
  CompClass extends Control<HTMLElement>,
> = {
  new (props: Props & { tag?: TagName }, ...children: Child[]): CompClass;
};

export function createElementFactoryFabric<
  BaseComponentProps extends Record<string, unknown>,
  BaseComponentChild,
  BaseComponentClass extends Control<HTMLElement>,
>(Constructor: ComponentConstructor<BaseComponentProps, BaseComponentChild, BaseComponentClass>) {
  return <Tag extends TagName>(tag: Tag) => {
    return (
      props: Omit<BaseComponentProps, 'tag'> & { tag?: Tag },
      ...children: BaseComponentChild[]
    ): BaseComponentClass & { node: HTMLElementTagNameMap[Tag] } => {
      return new Constructor(
        { ...props, tag } as unknown as BaseComponentProps,
        ...children,
      ) as unknown as BaseComponentClass & { node: HTMLElementTagNameMap[Tag] };
    };
  };
}
