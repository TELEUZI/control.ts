import type { Control } from './control';
import { findControlByNode, isControl } from './utils/control-registry';

const mounts = new WeakMap<HTMLElement, { control?: Control }>();

function findMountedControl(node: HTMLElement): Control | undefined {
  for (let container = node.parentElement; container; container = container.parentElement) {
    const control = mounts.get(container)?.control;
    if (control?.node.parentNode !== container || !control.node.contains(node)) continue;

    const child = findControlByNode(control, node);
    if (child) return child;
  }
}

/**
 * Replace the contents of a mount container and destroy its previous managed root.
 * Mounting the same node again preserves its subscriptions.
 */
export function mount(root: HTMLElement, app: Control | HTMLElement): void {
  const node = isControl(app) ? app.node : app;
  const previousMount = mounts.get(root);
  const previous = previousMount?.control;
  const outgoing = previous?.node.parentNode === root && previous.node !== node ? previous : undefined;
  const source = node.parentElement;
  const sourceMount = source ? mounts.get(source) : undefined;
  const sourceControl = sourceMount?.control;
  const control = isControl(app) ? app : findMountedControl(node);
  const current = { control };
  const children = Array.from(root.childNodes);

  mounts.set(root, current);
  try {
    if (source !== root) {
      // Transfer the incoming component before destroying an old root that may own it.
      if (control) control.appendTo(root);
      else root.append(node);
    }
  } catch (error) {
    if (mounts.get(root) === current) {
      if (previousMount) mounts.set(root, previousMount);
      else mounts.delete(root);
    }
    throw error;
  }

  if (source && sourceControl?.node === node && node.parentElement !== source && mounts.get(source) === sourceMount) {
    mounts.delete(source);
  }

  for (const child of children) {
    // Custom elements can move siblings or mount a different root during DOM callbacks.
    if (mounts.get(root) !== current) break;
    if (child !== node && child.parentNode === root) child.remove();
  }
  if (outgoing && !outgoing.node.parentNode) outgoing.destroy();
}
