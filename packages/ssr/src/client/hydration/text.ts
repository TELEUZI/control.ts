import { HTML_NS, type HydrationSession, isChComment, isFollowing, type ParentState, pushMismatch } from './session';

export type TextReconciler = [
  reconcileStringText: (el: Element, state: ParentState, text: string) => boolean,
  reconcileTextNode: (el: Element, state: ParentState, textNode: Text, refChild: Node | null) => Text,
  reconcileTrailingText: () => void,
];

export function createTextReconciler(session: HydrationSession): TextReconciler {
  const [doc, , adopted, , serverTexts, , parentStates, textOffsets, pendingTexts, mismatches, , , , place] = session;
  const pushText = (s: ParentState, expected: string, actual: string, node: Node): void =>
    pushMismatch(mismatches, 'text', s[0], actual, s[1], expected, node);

  const settle = (t: Text): void => {
    adopted.add(t);
    pendingTexts.delete(t);
  };

  const findCandidate = (el: Element, state: ParentState, refChild: Node | null): [Text, number] | null => {
    const limit = refChild?.parentNode === el ? refChild : null;
    let cursor: Node | null;
    if (limit) {
      cursor = limit;
      for (let p = limit.previousSibling; p && !adopted.has(p); p = p.previousSibling) cursor = p;
    } else {
      const next = state[2];
      cursor = next ? (next.parentNode === el ? next : el.firstChild) : null;
    }

    while (cursor && cursor !== limit) {
      if (cursor.nodeType === 3) {
        if (!adopted.has(cursor)) {
          const t = cursor as Text;
          const offset = textOffsets.get(t) ?? 0;
          if (offset < t.data.length) return [t, offset];
        }
      } else if (cursor.nodeType === 1 || (cursor.nodeType === 8 && adopted.has(cursor)) || isChComment(cursor)) {
        break;
      }
      cursor = cursor.nextSibling;
    }
    return null;
  };

  const reconcileStringText = (el: Element, state: ParentState, text: string): boolean => {
    if (!text) return true;
    const candidate = findCandidate(el, state, null);
    if (!candidate) return false;
    const [t, off] = candidate;
    const ok = t.data.startsWith(text, off);
    const end = off + text.length;
    if (!ok) {
      pushText(state, text, t.data.slice(off), t);
      t.data = t.data.slice(0, off) + text;
    }
    textOffsets.set(t, end);
    if (ok && end < t.data.length) {
      pendingTexts.set(t, state);
      state[2] = t;
    } else {
      settle(t);
      state[2] = t.nextSibling;
    }
    return true;
  };

  const reconcileTextNode = (el: Element, state: ParentState, textNode: Text, refChild: Node | null): Text => {
    const text = textNode.data;
    const hasRef = refChild?.parentNode === el;
    if (textNode.parentNode === el && serverTexts.has(textNode)) {
      if (hasRef && !isFollowing(textNode, refChild!)) {
        pushMismatch(mismatches, 'unexpected-child', state[0], textNode.nodeName, state[1], undefined, textNode);
      }
      textOffsets.set(textNode, text.length);
      settle(textNode);
      if (!hasRef || state[2] === textNode) state[2] = textNode.nextSibling;
      return textNode;
    }

    const splitAt = (st: Text, off: number, rem: string): ChildNode | null => {
      const after = st.nextSibling;
      st.data = st.data.slice(0, off);
      textOffsets.set(st, off);
      settle(st);
      place(el, textNode, after);
      if (rem) {
        const remNode = doc.createTextNode(rem);
        place(el, remNode, after);
        pendingTexts.set(remNode, state);
        return remNode;
      }
      return after;
    };

    if (!text) {
      const next = state[2];
      const off = !hasRef && next?.nodeType === 3 ? (textOffsets.get(next as Text) ?? 0) : 0;
      if (off && off < (next as Text).data.length) {
        state[2] = splitAt(next as Text, off, (next as Text).data.slice(off));
      } else {
        place(el, textNode, hasRef ? refChild : next);
      }
      adopted.add(textNode);
      return textNode;
    }

    const candidate = findCandidate(el, state, refChild);
    if (!candidate) {
      place(el, textNode, hasRef ? refChild : state[2]?.parentNode === el ? state[2] : null);
      adopted.add(textNode);
      if (!hasRef || state[2] === refChild) state[2] = textNode.nextSibling;
      pushText(state, text, '', textNode);
      return textNode;
    }

    const [st, off] = candidate;
    const after = st.nextSibling;
    const advance = !hasRef || state[2] === st;
    const matched = st.data.startsWith(text, off);
    const actual = matched ? '' : st.data.slice(off);

    if (off === 0) {
      place(el, textNode, st);
      if (matched && text.length < st.data.length) {
        st.data = st.data.slice(text.length);
        textOffsets.set(st, 0);
        pendingTexts.set(st, state);
        if (advance) state[2] = st;
      } else {
        st.remove();
        pendingTexts.delete(st);
        if (advance) state[2] = after;
      }
    } else {
      const nextCursor = splitAt(st, off, matched ? st.data.slice(off + text.length) : '');
      if (advance) state[2] = nextCursor;
    }

    adopted.add(textNode);
    if (!matched) pushText(state, text, actual, textNode);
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
        pushText(info, '', rem, t);
      }
    }
    pendingTexts.clear();

    for (const node of adopted) {
      const state = node.nodeType === 1 ? parentStates.get(node as Element) : undefined;
      if (!state) continue;
      const el = node as Element;
      for (let cur = state[4]; cur;) {
        const next = state[3].get(cur)![1];
        if (next && !isFollowing(cur, next)) {
          pushMismatch(mismatches, 'unexpected-child', state[0], next.nodeName, state[1], undefined, next);
        }
        cur = next;
      }
      if (el.localName === 'textarea' && el.namespaceURI === HTML_NS) continue;
      for (let cursor = el.firstChild; cursor !== null;) {
        const next = cursor.nextSibling;
        if (cursor.nodeType === 3 && serverTexts.has(cursor as Text) && !adopted.has(cursor)) {
          cursor.remove();
          pushText(state, '', (cursor as Text).data, el);
        }
        cursor = next;
      }
    }
  };

  return [reconcileStringText, reconcileTextNode, reconcileTrailingText];
}
