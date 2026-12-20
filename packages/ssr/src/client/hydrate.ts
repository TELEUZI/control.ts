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
import { replayQueuedEvents } from './replay';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MISMATCH_ERROR_BRAND = Symbol.for('control.ts.ssr.hydrationMismatchError');

export type HydrationFallbackReason = 'empty' | 'no-markers' | 'mismatch';
export type HydrationMismatchStrategy = 'recover' | 'throw';

export interface HydrateOptions {
  /** Recovery strategy when structural mismatches are detected. Defaults to `'recover'`. */
  mismatchStrategy?: HydrationMismatchStrategy;
  /** Called whenever one or more mismatches (including benign text patches) occur. */
  onMismatch?: (mismatches: readonly HydrationMismatch[]) => void;
  /** Called when hydration falls back to a clean client mount. */
  onFallback?: (reason: HydrationFallbackReason) => void;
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

interface BoundaryFrame {
  scope: string;
  marker: number;
  id: number;
}

function boundaryOf(key: string): string | undefined {
  const idx = key.lastIndexOf(':');
  return idx === -1 ? undefined : key.slice(0, idx);
}

export function destroyIfControl(app: unknown): void {
  if (typeof app === 'object' && app !== null && 'node' in app && typeof (app as Control).destroy === 'function') {
    (app as Control).destroy();
  }
}

function findPropertyDescriptor(target: object, prop: string): PropertyDescriptor | undefined {
  let proto = Object.getPrototypeOf(target) as object | null;
  while (proto) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (desc) return desc;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return undefined;
}

function hasMarkerOrAdoptedChild(el: Element, adopted: Set<Node>): boolean {
  if (el.querySelector('[data-ch],[data-control-island]') !== null) return true;
  const pending: Node[] = [];
  for (let c = el.firstChild; c; c = c.nextSibling) pending.push(c);
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (adopted.has(node)) return true;
    if (node.nodeType === 8 && (node as Comment).data.startsWith('ch:')) return true;
    for (let c = node.firstChild; c; c = c.nextSibling) pending.push(c);
  }
  return false;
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
  const markers = new Map<string, Node>();
  const duplicateMismatches: HydrationMismatch[] = [];

  const recordMarker = (key: string, node: Node): void => {
    if (markers.has(key)) {
      duplicateMismatches.push({
        kind: 'unexpected-child',
        id: key,
        actual: node.nodeType === 1 ? (node as Element).localName : '#comment',
        boundary: boundaryOf(key),
        node,
      });
      return;
    }
    markers.set(key, node);
  };

  // Single-pass scan; skip nested islands unless `container` itself is the island root.
  const walker = doc.createTreeWalker(container, 1 | 128, {
    acceptNode(node) {
      return node !== container && node.nodeType === 1 && (node as Element).hasAttribute('data-control-island')
        ? 2 // NodeFilter.FILTER_REJECT
        : 1; // NodeFilter.FILTER_ACCEPT
    },
  });

  let scanned: Node | null;
  while ((scanned = walker.nextNode())) {
    if (scanned.nodeType === 1) {
      const ch = (scanned as Element).getAttribute('data-ch');
      if (ch !== null) recordMarker(ch, scanned);
    } else if ((scanned as Comment).data.startsWith('ch:')) {
      recordMarker((scanned as Comment).data.slice(3), scanned);
    }
  }

  const replayOptions = { stopGlobal: options.stopEventReplay ?? true };
  if (markers.size === 0) {
    options.onFallback?.(container.childNodes.length === 0 ? 'empty' : 'no-markers');
    const app = render();
    mount(container, app);
    if (replayOptions.stopGlobal) replayQueuedEvents(container, replayOptions);
    return { app, hydrated: false, mismatches: [] };
  }

  const stack: BoundaryFrame[] = [{ scope: '', marker: 0, id: 0 }];
  const activeFrame = (): BoundaryFrame => stack[stack.length - 1]!;
  const nextMarkerKey = (): string => {
    const f = activeFrame();
    const n = f.marker++;
    return f.scope ? `${f.scope}:${n}` : String(n);
  };

  const mismatches: HydrationMismatch[] = [...duplicateMismatches];
  const adopted = new Set<Node>();
  const cleanups: Array<() => void> = [];

  const textDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  const origAppend = Element.prototype.append;
  const origAppendChild = Node.prototype.appendChild;
  const origInsertBefore = Node.prototype.insertBefore;
  const origCreateElement = doc.createElement;
  const origCreateElementNS = doc.createElementNS;
  const origCreateComment = doc.createComment;
  const prevProvider = getClientSsrContextProvider();

  const defineTemp = (obj: object, prop: string, descriptor: PropertyDescriptor): void => {
    const prev = Object.getOwnPropertyDescriptor(obj, prop);
    Object.defineProperty(obj, prop, { configurable: true, ...descriptor });
    cleanups.push(() => {
      if (prev) Object.defineProperty(obj, prop, prev);
      else delete (obj as Record<string, unknown>)[prop];
    });
  };

  const guardFormProp = (
    el: Element,
    prop: 'value' | 'checked',
    defaultProp: 'defaultValue' | 'defaultChecked',
  ): void => {
    const desc = findPropertyDescriptor(el, prop);
    const defDesc = findPropertyDescriptor(el, defaultProp);
    const get = desc?.get;
    const getDef = defDesc?.get;
    if (!get || !desc?.set || !getDef || get.call(el) === getDef.call(el)) return;
    defineTemp(el, prop, {
      get: () => get.call(el),
      set() {
        // Preserve pre-hydration user input across hydration writes.
      },
    });
  };

  const guardSelectElement = (el: Element): void => {
    const select = el as HTMLSelectElement;
    const opts = select.options;
    let dirty = false;
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i]!;
      if (opt.selected !== opt.defaultSelected) {
        dirty = true;
        break;
      }
    }
    if (!dirty) return;

    const getVal = findPropertyDescriptor(select, 'value')?.get;
    if (getVal) {
      defineTemp(select, 'value', {
        get: () => getVal.call(select),
        set() {},
      });
    }

    const getSel = opts.length > 0 ? findPropertyDescriptor(opts[0]!, 'selected')?.get : undefined;
    if (getSel) {
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i]!;
        defineTemp(opt, 'selected', {
          get: () => getSel.call(opt),
          set() {},
        });
      }
    }
  };

  const isAlreadyAdoptedChild = (el: Element, child: Node): boolean => {
    if (!adopted.has(child)) return false;
    if (child.parentNode === el) return true;
    const parent = child.parentNode;
    return (
      el.localName === 'table' &&
      el.namespaceURI === HTML_NS &&
      parent !== null &&
      parent.nodeType === 1 &&
      (parent as Element).localName === 'tbody' &&
      (parent as Element).namespaceURI === HTML_NS &&
      parent.parentNode === el
    );
  };

  const checkChild = (child: Node, id: string, boundary: string | undefined): void => {
    if ((child.nodeType === 1 || child.nodeType === 8) && !adopted.has(child)) {
      mismatches.push({ kind: 'unexpected-child', id, actual: child.nodeName, boundary, node: child });
    }
  };

  const adoptElement = (el: Element, key: string): void => {
    adopted.add(el);
    const boundary = activeFrame().scope || undefined;
    const textOffsets = new Map<Node, number>();

    const matchExistingText = (text: string): boolean => {
      if (text === '') return true;
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) {
          const offset = textOffsets.get(c) ?? 0;
          if ((c as Text).data.startsWith(text, offset)) {
            textOffsets.set(c, offset + text.length);
            return true;
          }
        }
      }
      return false;
    };

    defineTemp(el, 'append', {
      writable: true,
      value(...nodes: Array<Node | string>): void {
        for (const item of nodes) {
          if (typeof item === 'string') {
            if (!matchExistingText(item)) origAppend.call(el, item);
          } else if (item.nodeType === 3 && !adopted.has(item)) {
            if (!matchExistingText((item as Text).data)) origAppend.call(el, item);
          } else if (!isAlreadyAdoptedChild(el, item)) {
            checkChild(item, key, boundary);
            origAppend.call(el, item);
          }
        }
      },
    });

    defineTemp(el, 'appendChild', {
      writable: true,
      value<N extends Node>(newChild: N): N {
        if (isAlreadyAdoptedChild(el, newChild)) return newChild;
        checkChild(newChild, key, boundary);
        return origAppendChild.call(el, newChild) as N;
      },
    });

    defineTemp(el, 'insertBefore', {
      writable: true,
      value<N extends Node>(newChild: N, refChild: Node | null): N {
        if (isAlreadyAdoptedChild(el, newChild)) return newChild;
        checkChild(newChild, key, boundary);
        return origInsertBefore.call(el, newChild, refChild ?? null) as N;
      },
    });

    if (textDesc?.get && textDesc?.set) {
      const getText = textDesc.get;
      const setText = textDesc.set;
      const recordText = (expected: string, actual: string): void => {
        mismatches.push({ kind: 'text', id: key, expected, actual, boundary, node: el });
      };
      defineTemp(el, 'textContent', {
        get: () => getText.call(el) as string | null,
        set(val: string | null) {
          const next = val == null ? '' : String(val);
          if (hasMarkerOrAdoptedChild(el, adopted)) {
            const first = el.firstChild;
            if (first?.nodeType === 3) {
              const actual = (first as Text).data;
              if (actual !== next) {
                recordText(next, actual);
                (first as Text).data = next;
              }
            } else if (next !== '') {
              recordText(next, '');
              origInsertBefore.call(el, origCreateTextNode.call(doc, next), first);
            }
            return;
          }
          const actual = (getText.call(el) as string | null) ?? '';
          if (actual !== next) {
            recordText(next, actual);
            setText.call(el, next);
          }
        },
      });
    }

    if (el.namespaceURI === HTML_NS) {
      if (el.localName === 'input' || el.localName === 'textarea') guardFormProp(el, 'value', 'defaultValue');
      if (el.localName === 'input') guardFormProp(el, 'checked', 'defaultChecked');
      if (el.localName === 'select') guardSelectElement(el);
    }
  };

  const origCreateTextNode = doc.createTextNode;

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

  const tryAdoptElement = (tag: string, ns: string | null): Element | undefined => {
    const key = nextMarkerKey();
    const existing = markers.get(key);
    if (!existing || existing.nodeType !== 1 || adopted.has(existing)) return undefined;
    const el = existing as Element;
    const boundary = activeFrame().scope || undefined;
    if (el.namespaceURI !== ns) {
      mismatches.push({ kind: 'namespace', id: key, expected: ns ?? '', actual: el.namespaceURI ?? '', boundary });
    } else if (ns === HTML_NS ? el.localName !== tag.toLowerCase() : el.localName !== tag) {
      mismatches.push({ kind: 'tag', id: key, expected: tag, actual: el.localName, boundary });
    } else {
      adoptElement(el, key);
      return el;
    }
    return undefined;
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
  } finally {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
    setClientSsrContextProvider(prevProvider);
  }

  const hasStructural = mismatches.some((m) => m.kind !== 'text');

  if (!hasStructural) {
    for (const node of adopted) {
      if (node.nodeType === 1) (node as Element).removeAttribute('data-ch');
      else if (node.nodeType === 8) (node as Comment).data = '';
    }
    if (mismatches.length > 0) options.onMismatch?.(mismatches);
    mount(container, app);
    replayQueuedEvents(container, replayOptions);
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
  replayQueuedEvents(container, replayOptions);
  return { app: recovered, hydrated: false, mismatches };
}
