import type { Control } from '@control.ts/control';
import { mount } from '@control.ts/control/mount';

import type { HydrationMismatch } from '../../shared/types';
import type { HydrateOptions, HydrateResult } from '../hydrate';
import type { ReplayQueuedEventsOptions } from '../replay';
import { restoreDirtySelects } from './forms';
import { boundaryOf, destroyIfControl, type DirtySelectState } from './session';

const MISMATCH_ERROR_BRAND = /* @__PURE__ */ Symbol.for('control.ts.ssr.hydrationMismatchError');

export class HydrationMismatchError extends Error {
  public readonly mismatches: readonly HydrationMismatch[];
  public readonly [MISMATCH_ERROR_BRAND] = true;

  public static override [Symbol.hasInstance](instance: unknown): boolean {
    return (
      typeof instance === 'object' &&
      instance !== null &&
      (instance as Record<symbol, unknown>)[MISMATCH_ERROR_BRAND] === true
    );
  }

  constructor(mismatches: readonly HydrationMismatch[]) {
    super(`Hydration mismatch: ${mismatches.map((m) => `${m.kind}@${m.id}`).join(', ')}`);
    this.name = 'HydrationMismatchError';
    this.mismatches = mismatches;
  }
}

export function collectUnadoptedMismatches(
  markers: Map<string, Node>,
  adopted: Set<Node>,
  mismatches: HydrationMismatch[],
): void {
  for (const [key, node] of markers) {
    if (!adopted.has(node)) {
      mismatches.push({
        kind: 'unadopted-node',
        id: key,
        actual: node.nodeType === 1 ? (node as Element).localName : '#comment',
        boundary: boundaryOf(key),
      });
    }
  }
}

export function finalizeHydration<T extends Control | HTMLElement>(
  container: HTMLElement,
  app: T,
  adopted: Set<Node>,
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>,
  mismatches: HydrationMismatch[],
  options: HydrateOptions,
  render: () => T,
  replayOptions: ReplayQueuedEventsOptions,
): HydrateResult<T> {
  const hasStructural = mismatches.some((m) => m.kind !== 'text');

  if (!hasStructural) {
    restoreDirtySelects(dirtySelects, adopted);
    for (const node of adopted) {
      if (node.nodeType === 1) (node as Element).removeAttribute('data-ch');
      else if (node.nodeType === 8) (node as Comment).data = '';
    }
    try {
      if (mismatches.length > 0) options.onMismatch?.(mismatches);
      mount(container, app);
      options.replayEvents?.(container, replayOptions);
    } catch (error) {
      destroyIfControl(app);
      throw error;
    }
    return { app, hydrated: true, mismatches };
  }

  try {
    if (mismatches.length > 0) options.onMismatch?.(mismatches);
  } finally {
    destroyIfControl(app);
  }
  if (options.mismatchStrategy === 'throw') throw new HydrationMismatchError(mismatches);

  options.onFallback?.('mismatch');
  const recovered = render();
  mount(container, recovered);
  options.replayEvents?.(container, replayOptions);
  return { app: recovered, hydrated: false, mismatches };
}
