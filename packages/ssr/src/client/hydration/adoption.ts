import type { HydrationMismatch } from '../../shared/types';
import { createFormGuards } from './forms';
import {
  type BoundaryFrame,
  type DefineTemp,
  type DirtySelectState,
  HTML_NS,
  type ParentState,
  type PendingText,
} from './session';
import type { TextReconciler } from './text';

function hasMarkerOrAdoptedChild(el: Element, adopted: Set<Node>): boolean {
  if (el.querySelector('[data-ch],[data-control-island]') !== null) return true;
  const pending: Node[] = [];
  for (let c = el.firstChild; c; c = c.nextSibling) pending.push(c);
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (adopted.has(node) || (node.nodeType === 8 && (node as Comment).data.startsWith('ch:'))) return true;
    for (let c = node.firstChild; c; c = c.nextSibling) pending.push(c);
  }
  return false;
}

function isFollowing(a: Node, b: Node): boolean {
  return a.nextSibling === b || (a.compareDocumentPosition(b) & 4) !== 0;
}

function advanceCursorPast(state: ParentState, el: Element, node: Node): void {
  if (node.parentNode !== el) return;
  const cur = state.nextChild;
  if (cur !== null && (cur === node || isFollowing(cur, node))) {
    state.nextChild = node.nextSibling;
  }
}

export function createElementAdopter(
  doc: Document,
  markers: Map<string, Node>,
  adopted: Set<Node>,
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>,
  parentStates: WeakMap<Element, ParentState>,
  textOffsets: WeakMap<Text, number>,
  pendingTexts: Map<Text, PendingText>,
  touchedParents: Set<Element>,
  mismatches: HydrationMismatch[],
  defineTemp: DefineTemp,
  activeFrame: () => BoundaryFrame,
  nextMarkerKey: () => string,
  textReconciler: TextReconciler,
  origAppendChild: typeof Node.prototype.appendChild,
  origInsertBefore: typeof Node.prototype.insertBefore,
  origCreateTextNode: typeof Document.prototype.createTextNode,
): (tag: string, ns: string | null) => Element | undefined {
  const textDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  const { guardFormProp, guardOptionElement, guardSelectElement } = createFormGuards(defineTemp, dirtySelects);
  const { reconcileStringText, reconcileTextNode } = textReconciler;

  const adoptElement = (el: Element, key: string): void => {
    adopted.add(el);
    const boundary = activeFrame().scope || undefined;
    const state: ParentState = {
      id: key,
      boundary,
      nextChild: el.firstChild,
      order: new Map(),
      orderTail: null,
    };
    parentStates.set(el, state);

    const pushUnexpected = (node: Node): void => {
      mismatches.push({ kind: 'unexpected-child', id: key, actual: node.nodeName, boundary, node });
    };

    const recordOrderAndAdvance = (child: Node, refChild: Node | null): void => {
      const { order } = state;
      if (refChild === child || (refChild === null && state.orderTail === child)) {
        advanceCursorPast(state, el, child);
        return;
      }

      const prevLink = order.get(child);
      if (prevLink) {
        const [p, n] = prevLink;
        if (p) order.get(p)![1] = n;
        if (n) order.get(n)![0] = p;
        if (state.orderTail === child) state.orderTail = p;
        order.delete(child);
      }

      let effectiveRef: Node | null = refChild;
      let refLink = effectiveRef !== null ? order.get(effectiveRef) : undefined;
      if (effectiveRef !== null && !refLink && effectiveRef.parentNode === el) {
        for (let scan = effectiveRef.nextSibling; scan; scan = scan.nextSibling) {
          refLink = order.get(scan);
          if (refLink) {
            effectiveRef = scan;
            break;
          }
        }
      }

      let newPrev: Node | null;
      let newNext: Node | null;
      if (refLink) {
        newPrev = refLink[0];
        newNext = effectiveRef;
        if (newPrev) order.get(newPrev)![1] = child;
        refLink[0] = child;
      } else {
        newPrev = state.orderTail;
        newNext = null;
        if (newPrev) order.get(newPrev)![1] = child;
        state.orderTail = child;
      }
      order.set(child, [newPrev, newNext]);

      if (
        (newPrev && !isFollowing(newPrev, child)) ||
        (newNext && !isFollowing(child, newNext)) ||
        (refChild !== null && (refChild.parentNode !== el || !isFollowing(child, refChild)))
      ) {
        pushUnexpected(child);
      }
      advanceCursorPast(state, el, child);
    };

    const insertWithRef = <N extends Node>(newChild: N, ref: Node | null): N => {
      if (newChild.nodeType === 3 && !adopted.has(newChild)) {
        return reconcileTextNode(el, state, newChild as unknown as Text, ref) as unknown as N;
      }
      if (adopted.has(newChild) && newChild.parentNode === el) {
        recordOrderAndAdvance(newChild, ref);
        return newChild;
      }
      if (newChild.nodeType === 1 || newChild.nodeType === 8) pushUnexpected(newChild);
      const inserted = (
        ref === null ? origAppendChild.call(el, newChild) : origInsertBefore.call(el, newChild, ref)
      ) as N;
      advanceCursorPast(state, el, inserted);
      return inserted;
    };

    defineTemp(el, 'append', {
      writable: true,
      value(...nodes: Array<Node | string>): void {
        for (const item of nodes) {
          if (typeof item === 'string') {
            if (!reconcileStringText(el, state, item)) {
              const created = origCreateTextNode.call(doc, item);
              const next = state.nextChild;
              if (next !== null && next.parentNode === el) origInsertBefore.call(el, created, next);
              else origAppendChild.call(el, created);
              textOffsets.set(created, item.length);
              adopted.add(created);
              state.nextChild = created.nextSibling;
              mismatches.push({ kind: 'text', id: key, expected: item, actual: '', boundary, node: created });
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
          touchedParents.add(el);
          if (hasMarkerOrAdoptedChild(el, adopted)) {
            const first = el.firstChild;
            if (first?.nodeType === 3) {
              const t = first as Text;
              if (t.data !== next) {
                recordText(next, t.data);
                t.data = next;
              }
              textOffsets.set(t, next.length);
              adopted.add(t);
              pendingTexts.delete(t);
              state.nextChild = t.nextSibling;
            } else if (next !== '') {
              recordText(next, '');
              const created = origCreateTextNode.call(doc, next);
              textOffsets.set(created, next.length);
              adopted.add(created);
              origInsertBefore.call(el, created, first);
              state.nextChild = created.nextSibling;
            }
            return;
          }
          const actual = (getText.call(el) as string | null) ?? '';
          if (actual !== next) recordText(next, actual);
          setText.call(el, next);
          const child = el.firstChild;
          if (child?.nodeType === 3) {
            textOffsets.set(child as Text, next.length);
            adopted.add(child);
          }
          state.nextChild = null;
        },
      });
    }

    if (el.namespaceURI === HTML_NS) {
      const tag = el.localName;
      if (tag === 'input' || tag === 'textarea') guardFormProp(el, 'value', 'defaultValue');
      if (tag === 'input') guardFormProp(el, 'checked', 'defaultChecked');
      if (tag === 'option') {
        const parentSelect = el.closest('select');
        if (parentSelect && dirtySelects.has(parentSelect)) guardOptionElement(el as HTMLOptionElement);
      }
      if (tag === 'select') guardSelectElement(el);
    }
  };

  return (tag: string, ns: string | null): Element | undefined => {
    const key = nextMarkerKey();
    const existing = markers.get(key);
    if (!existing || existing.nodeType !== 1 || adopted.has(existing)) return undefined;
    const el = existing as Element;
    const boundary = activeFrame().scope || undefined;
    if (el.namespaceURI !== ns) {
      mismatches.push({
        kind: 'namespace',
        id: key,
        expected: ns ?? '',
        actual: el.namespaceURI ?? '',
        boundary,
      });
    } else if (ns === HTML_NS ? el.localName !== tag.toLowerCase() : el.localName !== tag) {
      mismatches.push({ kind: 'tag', id: key, expected: tag, actual: el.localName, boundary });
    } else {
      adoptElement(el, key);
      return el;
    }
    return undefined;
  };
}
