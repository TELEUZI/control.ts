import type { Control } from '../control';

const controls = /* @__PURE__ */ new WeakSet<Control>();

export function registerControl(control: Control): void {
  controls.add(control);
}

export function isControl(value: unknown): value is Control {
  return typeof value === 'object' && value !== null && controls.has(value as Control);
}

export function findControlByNode(root: Control, node: HTMLElement): Control | undefined {
  let control: Control | undefined = root;
  while (control && control.node !== node) {
    control = (control as unknown as { children: Control[] }).children.find((child) => child.node.contains(node));
  }
  return control;
}
