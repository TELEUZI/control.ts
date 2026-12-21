import { type DefineTemp, type DirtySelectState, HTML_NS } from './session';

function findPropDesc(target: object, prop: string): PropertyDescriptor | undefined {
  let proto = Object.getPrototypeOf(target) as object | null;
  while (proto) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc) return desc;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return undefined;
}

export function createFormGuard(
  defineTemp: DefineTemp,
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>,
): (el: Element) => void {
  const guardedOptions = new WeakSet<Element>();

  const freeze = (el: object, prop: string, defaultProp?: string): void => {
    const desc = findPropDesc(el, prop);
    if (!desc?.get || !desc.set) return;
    if (defaultProp) {
      const getDef = findPropDesc(el, defaultProp)?.get;
      if (!getDef || desc.get.call(el) === getDef.call(el)) return;
    }
    const get = desc.get;
    defineTemp(el, prop, { get: () => get.call(el), set() {} });
  };

  const guardOpt = (opt: HTMLOptionElement): void => {
    if (guardedOptions.has(opt)) return;
    guardedOptions.add(opt);
    freeze(opt, 'selected');
  };

  return (el: Element): void => {
    if (el.namespaceURI !== HTML_NS) return;
    const tag = el.localName;
    if (tag === 'input' || tag === 'textarea') freeze(el, 'value', 'defaultValue');
    if (tag === 'input') freeze(el, 'checked', 'defaultChecked');
    if (tag === 'option') {
      const sel = el.closest('select');
      if (sel && dirtySelects.has(sel)) guardOpt(el as HTMLOptionElement);
    }
    if (tag === 'select' && dirtySelects.has(el as HTMLSelectElement)) {
      freeze(el, 'value');
      freeze(el, 'selectedIndex');
      for (const opt of (el as HTMLSelectElement).options) guardOpt(opt);
    }
  };
}

export function restoreDirtySelects(dirtySelects: Map<HTMLSelectElement, DirtySelectState>, adopted: Set<Node>): void {
  for (const [select, state] of dirtySelects) {
    if (!adopted.has(select)) continue;
    for (const opt of select.options) {
      const should = state.selectedOptions.has(opt);
      if (opt.selected !== should) opt.selected = should;
    }
  }
}
