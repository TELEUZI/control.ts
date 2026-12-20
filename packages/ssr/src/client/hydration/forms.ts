import { type DefineTemp, type DirtySelectState, findPropertyDescriptor } from './session';

export interface FormGuards {
  guardFormProp(el: Element, prop: 'value' | 'checked', defaultProp: 'defaultValue' | 'defaultChecked'): void;
  guardOptionElement(opt: HTMLOptionElement): void;
  guardSelectElement(el: Element): void;
}

export function createFormGuards(
  defineTemp: DefineTemp,
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>,
): FormGuards {
  const guardedOptions = new WeakSet<Element>();

  const freezeProp = (el: object, prop: string): void => {
    const get = findPropertyDescriptor(el, prop)?.get;
    if (get) defineTemp(el, prop, { get: () => get.call(el), set() {} });
  };

  const guardFormProp = (
    el: Element,
    prop: 'value' | 'checked',
    defaultProp: 'defaultValue' | 'defaultChecked',
  ): void => {
    const desc = findPropertyDescriptor(el, prop);
    const getDef = findPropertyDescriptor(el, defaultProp)?.get;
    if (desc?.get && desc.set && getDef && desc.get.call(el) !== getDef.call(el)) {
      const get = desc.get;
      defineTemp(el, prop, { get: () => get.call(el), set() {} });
    }
  };

  const guardOptionElement = (opt: HTMLOptionElement): void => {
    if (guardedOptions.has(opt)) return;
    guardedOptions.add(opt);
    freezeProp(opt, 'selected');
  };

  const guardSelectElement = (el: Element): void => {
    const select = el as HTMLSelectElement;
    if (!dirtySelects.has(select)) return;
    freezeProp(select, 'value');
    freezeProp(select, 'selectedIndex');
    const opts = select.options;
    for (let i = 0; i < opts.length; i++) guardOptionElement(opts[i]!);
  };

  return { guardFormProp, guardOptionElement, guardSelectElement };
}

export function restoreDirtySelects(dirtySelects: Map<HTMLSelectElement, DirtySelectState>, adopted: Set<Node>): void {
  for (const [select, state] of dirtySelects) {
    if (!adopted.has(select)) continue;
    const opts = select.options;
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i]!;
      const should = state.selectedOptions.has(opt);
      if (opt.selected !== should) opt.selected = should;
    }
  }
}
