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
  const dirtySelects = new Map<HTMLSelectElement, { value: string; selectedOptions: Set<HTMLOptionElement> }>();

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
      const el = scanned as Element;
      const ch = el.getAttribute('data-ch');
      if (ch !== null) recordMarker(ch, el);
      if (el.localName === 'select' && el.namespaceURI === HTML_NS) {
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
        if (dirty) {
          const selectedOptions = new Set<HTMLOptionElement>();
          for (let i = 0; i < opts.length; i++) {
            const opt = opts[i]!;
            if (opt.selected) selectedOptions.add(opt);
          }
          dirtySelects.set(select, { value: select.value, selectedOptions });
        }
      }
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
  const guardedOptions = new WeakSet<Element>();
  const parentCursor = new WeakMap<Element, number>();
  const lastAdoptedChild = new WeakMap<Node, Node>();
  const textOffsets = new WeakMap<Text, number>();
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

  const guardOptionElement = (opt: HTMLOptionElement): void => {
    if (guardedOptions.has(opt)) return;
    const getSel = findPropertyDescriptor(opt, 'selected')?.get;
    if (!getSel) return;
    guardedOptions.add(opt);
    defineTemp(opt, 'selected', {
      get: () => getSel.call(opt),
      set() {},
    });
  };

  const guardSelectElement = (el: Element): void => {
    const select = el as HTMLSelectElement;
    if (!dirtySelects.has(select)) return;

    const getVal = findPropertyDescriptor(select, 'value')?.get;
    if (getVal) {
      defineTemp(select, 'value', {
        get: () => getVal.call(select),
        set() {},
      });
    }

    const getIdx = findPropertyDescriptor(select, 'selectedIndex')?.get;
    if (getIdx) {
      defineTemp(select, 'selectedIndex', {
        get: () => getIdx.call(select),
        set() {},
      });
    }

    const opts = select.options;
    for (let i = 0; i < opts.length; i++) {
      guardOptionElement(opts[i]!);
    }
  };

  const getEffectiveParent = (el: Element, child: Node): Node | null => {
    if (!adopted.has(child)) return null;
    if (child.parentNode === el) return el;
    const parent = child.parentNode;
    if (
      el.localName === 'table' &&
      el.namespaceURI === HTML_NS &&
      parent !== null &&
      parent.nodeType === 1 &&
      (parent as Element).localName === 'tbody' &&
      (parent as Element).namespaceURI === HTML_NS &&
      parent.parentNode === el
    ) {
      return parent;
    }
    return null;
  };

  const checkChild = (child: Node, id: string, boundary: string | undefined): void => {
    if ((child.nodeType === 1 || child.nodeType === 8) && !adopted.has(child)) {
      mismatches.push({ kind: 'unexpected-child', id, actual: child.nodeName, boundary, node: child });
    }
  };

  const adoptElement = (el: Element, key: string): void => {
    adopted.add(el);
    const boundary = activeFrame().scope || undefined;

    const getCursor = (): number => parentCursor.get(el) ?? 0;
    const setCursor = (idx: number): void => {
      parentCursor.set(el, idx);
    };

    const isFollowing = (a: Node, b: Node): boolean => (a.compareDocumentPosition(b) & 4) !== 0;

    const advanceCursorPast = (node: Node): void => {
      if (node.parentNode !== el) return;
      const idx = Array.prototype.indexOf.call(el.childNodes, node);
      if (idx >= getCursor()) setCursor(idx + 1);
    };

    const recordOrderAndAdvance = (child: Node, effectiveParent: Node, refChild: Node | null): void => {
      const prev = lastAdoptedChild.get(effectiveParent);
      if (refChild !== null) {
        if (
          child !== refChild &&
          (!isFollowing(child, refChild) || (prev && refChild !== prev && prev !== child && !isFollowing(prev, child)))
        ) {
          mismatches.push({ kind: 'unexpected-child', id: key, actual: child.nodeName, boundary, node: child });
        }
      } else if (prev && !isFollowing(prev, child)) {
        mismatches.push({ kind: 'unexpected-child', id: key, actual: child.nodeName, boundary, node: child });
      }
      if (!prev || isFollowing(prev, child)) {
        lastAdoptedChild.set(effectiveParent, child);
      }
      if (effectiveParent === el) advanceCursorPast(child);
    };

    const reconcileText = (text: string, refChild: Node | null): Text | null => {
      if (text === '') return null;
      const children = el.childNodes;
      const hasRef = refChild !== null && refChild.parentNode === el;
      const limit = hasRef ? Array.prototype.indexOf.call(children, refChild) : children.length;
      if (limit < 0) return null;

      let start = getCursor();
      if (hasRef && start >= limit) {
        // When inserting before an explicit reference node that already moved the
        // append cursor forward, search back only to the nearest adopted boundary.
        start = 0;
        for (let i = limit - 1; i >= 0; i--) {
          const prev = children[i]!;
          if ((prev.nodeType === 1 || prev.nodeType === 8) && adopted.has(prev)) {
            start = i + 1;
            break;
          }
        }
      }

      let candidate: { node: Text; index: number; offset: number } | undefined;
      for (let i = start; i < limit; i++) {
        const child = children[i]!;
        if (child.nodeType === 3) {
          const t = child as Text;
          const offset = textOffsets.get(t) ?? 0;
          if (offset >= t.data.length) continue;
          if (t.data.startsWith(text, offset)) {
            const nextOffset = offset + text.length;
            textOffsets.set(t, nextOffset);
            if (nextOffset >= t.data.length) {
              adopted.add(t);
              if (i + 1 > getCursor()) setCursor(i + 1);
            } else if (i > getCursor()) {
              setCursor(i);
            }
            return t;
          }
          candidate = { node: t, index: i, offset };
          break;
        }
        if ((child.nodeType === 1 || child.nodeType === 8) && adopted.has(child)) {
          break;
        }
      }

      if (candidate) {
        const { node: t, index, offset } = candidate;
        const actual = t.data.slice(offset);
        t.data = t.data.slice(0, offset) + text;
        textOffsets.set(t, offset + text.length);
        adopted.add(t);
        if (index + 1 > getCursor()) setCursor(index + 1);
        mismatches.push({ kind: 'text', id: key, expected: text, actual, boundary, node: t });
        return t;
      }

      return null;
    };

    const insertWithRef = <N extends Node>(newChild: N, ref: Node | null): N => {
      if (newChild.nodeType === 3 && !adopted.has(newChild)) {
        const text = (newChild as unknown as Text).data;
        if (text === '') return newChild;
        const matched = reconcileText(text, ref);
        if (matched) return matched as unknown as N;
      } else {
        const effectiveParent = getEffectiveParent(el, newChild);
        if (effectiveParent) {
          recordOrderAndAdvance(newChild, effectiveParent, ref);
          return newChild;
        }
        checkChild(newChild, key, boundary);
      }
      const inserted = (
        ref === null ? origAppendChild.call(el, newChild) : origInsertBefore.call(el, newChild, ref)
      ) as N;
      advanceCursorPast(inserted);
      return inserted;
    };

    defineTemp(el, 'append', {
      writable: true,
      value(...nodes: Array<Node | string>): void {
        for (const item of nodes) {
          if (typeof item === 'string') {
            if (item !== '' && !reconcileText(item, null)) {
              origAppend.call(el, item);
              if (el.lastChild) advanceCursorPast(el.lastChild);
            }
          } else {
            insertWithRef(item, null);
          }
        }
      },
    });

    defineTemp(el, 'appendChild', {
      writable: true,
      value: <N extends Node>(newChild: N): N => insertWithRef(newChild, null),
    });

    defineTemp(el, 'insertBefore', {
      writable: true,
      value: <N extends Node>(newChild: N, refChild: Node | null): N => insertWithRef(newChild, refChild ?? null),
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
      if (el.localName === 'option') {
        const parentSelect = el.closest('select');
        if (parentSelect && dirtySelects.has(parentSelect)) guardOptionElement(el as HTMLOptionElement);
      }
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
    for (const [select, state] of dirtySelects) {
      if (!adopted.has(select)) continue;
      const opts = select.options;
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i]!;
        const shouldBeSelected = state.selectedOptions.has(opt);
        if (opt.selected !== shouldBeSelected) opt.selected = shouldBeSelected;
      }
    }
    for (const node of adopted) {
      if (node.nodeType === 1) (node as Element).removeAttribute('data-ch');
      else if (node.nodeType === 8) (node as Comment).data = '';
    }
    try {
      if (mismatches.length > 0) options.onMismatch?.(mismatches);
      mount(container, app);
      replayQueuedEvents(container, replayOptions);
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
  replayQueuedEvents(container, replayOptions);
  return { app: recovered, hydrated: false, mismatches };
}
