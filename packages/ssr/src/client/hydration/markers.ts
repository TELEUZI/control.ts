import type { HydrationMismatch } from '../../shared/types';
import { type DirtySelectState, HTML_NS, markerName, pushMismatch } from './session';

export type ScanResult = [
  markers: Map<string, Node>,
  mismatches: HydrationMismatch[],
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>,
  serverTexts: WeakSet<Text>,
];

function isSelectDirty(select: HTMLSelectElement): boolean {
  const opts = Array.from(select.options);
  if (select.multiple) return opts.some((o) => o.selected !== o.defaultSelected);
  let last: HTMLOptionElement | undefined;
  let first: HTMLOptionElement | undefined;
  for (const o of opts) {
    if (o.defaultSelected) last = o;
    const p = o.parentElement;
    if (!first && !o.disabled && !(p?.localName === 'optgroup' && (p as HTMLOptGroupElement).disabled)) first = o;
  }
  const expected = last ?? (select.size <= 1 ? first : undefined);
  return opts.some((o) => o.selected !== (o === expected));
}

/**
 * Single-pass TreeWalker scan collecting `data-ch` and `<!--ch:...-->` markers,
 * server text nodes, duplicate marker mismatches, and pre-hydration dirty `<select>` snapshots.
 * Skips nested `[data-control-island]` subtrees unless `container` itself is the island root.
 */
export function scanMarkers(doc: Document, container: HTMLElement): ScanResult {
  const markers = new Map<string, Node>();
  const dups: HydrationMismatch[] = [];
  const dirtySelects = new Map<HTMLSelectElement, DirtySelectState>();
  const serverTexts = new WeakSet<Text>();

  const record = (key: string, node: Node): void => {
    if (markers.has(key)) pushMismatch(dups, 'unexpected-child', key, markerName(node), undefined, undefined, node);
    else markers.set(key, node);
  };

  const walker = doc.createTreeWalker(container, 1 | 4 | 128, {
    acceptNode: (node) =>
      node !== container && node.nodeType === 1 && (node as Element).hasAttribute('data-control-island') ? 2 : 1,
  });

  let scanned: Node | null;
  while ((scanned = walker.nextNode())) {
    if (scanned.nodeType === 1) {
      const el = scanned as Element;
      const ch = el.getAttribute('data-ch');
      if (ch !== null) record(ch, el);
      if (el.localName === 'select' && el.namespaceURI === HTML_NS && isSelectDirty(el as HTMLSelectElement)) {
        const selectedOptions = new Set(Array.from((el as HTMLSelectElement).options).filter((o) => o.selected));
        dirtySelects.set(el as HTMLSelectElement, { selectedOptions });
      }
    } else if (scanned.nodeType === 3) {
      serverTexts.add(scanned as Text);
    } else if ((scanned as Comment).data.startsWith('ch:')) {
      record((scanned as Comment).data.slice(3), scanned);
    }
  }

  return [markers, dups, dirtySelects, serverTexts];
}
