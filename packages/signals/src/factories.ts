import type { ElementFactory, TagName } from '@control.ts/control';
import { createElementFactoryFabric } from '@control.ts/control';

import type { BaseComponentChild, BaseComponentProps } from './base-component';
import { BaseComponent } from './base-component';

export type { ElementFnProps, TagName } from '@control.ts/control';
export { createElement, createElementFactory, createElementFactoryWithCustomProps } from '@control.ts/control';

type TaggedFactory = <Tag extends TagName>(
  tag: Tag,
) => ElementFactory<
  Omit<BaseComponentProps<HTMLElementTagNameMap[Tag]>, 'tag'>,
  BaseComponentChild<HTMLElement>,
  BaseComponent<HTMLElementTagNameMap[Tag]>,
  Tag
>;
export const createElementFactory$ = /* @__PURE__ */ createElementFactoryFabric<
  BaseComponentProps<HTMLElement>,
  BaseComponentChild<HTMLElement>,
  BaseComponent<HTMLElement>
>(BaseComponent) as unknown as TaggedFactory;
