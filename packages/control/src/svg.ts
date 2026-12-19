import {
  applyAttribute,
  applyStyle,
  applyText,
  type AriaAndDataAttributes,
  type AttributeValue,
  isIgnoredDomProp,
  type StyleProps,
} from './dom-props';
import { isNotNullable } from './utils';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export type SvgTagName = keyof SVGElementTagNameMap;

export type SvgChild = SVGElement | HTMLElement | Text | null;

export type SvgEventHandlers<T extends SVGElement = SVGElement> = {
  [K in keyof T as K extends `on${string}` ? K : never]?: T[K];
};

export type SvgProps<T extends SVGElement = SVGElement> = SvgEventHandlers<T> &
  AriaAndDataAttributes & {
    txt?: string;
    textContent?: string | null;
    className?: string;
    class?: string;
    id?: string;
    style?: StyleProps;
    [attribute: string]: AttributeValue | StyleProps | SvgEventHandlers<T>[keyof SvgEventHandlers<T>];
  };

export function applySvgProps(node: SVGElement, props: Record<string, unknown>): void {
  const hasTxt = Object.prototype.hasOwnProperty.call(props, 'txt') && props.txt !== undefined;
  if (hasTxt) {
    applyText(node, props.txt);
  }
  if (props.style && typeof props.style === 'object') {
    applyStyle(node, props.style as StyleProps);
  }
  for (const [key, value] of Object.entries(props)) {
    if (isIgnoredDomProp(key)) {
      continue;
    }
    if (key === 'textContent') {
      if (!hasTxt) {
        applyText(node, value);
      }
      continue;
    }
    if (key === 'className') {
      applyAttribute(node, 'class', value);
      continue;
    }
    if (key.startsWith('on') && typeof value === 'function') {
      (node as unknown as Record<string, unknown>)[key] = value;
      continue;
    }
    applyAttribute(node, key, value);
  }
}

export function createSvgElement<T extends SvgTagName>(
  tag: T,
  props: SvgProps<SVGElementTagNameMap[T]> = {},
  children: SvgChild[] = [],
): SVGElementTagNameMap[T] {
  const node = document.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[T];
  applySvgProps(node, props as Record<string, unknown>);
  if (children.length > 0) {
    const filtered = children.filter(isNotNullable);
    if (filtered.length > 0) {
      node.append(...filtered);
    }
  }
  return node;
}

export function createSvgElementFactory<T extends SvgTagName>(tag: T) {
  return (props: SvgProps<SVGElementTagNameMap[T]> = {}, ...children: SvgChild[]): SVGElementTagNameMap[T] =>
    createSvgElement(tag, props, children);
}

export const svg = /* @__PURE__ */ createSvgElementFactory('svg');
export const g = /* @__PURE__ */ createSvgElementFactory('g');
export const path = /* @__PURE__ */ createSvgElementFactory('path');
export const circle = /* @__PURE__ */ createSvgElementFactory('circle');
export const rect = /* @__PURE__ */ createSvgElementFactory('rect');
export const line = /* @__PURE__ */ createSvgElementFactory('line');
export const polyline = /* @__PURE__ */ createSvgElementFactory('polyline');
export const polygon = /* @__PURE__ */ createSvgElementFactory('polygon');
export const ellipse = /* @__PURE__ */ createSvgElementFactory('ellipse');
export const text = /* @__PURE__ */ createSvgElementFactory('text');
export const tspan = /* @__PURE__ */ createSvgElementFactory('tspan');
export const defs = /* @__PURE__ */ createSvgElementFactory('defs');
export const use = /* @__PURE__ */ createSvgElementFactory('use');
export const symbol = /* @__PURE__ */ createSvgElementFactory('symbol');
export const clipPath = /* @__PURE__ */ createSvgElementFactory('clipPath');
export const mask = /* @__PURE__ */ createSvgElementFactory('mask');
export const linearGradient = /* @__PURE__ */ createSvgElementFactory('linearGradient');
export const radialGradient = /* @__PURE__ */ createSvgElementFactory('radialGradient');
export const stop = /* @__PURE__ */ createSvgElementFactory('stop');
export const svgTitle = /* @__PURE__ */ createSvgElementFactory('title');
export const desc = /* @__PURE__ */ createSvgElementFactory('desc');
export const view = /* @__PURE__ */ createSvgElementFactory('view');
export const svgImage = /* @__PURE__ */ createSvgElementFactory('image');
export const foreignObject = /* @__PURE__ */ createSvgElementFactory('foreignObject');
