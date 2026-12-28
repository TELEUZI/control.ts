import type { Control } from '../control';

const CONTROL_BRAND = /* @__PURE__ */ Symbol.for('control.ts/Control');

export function registerControl(control: Control): void {
  (control as unknown as Record<symbol, boolean>)[CONTROL_BRAND] = true;
}

export function isControl(value: unknown): value is Control {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[CONTROL_BRAND] === true;
}

export function findControlByNode(root: Control, node: HTMLElement): Control | undefined {
  let control: Control | undefined = root;
  while (control && control.node !== node) {
    control = (control as unknown as { children: Control[] }).children.find((child) => child.node.contains(node));
  }
  return control;
}
