import type { Control } from '@control.ts/control';

export const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const CONTROL_BRAND = /* @__PURE__ */ Symbol.for('control.ts/Control');

export interface BoundaryFrame {
  scope: string;
  marker: number;
  id: number;
}

export interface DirtySelectState {
  selectedOptions: Set<HTMLOptionElement>;
}

/** Doubly-linked adopted child entry: `[prev, next]`. */
export type OrderLink = [Node | null, Node | null];

export interface ParentState {
  id: string;
  boundary: string | undefined;
  nextChild: ChildNode | null;
  order: Map<Node, OrderLink>;
  orderTail: Node | null;
}

export interface PendingText {
  id: string;
  boundary: string | undefined;
}

export type DefineTemp = (obj: object, prop: string, descriptor: PropertyDescriptor) => void;

export function boundaryOf(key: string): string | undefined {
  const idx = key.lastIndexOf(':');
  return idx === -1 ? undefined : key.slice(0, idx);
}

export function destroyIfControl(app: unknown): void {
  if (
    typeof app === 'object' &&
    app !== null &&
    (app as Record<symbol, unknown>)[CONTROL_BRAND] === true &&
    typeof (app as Control).destroy === 'function'
  ) {
    (app as Control).destroy();
  }
}

export function findPropertyDescriptor(target: object, prop: string): PropertyDescriptor | undefined {
  let proto = Object.getPrototypeOf(target) as object | null;
  while (proto) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc) return desc;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return undefined;
}

export function createBoundaryTracker(): {
  stack: BoundaryFrame[];
  activeFrame: () => BoundaryFrame;
  nextMarkerKey: () => string;
} {
  const stack: BoundaryFrame[] = [{ scope: '', marker: 0, id: 0 }];
  const activeFrame = (): BoundaryFrame => stack[stack.length - 1]!;
  const nextMarkerKey = (): string => {
    const f = activeFrame();
    const n = f.marker++;
    return f.scope ? `${f.scope}:${n}` : String(n);
  };
  return { stack, activeFrame, nextMarkerKey };
}
