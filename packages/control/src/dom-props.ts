export type AttributeValue = string | number | boolean | null | undefined;

export type AriaAndDataAttributes = {
  [key: `aria-${string}`]: AttributeValue;
  [key: `data-${string}`]: AttributeValue;
};

export type StyleProps = Partial<CSSStyleDeclaration> & {
  [key: `--${string}`]: string | null | undefined;
};

export function isAttributeProp(key: string): boolean {
  return key.startsWith('aria-') || key.startsWith('data-');
}

export function isIgnoredDomProp(key: string): boolean {
  return key === 'tag' || key === 'tagName' || key === 'txt' || key === 'style' || key === 'children';
}

export function applyAttribute(node: Element, name: string, value: unknown): void {
  if (value == null) {
    node.removeAttribute(name);
    return;
  }
  node.setAttribute(name, String(value));
}

export function applyText(node: Node, value: unknown): void {
  node.textContent = value == null ? '' : String(value);
}

export function applyStyle(
  node: HTMLElement | SVGElement,
  style: StyleProps | null | undefined,
  previousStyle?: StyleProps | null,
): void {
  const targetStyle = node.style as unknown as Record<string, string>;

  if (previousStyle) {
    for (const key of Object.keys(previousStyle)) {
      const nextValue = style?.[key as keyof StyleProps];
      if (!style || !Object.prototype.hasOwnProperty.call(style, key) || nextValue == null || nextValue === '') {
        if (key.startsWith('--')) {
          node.style.removeProperty(key);
        } else {
          targetStyle[key] = '';
        }
      }
    }
  }

  if (style) {
    for (const [key, value] of Object.entries(style)) {
      if (key.startsWith('--')) {
        if (value == null || value === '') {
          node.style.removeProperty(key);
        } else {
          node.style.setProperty(key, String(value));
        }
      } else {
        targetStyle[key] = value == null ? '' : String(value);
      }
    }
  }
}

export function applyDomProp(node: HTMLElement, key: string, value: unknown): void {
  if (key === 'txt' || key === 'textContent') {
    applyText(node, value);
    return;
  }
  if (isAttributeProp(key)) {
    applyAttribute(node, key, value);
    return;
  }
  if (value !== undefined) {
    (node as unknown as Record<string, unknown>)[key] = value;
  }
}

export function applyDomProps(node: HTMLElement, props: Record<string, unknown>): void {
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
    if (key === 'textContent' && hasTxt) {
      continue;
    }
    applyDomProp(node, key, value);
  }
}
