import type { HydrationMismatch } from '../../shared/types';
import { boundaryOf, type DirtySelectState, HTML_NS } from './session';

export interface ScanResult {
  markers: Map<string, Node>;
  duplicateMismatches: HydrationMismatch[];
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>;
}

/**
 * Single-pass TreeWalker scan collecting `data-ch` and `<!--ch:...-->` markers,
 * duplicate marker mismatches, and pre-hydration dirty `<select>` snapshots.
 * Skips nested `[data-control-island]` subtrees unless `container` itself is the island root.
 */
export function scanMarkers(doc: Document, container: HTMLElement): ScanResult {
  const markers = new Map<string, Node>();
  const duplicateMismatches: HydrationMismatch[] = [];
  const dirtySelects = new Map<HTMLSelectElement, DirtySelectState>();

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
          dirtySelects.set(select, { selectedOptions });
        }
      }
    } else if ((scanned as Comment).data.startsWith('ch:')) {
      recordMarker((scanned as Comment).data.slice(3), scanned);
    }
  }

  return { markers, duplicateMismatches, dirtySelects };
}
