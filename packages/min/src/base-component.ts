import type { PossibleChild, Props } from '@control.ts/control';
import { BaseComponent as CoreBaseComponent } from '@control.ts/control';

export type { PossibleChild, Props } from '@control.ts/control';

export type ComponentChild<
  T extends HTMLElement = HTMLElement,
  Component extends CoreBaseComponent = CoreBaseComponent,
> = PossibleChild<T, Component>;

export type ComponentProps<T extends HTMLElement = HTMLElement> = Props<T>;
export type BaseComponentProps<T extends HTMLElement = HTMLElement> = ComponentProps<T>;
export type BaseComponentChild<T extends HTMLElement = HTMLElement> = ComponentChild<T, BaseComponent>;

export class BaseComponent<T extends HTMLElement = HTMLElement> extends CoreBaseComponent<
  T,
  ComponentProps<T>,
  BaseComponentChild<HTMLElement>
> {}
