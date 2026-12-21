import { createFormGuard } from './forms';
import {
  findMissingText,
  HTML_NS,
  type HydrationSession,
  isChComment,
  isFollowing,
  type ParentState,
  pushMismatch,
} from './session';
import type { TextReconciler } from './text';

function hasMarkerOrAdoptedChild(el: Element, adopted: Set<Node>): boolean {
  for (let c = el.firstChild; c; c = c.nextSibling) {
    if (
      adopted.has(c) ||
      isChComment(c) ||
      (c.nodeType === 1 &&
        ((c as Element).hasAttribute('data-ch') ||
          (c as Element).hasAttribute('data-control-island') ||
          hasMarkerOrAdoptedChild(c as Element, adopted)))
    ) {
      return true;
    }
  }
  return false;
}

function advanceCursorPast(state: ParentState, el: Element, node: Node): void {
  if (node.parentNode !== el) return;
  const cur = state[2];
  if (cur !== null && (cur === node || isFollowing(cur, node))) {
    state[2] = node.nextSibling;
  }
}

export function createElementAdopter(
  session: HydrationSession,
  textReconciler: TextReconciler,
): (tag: string, ns: string | null) => Element | undefined {
  const [
    doc,
    markers,
    adopted,
    attached,
    serverTexts,
    dirtySelects,
    parentStates,
    textOffsets,
    pendingTexts,
    mismatches,
    defineTemp,
    frame,
    nextKey,
    place,
  ] = session;
  const textDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  const guardElement = createFormGuard(defineTemp, dirtySelects);
  const [reconcileStringText, reconcileTextNode] = textReconciler;

  const adoptElement = (el: Element, key: string): void => {
    adopted.add(el);
    const boundary = frame().scope || undefined;
    const state: ParentState = [key, boundary, el.firstChild, new Map(), null, null];
    parentStates.set(el, state);

    const pushUnexpected = (node: Node): void =>
      pushMismatch(mismatches, 'unexpected-child', key, node.nodeName, boundary, undefined, node);

    const recordOrderAndAdvance = (child: Node, refChild: Node | null): void => {
      attached.add(child);
      const order = state[3];
      if (refChild === child || (refChild === null && state[5] === child)) {
        advanceCursorPast(state, el, child);
        return;
      }

      const prevLink = order.get(child);
      if (prevLink) {
        const [p, n] = prevLink;
        if (p) order.get(p)![1] = n;
        else state[4] = n;
        if (n) order.get(n)![0] = p;
        else state[5] = p;
        order.delete(child);
      }

      let effectiveRef = refChild;
      let refLink = effectiveRef ? order.get(effectiveRef) : undefined;
      if (effectiveRef && !refLink && effectiveRef.parentNode === el) {
        for (let scan = effectiveRef.nextSibling; scan && !refLink; scan = scan.nextSibling) {
          refLink = order.get(scan);
          if (refLink) effectiveRef = scan;
        }
      }

      const newPrev = refLink ? refLink[0] : state[5];
      const newNext = refLink ? effectiveRef : null;
      if (newPrev) order.get(newPrev)![1] = child;
      else state[4] = child;
      if (newNext) refLink![0] = child;
      else state[5] = child;
      order.set(child, [newPrev, newNext]);

      if (refChild !== null && (refChild.parentNode !== el || !isFollowing(child, refChild))) pushUnexpected(child);
      advanceCursorPast(state, el, child);
    };

    const insertWithRef = <N extends Node>(newChild: N, ref: Node | null): N => {
      if (newChild.nodeType === 3 && !adopted.has(newChild)) {
        return reconcileTextNode(el, state, newChild as unknown as Text, ref) as unknown as N;
      }
      if (adopted.has(newChild) && newChild.parentNode === el) {
        if (
          ref?.nodeType === 3 &&
          !serverTexts.has(ref as Text) &&
          ref.parentNode === el &&
          isFollowing(ref, newChild)
        ) {
          const run: Text[] = [];
          let scan: Node | null = ref;
          while (
            scan &&
            scan !== newChild &&
            scan.nodeType === 3 &&
            !serverTexts.has(scan as Text) &&
            findMissingText(mismatches, scan) !== -1
          ) {
            run.push(scan as Text);
            scan = scan.nextSibling;
          }
          if (run.length && scan === newChild) {
            let after = newChild.nextSibling;
            for (const m of run) {
              place(el, m, after);
              if (
                after?.nodeType === 3 &&
                serverTexts.has(after as Text) &&
                !adopted.has(after) &&
                !textOffsets.get(after as Text) &&
                (after as Text).data.startsWith(m.data)
              ) {
                mismatches.splice(findMissingText(mismatches, m), 1);
                const st = after as Text;
                if (st.data === m.data) {
                  after = st.nextSibling;
                  st.remove();
                  if (state[2] === st) state[2] = after;
                } else {
                  st.data = st.data.slice(m.data.length);
                }
              }
            }
          }
        }
        recordOrderAndAdvance(newChild, ref);
        return newChild;
      }
      if (newChild.nodeType === 1 || newChild.nodeType === 8) pushUnexpected(newChild);
      const inserted = place(el, newChild, ref) as N;
      advanceCursorPast(state, el, inserted);
      return inserted;
    };

    defineTemp(el, 'append', {
      value(...nodes: Array<Node | string>): void {
        for (const item of nodes) {
          if (typeof item === 'string') {
            if (!reconcileStringText(el, state, item)) {
              reconcileTextNode(el, state, doc.createTextNode(item), null);
            }
          } else {
            insertWithRef(item, null);
          }
        }
      },
    });

    defineTemp(el, 'appendChild', {
      value: <N extends Node>(newChild: N): N => insertWithRef(newChild, null),
    });

    defineTemp(el, 'insertBefore', {
      value: <N extends Node>(newChild: N, refChild: Node | null): N => insertWithRef(newChild, refChild ?? null),
    });

    if (textDesc?.get && textDesc?.set) {
      const getText = textDesc.get;
      const setText = textDesc.set;
      const recordText = (expected: string, actual: string): void =>
        pushMismatch(mismatches, 'text', key, actual, boundary, expected, el);
      defineTemp(el, 'textContent', {
        get: () => getText.call(el) as string | null,
        set(val: string | null) {
          const next = val == null ? '' : String(val);
          const adoptText = (t: Text): void => {
            textOffsets.set(t, next.length);
            adopted.add(t);
          };
          if (hasMarkerOrAdoptedChild(el, adopted)) {
            const first = el.firstChild;
            let t: Text | undefined;
            if (first?.nodeType === 3) {
              t = first as Text;
              if (t.data !== next) {
                recordText(next, t.data);
                t.data = next;
              }
              pendingTexts.delete(t);
            } else if (next) {
              recordText(next, '');
              t = place(el, doc.createTextNode(next), first) as Text;
            }
            if (t) {
              adoptText(t);
              state[2] = t.nextSibling;
            }
            return;
          }
          const actual = (getText.call(el) as string | null) ?? '';
          if (actual !== next) recordText(next, actual);
          setText.call(el, next);
          if (el.firstChild?.nodeType === 3) adoptText(el.firstChild as Text);
          state[2] = null;
        },
      });
    }

    guardElement(el);
  };

  return (tag: string, ns: string | null): Element | undefined => {
    const key = nextKey();
    const existing = markers.get(key);
    if (!existing || existing.nodeType !== 1 || adopted.has(existing)) return undefined;
    const el = existing as Element;
    const boundary = frame().scope || undefined;
    if (el.namespaceURI !== ns) {
      pushMismatch(mismatches, 'namespace', key, el.namespaceURI ?? '', boundary, ns ?? '');
    } else if (ns === HTML_NS ? el.localName !== tag.toLowerCase() : el.localName !== tag) {
      pushMismatch(mismatches, 'tag', key, el.localName, boundary, tag);
    } else {
      adoptElement(el, key);
      return el;
    }
    return undefined;
  };
}
