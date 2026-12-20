import type { Control } from '@control.ts/control';
import { mount } from '@control.ts/control/mount';

import {
  type ActiveSsrContext,
  assertSyncBoundaryResult,
  getClientSsrContextProvider,
  isValidBoundaryScope,
  setClientSsrContextProvider,
} from '../shared/context';
import type { HydrationMismatch } from '../shared/types';
import { createElementAdopter } from './hydration/adoption';
import { scanMarkers } from './hydration/markers';
import { collectUnadoptedMismatches, finalizeHydration, HydrationMismatchError } from './hydration/mismatch';
import { createBoundaryTracker, HTML_NS, type ParentState, type PendingText } from './hydration/session';
import { createTextReconciler } from './hydration/text';
import type { ReplayQueuedEventsOptions } from './replay';

export { HydrationMismatchError };

export type HydrationFallbackReason = 'empty' | 'no-markers' | 'mismatch';
export type HydrationMismatchStrategy = 'recover' | 'throw';

export interface HydrateOptions {
  /** Recovery strategy when structural mismatches are detected. Defaults to `'recover'`. */
  mismatchStrategy?: HydrationMismatchStrategy;
  /** Called whenever one or more mismatches (including benign text patches) occur. */
  onMismatch?: (mismatches: readonly HydrationMismatch[]) => void;
  /** Called when hydration falls back to a clean client mount. */
  onFallback?: (reason: HydrationFallbackReason) => void;
  /** Optional event replay handler (e.g. `replayQueuedEvents` from `@control.ts/ssr/client`). */
  replayEvents?: (container: HTMLElement, options?: ReplayQueuedEventsOptions) => number;
  /** Stop the global event replay listener after replaying events for this container. Defaults to `true`. */
  stopEventReplay?: boolean;
  /** Custom Document instance (defaults to global `document`). */
  document?: Document;
}

export interface HydrateResult<T extends Control | HTMLElement> {
  app: T;
  hydrated: boolean;
  mismatches: HydrationMismatch[];
}

/**
 * Non-destructively hydrate server-rendered HTML inside `container` by adopting
 * existing DOM nodes in creation order using `data-ch` and `<!--ch:N-->` markers.
 */
export function hydrate<T extends Control | HTMLElement>(
  container: HTMLElement,
  render: () => T,
  options: HydrateOptions = {},
): HydrateResult<T> {
  const doc = options.document ?? document;
  const { markers, duplicateMismatches, dirtySelects } = scanMarkers(doc, container);

  const replayOptions: ReplayQueuedEventsOptions = { stopGlobal: options.stopEventReplay ?? true };
  if (markers.size === 0) {
    options.onFallback?.(container.childNodes.length === 0 ? 'empty' : 'no-markers');
    const app = render();
    mount(container, app);
    if (replayOptions.stopGlobal) options.replayEvents?.(container, replayOptions);
    return { app, hydrated: false, mismatches: [] };
  }

  const { stack, activeFrame, nextMarkerKey } = createBoundaryTracker();
  const mismatches: HydrationMismatch[] = [...duplicateMismatches];
  const adopted = new Set<Node>();
  const parentStates = new WeakMap<Element, ParentState>();
  const textOffsets = new WeakMap<Text, number>();
  const pendingTexts = new Map<Text, PendingText>();
  const touchedParents = new Set<Element>();
  const cleanups: Array<() => void> = [];

  const defineTemp = (obj: object, prop: string, descriptor: PropertyDescriptor): void => {
    const prev = Object.getOwnPropertyDescriptor(obj, prop);
    Object.defineProperty(obj, prop, { configurable: true, ...descriptor });
    cleanups.push(() => {
      if (prev) Object.defineProperty(obj, prop, prev);
      else delete (obj as Record<string, unknown>)[prop];
    });
  };

  const origAppendChild = Node.prototype.appendChild;
  const origInsertBefore = Node.prototype.insertBefore;
  const origCreateElement = doc.createElement;
  const origCreateElementNS = doc.createElementNS;
  const origCreateComment = doc.createComment;
  const origCreateTextNode = doc.createTextNode;
  const prevProvider = getClientSsrContextProvider();

  const textReconciler = createTextReconciler(
    doc,
    adopted,
    parentStates,
    textOffsets,
    pendingTexts,
    touchedParents,
    mismatches,
    origAppendChild,
    origInsertBefore,
    origCreateTextNode,
  );
  const tryAdoptElement = createElementAdopter(
    doc,
    markers,
    adopted,
    dirtySelects,
    parentStates,
    textOffsets,
    pendingTexts,
    touchedParents,
    mismatches,
    defineTemp,
    activeFrame,
    nextMarkerKey,
    textReconciler,
    origAppendChild,
    origInsertBefore,
    origCreateTextNode,
  );

  const context: ActiveSsrContext = {
    isServer: false,
    createId(prefix = 'c'): string {
      const f = activeFrame();
      const n = f.id++;
      return f.scope ? `${f.scope}:${prefix}-${n}` : `${prefix}-${n}`;
    },
    runInBoundary<R>(scope: string, fn: () => R): R {
      if (typeof scope !== 'string' || !isValidBoundaryScope(scope)) {
        throw new RangeError(`Invalid hydration boundary scope: ${JSON.stringify(scope)}`);
      }
      const parent = activeFrame();
      stack.push({ scope: parent.scope ? `${parent.scope}/${scope}` : scope, marker: 0, id: 0 });
      try {
        return assertSyncBoundaryResult(fn());
      } finally {
        stack.pop();
      }
    },
  };

  let app: T;
  try {
    setClientSsrContextProvider(() => context);

    defineTemp(doc, 'createElement', {
      writable: true,
      value(tagName: string, creationOptions?: ElementCreationOptions): HTMLElement {
        return (tryAdoptElement(tagName, HTML_NS) ??
          origCreateElement.call(doc, tagName, creationOptions)) as HTMLElement;
      },
    });

    defineTemp(doc, 'createElementNS', {
      writable: true,
      value(namespaceURI: string | null, qualifiedName: string, creationOptions?: ElementCreationOptions): Element {
        return (
          tryAdoptElement(qualifiedName, namespaceURI) ??
          origCreateElementNS.call(doc, namespaceURI, qualifiedName, creationOptions)
        );
      },
    });

    defineTemp(doc, 'createComment', {
      writable: true,
      value(data: string): Comment {
        if (data === '') {
          const key = nextMarkerKey();
          const existing = markers.get(key);
          if (existing?.nodeType === 8 && !adopted.has(existing)) {
            adopted.add(existing);
            return existing as Comment;
          }
        }
        return origCreateComment.call(doc, data);
      },
    });

    app = render();

    textReconciler.reconcileTrailingText();
    collectUnadoptedMismatches(markers, adopted, mismatches);
  } finally {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
    setClientSsrContextProvider(prevProvider);
  }

  return finalizeHydration(container, app, adopted, dirtySelects, mismatches, options, render, replayOptions);
}
