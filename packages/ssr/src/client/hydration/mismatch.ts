import { type Control, isControl } from '@control.ts/control';
import { mount } from '@control.ts/control/mount';

import type { HydrationMismatch } from '../../shared/types';
import type { HydrateOptions, HydrateResult } from '../hydrate';
import type { ReplayQueuedEventsOptions } from '../replay';
import { restoreDirtySelects } from './forms';
import { destroyIfControl, type HydrationSession, markerName, pushMismatch } from './session';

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

export function collectUnadoptedMismatches(app: Control | HTMLElement, session: HydrationSession): void {
  const rootNode = isControl(app) ? app.node : app;
  const [, markers, adopted, attached, , , , , , mismatches] = session;
  for (const [key, node] of markers) {
    if (!adopted.has(node) || (node !== rootNode && (!attached.has(node) || !rootNode.contains(node)))) {
      pushMismatch(mismatches, 'unadopted-node', key, markerName(node));
    }
  }
}

export function mountAndReplay<T extends Control | HTMLElement>(
  container: HTMLElement,
  app: T,
  options: HydrateOptions,
  replayOptions: ReplayQueuedEventsOptions,
  mismatches?: HydrationMismatch[],
  skipReplay?: boolean,
): T {
  try {
    if (mismatches?.length) options.onMismatch?.(mismatches);
    mount(container, app);
    if (!skipReplay) options.replayEvents?.(container, replayOptions);
  } catch (error) {
    destroyIfControl(app);
    throw error;
  }
  return app;
}

export function finalizeHydration<T extends Control | HTMLElement>(
  container: HTMLElement,
  app: T,
  session: HydrationSession,
  options: HydrateOptions,
  render: () => T,
  replayOptions: ReplayQueuedEventsOptions,
): HydrateResult<T> {
  const [, , adopted, , , dirtySelects, , , , mismatches] = session;
  const hasStructural = mismatches.some((m) => m.kind !== 'text');

  if (!hasStructural) {
    restoreDirtySelects(dirtySelects, adopted);
    for (const node of adopted) {
      if (node.nodeType === 1) (node as Element).removeAttribute('data-ch');
      else if (node.nodeType === 8) (node as Comment).data = '';
    }
    mountAndReplay(container, app, options, replayOptions, mismatches);
    return { app, hydrated: true, mismatches };
  }

  try {
    if (mismatches.length > 0) options.onMismatch?.(mismatches);
  } finally {
    destroyIfControl(app);
  }
  if (options.mismatchStrategy === 'throw') throw new HydrationMismatchError(mismatches);

  options.onFallback?.('mismatch');
  const recovered = mountAndReplay(container, render(), options, replayOptions);
  return { app: recovered, hydrated: false, mismatches };
}
