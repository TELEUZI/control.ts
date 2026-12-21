import { HTML_NS, type HydrationSession, type ParentState, pushMismatch } from './session';

function findScanStart(adopted: Set<Node>, el: Element, state: ParentState, refChild: Node | null): Node | null {
  if (refChild !== null && refChild.parentNode === el) {
    let cursor: Node | null = refChild.previousSibling;
    let start: Node | null = refChild;
    while (cursor !== null && !adopted.has(cursor)) {
      start = cursor;
      cursor = cursor.previousSibling;
    }
    return start;
  }
  const next = state.nextChild;
  return next !== null && next.parentNode === el ? next : next === null ? null : el.firstChild;
}

export type TextReconciler = [
  reconcileStringText: (el: Element, state: ParentState, text: string) => boolean,
  reconcileTextNode: (el: Element, state: ParentState, textNode: Text, refChild: Node | null) => Text,
  reconcileTrailingText: () => void,
];

export function createTextReconciler(session: HydrationSession): TextReconciler {
  const { doc, adopted, serverTexts, parentStates, textOffsets, pendingTexts, mismatches, place } = session;
  const pushText = (id: string, boundary: string | undefined, expected: string, actual: string, node: Node): void =>
    pushMismatch(mismatches, 'text', id, actual, boundary, expected, node);

  const settle = (t: Text): void => {
    adopted.add(t);
    pendingTexts.delete(t);
  };

  const findCandidate = (el: Element, state: ParentState, refChild: Node | null): [Text, number] | null => {
    const limit = refChild !== null && refChild.parentNode === el ? refChild : null;
    let cursor = findScanStart(adopted, el, state, refChild);

    while (cursor !== null && cursor !== limit) {
      if (cursor.nodeType === 3) {
        if (!adopted.has(cursor)) {
          const t = cursor as Text;
          const offset = textOffsets.get(t) ?? 0;
          if (offset < t.data.length) return [t, offset];
        }
      } else if (
        cursor.nodeType === 1 ||
        (cursor.nodeType === 8 && (adopted.has(cursor) || (cursor as Comment).data.startsWith('ch:')))
      ) {
        break;
      }
      cursor = cursor.nextSibling;
    }
    return null;
  };

  const reconcileStringText = (el: Element, state: ParentState, text: string): boolean => {
    if (text === '') return true;

    const candidate = findCandidate(el, state, null);
    if (!candidate) return false;

    const [t, offset] = candidate;
    if (t.data.startsWith(text, offset)) {
      const nextOffset = offset + text.length;
      textOffsets.set(t, nextOffset);
      if (nextOffset >= t.data.length) {
        settle(t);
        state.nextChild = t.nextSibling;
      } else {
        pendingTexts.set(t, { id: state.id, boundary: state.boundary });
        state.nextChild = t;
      }
      return true;
    }

    const actual = t.data.slice(offset);
    t.data = t.data.slice(0, offset) + text;
    textOffsets.set(t, offset + text.length);
    settle(t);
    state.nextChild = t.nextSibling;
    pushText(state.id, state.boundary, text, actual, t);
    return true;
  };

  const reconcileTextNode = (el: Element, state: ParentState, textNode: Text, refChild: Node | null): Text => {
    const text = textNode.data;
    const hasRef = refChild !== null && refChild.parentNode === el;

    const splitAt = (st: Text, off: number, rem: string): ChildNode | null => {
      const after = st.nextSibling;
      st.data = st.data.slice(0, off);
      textOffsets.set(st, off);
      settle(st);
      place(el, textNode, after);
      if (rem) {
        const remNode = doc.createTextNode(rem);
        place(el, remNode, after);
        pendingTexts.set(remNode, { id: state.id, boundary: state.boundary });
        return remNode;
      }
      return after;
    };

    if (text === '') {
      const next = state.nextChild;
      if (!hasRef && next?.nodeType === 3) {
        const st = next as Text;
        const off = textOffsets.get(st) ?? 0;
        if (off > 0 && off < st.data.length) {
          state.nextChild = splitAt(st, off, st.data.slice(off));
          adopted.add(textNode);
          return textNode;
        }
      }
      place(el, textNode, hasRef ? refChild : next);
      adopted.add(textNode);
      return textNode;
    }

    const candidate = findCandidate(el, state, refChild);
    if (!candidate) {
      place(el, textNode, hasRef ? refChild : state.nextChild?.parentNode === el ? state.nextChild : null);
      adopted.add(textNode);
      if (!hasRef || state.nextChild === refChild) state.nextChild = textNode.nextSibling;
      pushText(state.id, state.boundary, text, '', textNode);
      return textNode;
    }

    const [st, off] = candidate;
    const after = st.nextSibling;
    const advance = !hasRef || state.nextChild === st;
    const matched = st.data.startsWith(text, off);
    const actual = matched ? '' : st.data.slice(off);

    if (off === 0) {
      place(el, textNode, st);
      if (matched && text.length < st.data.length) {
        st.data = st.data.slice(text.length);
        textOffsets.set(st, 0);
        pendingTexts.set(st, { id: state.id, boundary: state.boundary });
        if (advance) state.nextChild = st;
      } else {
        st.remove();
        pendingTexts.delete(st);
        if (advance) state.nextChild = after;
      }
    } else {
      const nextCursor = splitAt(st, off, matched ? st.data.slice(off + text.length) : '');
      if (advance) state.nextChild = nextCursor;
    }

    adopted.add(textNode);
    if (!matched) pushText(state.id, state.boundary, text, actual, textNode);
    return textNode;
  };

  const reconcileTrailingText = (): void => {
    for (const [t, info] of pendingTexts) {
      if (!t.parentNode || adopted.has(t)) continue;
      const offset = textOffsets.get(t) ?? 0;
      if (offset < t.data.length) {
        const rem = t.data.slice(offset);
        if (offset === 0) t.remove();
        else t.data = t.data.slice(0, offset);
        adopted.add(t);
        pushText(info.id, info.boundary, '', rem, t);
      }
    }
    pendingTexts.clear();

    for (const node of adopted) {
      if (
        node.nodeType !== 1 ||
        ((node as Element).localName === 'textarea' && (node as Element).namespaceURI === HTML_NS)
      ) {
        continue;
      }
      const state = parentStates.get(node as Element);
      if (!state) continue;
      let cursor = node.firstChild;
      while (cursor !== null) {
        const next = cursor.nextSibling;
        if (cursor.nodeType === 3 && serverTexts.has(cursor as Text) && !adopted.has(cursor)) {
          cursor.remove();
          pushText(state.id, state.boundary, '', (cursor as Text).data, node);
        }
        cursor = next;
      }
    }
  };

  return [reconcileStringText, reconcileTextNode, reconcileTrailingText];
}
