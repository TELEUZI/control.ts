import { isControl } from '@control.ts/control';

import type { HydrationMismatch, HydrationMismatchKind } from '../../shared/types';

export const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface BoundaryFrame {
  scope: string;
  marker: number;
  id: number;
}

export interface DirtySelectState {
  selectedOptions: Set<HTMLOptionElement>;
}

/** Doubly-linked adopted child entry: `[prev, next]`. */
export type OrderLink = [Node | null, Node | null];

export interface ParentState {
  id: string;
  boundary: string | undefined;
  nextChild: ChildNode | null;
  order: Map<Node, OrderLink>;
  orderTail: Node | null;
}

export interface PendingText {
  id: string;
  boundary: string | undefined;
}

export type DefineTemp = (obj: object, prop: string, descriptor: PropertyDescriptor) => void;

export type PlaceNode = (parent: Node, child: Node, ref: Node | null) => Node;

export interface HydrationSession {
  doc: Document;
  markers: Map<string, Node>;
  adopted: Set<Node>;
  attached: Set<Node>;
  serverTexts: WeakSet<Text>;
  dirtySelects: Map<HTMLSelectElement, DirtySelectState>;
  parentStates: WeakMap<Element, ParentState>;
  textOffsets: WeakMap<Text, number>;
  pendingTexts: Map<Text, PendingText>;
  mismatches: HydrationMismatch[];
  defineTemp: DefineTemp;
  frame: () => BoundaryFrame;
  nextKey: () => string;
  place: PlaceNode;
}

export function boundaryOf(key: string): string | undefined {
  const idx = key.lastIndexOf(':');
  return idx === -1 ? undefined : key.slice(0, idx);
}

export function markerName(node: Node): string {
  return node.nodeType === 1 ? (node as Element).localName : '#comment';
}

export function pushMismatch(
  list: HydrationMismatch[],
  kind: HydrationMismatchKind,
  id: string,
  actual: string,
  boundary = boundaryOf(id),
  expected?: string,
  node?: Node,
): void {
  const entry: HydrationMismatch = { kind, id, actual, boundary };
  if (expected !== undefined) entry.expected = expected;
  if (node !== undefined) entry.node = node;
  list.push(entry);
}

export function destroyIfControl(app: unknown): void {
  if (isControl(app) && typeof app.destroy === 'function') app.destroy();
}
