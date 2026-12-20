import { assertSyncBoundaryResult, isValidBoundaryScope } from '../shared/context';
import {
  escapeAttr,
  escapeComment,
  escapeHtml,
  escapeRawText,
  isValidAttrName,
  isValidTagName,
} from '../shared/escape';
import { SsrStyleDeclaration } from './ssr-style';

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export const HTML_VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style']);

const BOOLEAN_ATTRS = new Set([
  'allowfullscreen',
  'async',
  'autofocus',
  'autoplay',
  'checked',
  'controls',
  'default',
  'defer',
  'disabled',
  'formnovalidate',
  'hidden',
  'inert',
  'ismap',
  'itemscope',
  'loop',
  'multiple',
  'muted',
  'nomodule',
  'novalidate',
  'open',
  'playsinline',
  'readonly',
  'required',
  'reversed',
  'selected',
]);

const ENUMERATED_BOOL_ATTRS = new Set(['draggable', 'spellcheck']);

const PROP_TO_ATTR: Record<string, string> = {
  acceptCharset: 'accept-charset',
  accessKey: 'accesskey',
  allowFullScreen: 'allowfullscreen',
  autoComplete: 'autocomplete',
  autoFocus: 'autofocus',
  autoPlay: 'autoplay',
  cellPadding: 'cellpadding',
  cellSpacing: 'cellspacing',
  className: 'class',
  colSpan: 'colspan',
  contentEditable: 'contenteditable',
  crossOrigin: 'crossorigin',
  dateTime: 'datetime',
  encType: 'enctype',
  enterKeyHint: 'enterkeyhint',
  fetchPriority: 'fetchpriority',
  formNoValidate: 'formnovalidate',
  frameBorder: 'frameborder',
  htmlFor: 'for',
  httpEquiv: 'http-equiv',
  inputMode: 'inputmode',
  isMap: 'ismap',
  maxLength: 'maxlength',
  minLength: 'minlength',
  noModule: 'nomodule',
  noValidate: 'novalidate',
  playsInline: 'playsinline',
  popoverTargetAction: 'popovertargetaction',
  readOnly: 'readonly',
  referrerPolicy: 'referrerpolicy',
  rowSpan: 'rowspan',
  srcSet: 'srcset',
  tabIndex: 'tabindex',
  useMap: 'usemap',
};

const INTERNAL_ELEMENT_KEYS = new Set([
  'attributes',
  'childNodes',
  'classList',
  'dataset',
  'localName',
  'namespaceURI',
  'nodeName',
  'nodeType',
  'ownerDocument',
  'parentNode',
  'style',
  'tagName',
]);

function datasetPropToAttr(prop: string): string {
  return `data-${prop.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`;
}

function attrToDatasetProp(attr: string): string {
  return attr.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

export { isValidBoundaryScope };

class _SsrNode {
  public static readonly ELEMENT_NODE = 1;
  public static readonly TEXT_NODE = 3;
  public static readonly COMMENT_NODE = 8;
  public static readonly DOCUMENT_NODE = 9;

  public static readonly DOCUMENT_POSITION_DISCONNECTED = 1;
  public static readonly DOCUMENT_POSITION_PRECEDING = 2;
  public static readonly DOCUMENT_POSITION_FOLLOWING = 4;
  public static readonly DOCUMENT_POSITION_CONTAINS = 8;
  public static readonly DOCUMENT_POSITION_CONTAINED_BY = 16;
  public static readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC = 32;

  public readonly nodeType: number;
  public readonly nodeName: string;
  public readonly ownerDocument: SsrDocument;
  public parentNode: SsrNode | null = null;
  public childNodes: SsrNode[] = [];

  constructor(ownerDocument: SsrDocument, nodeType: number, nodeName: string) {
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
    this.nodeName = nodeName;
  }

  public get parentElement(): SsrElement | null {
    return this.parentNode instanceof SsrElement ? this.parentNode : null;
  }

  public get firstChild(): SsrNode | null {
    return this.childNodes[0] ?? null;
  }

  public get lastChild(): SsrNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  public get previousSibling(): SsrNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return index > 0 ? (this.parentNode.childNodes[index - 1] ?? null) : null;
  }

  public get nextSibling(): SsrNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return index !== -1 && index < this.parentNode.childNodes.length - 1
      ? (this.parentNode.childNodes[index + 1] ?? null)
      : null;
  }

  public get textContent(): string {
    let result = '';
    for (const child of this.childNodes) {
      if (child instanceof SsrText) {
        result += child.data;
      } else if (child instanceof SsrElement) {
        result += child.textContent;
      }
    }
    return result;
  }

  public set textContent(value: string | null) {
    for (const child of this.childNodes) {
      child.parentNode = null;
    }
    this.childNodes = [];
    if (value != null && value !== '') {
      const text = new SsrText(this.ownerDocument, String(value));
      text.parentNode = this;
      this.childNodes.push(text);
    }
  }

  public contains(other: SsrNode | null): boolean {
    let current: SsrNode | null = other;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  public compareDocumentPosition(other: SsrNode): number {
    if (this === other) return 0;

    const thisPath: SsrNode[] = [this];
    for (let cur = this.parentNode; cur; cur = cur.parentNode) {
      thisPath.push(cur);
    }
    const otherPath: SsrNode[] = [];
    for (let cur: SsrNode | null = other; cur; cur = cur.parentNode) {
      otherPath.push(cur);
    }

    const thisRoot = thisPath[thisPath.length - 1];
    const otherRoot = otherPath[otherPath.length - 1];
    if (thisRoot !== otherRoot) {
      return SsrNode.DOCUMENT_POSITION_DISCONNECTED | SsrNode.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC;
    }

    let i = thisPath.length - 1;
    let j = otherPath.length - 1;
    while (i >= 0 && j >= 0 && thisPath[i] === otherPath[j]) {
      i--;
      j--;
    }

    if (i < 0) {
      return SsrNode.DOCUMENT_POSITION_CONTAINED_BY | SsrNode.DOCUMENT_POSITION_FOLLOWING;
    }
    if (j < 0) {
      return SsrNode.DOCUMENT_POSITION_CONTAINS | SsrNode.DOCUMENT_POSITION_PRECEDING;
    }

    const ancestor = thisPath[i + 1]!;
    const thisChild = thisPath[i]!;
    const otherChild = otherPath[j]!;
    const thisIndex = ancestor.childNodes.indexOf(thisChild);
    const otherIndex = ancestor.childNodes.indexOf(otherChild);
    return thisIndex < otherIndex ? SsrNode.DOCUMENT_POSITION_FOLLOWING : SsrNode.DOCUMENT_POSITION_PRECEDING;
  }

  public appendChild<T extends SsrNode>(child: T): T {
    return this.insertBefore(child, null);
  }

  public insertBefore<T extends SsrNode>(newChild: T, referenceNode?: SsrNode | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      throw new Error('The node before which the new node is to be inserted is not a child of this node.');
    }
    if (newChild === referenceNode) {
      return newChild;
    }
    if (newChild.parentNode) {
      newChild.parentNode.removeChild(newChild);
    }
    newChild.parentNode = this;
    if (referenceNode == null) {
      this.childNodes.push(newChild);
    } else {
      const refIndex = this.childNodes.indexOf(referenceNode);
      this.childNodes.splice(refIndex, 0, newChild);
    }
    return newChild;
  }

  public removeChild<T extends SsrNode>(child: T): T {
    const index = this.childNodes.indexOf(child);
    if (index === -1) {
      throw new Error('The node to be removed is not a child of this node.');
    }
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  public remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  public replaceWith(...nodes: Array<SsrNode | string>): void {
    const parent = this.parentNode;
    if (!parent) return;
    const index = parent.childNodes.indexOf(this);
    if (index === -1) return;

    const normalized = nodes.map((entry) =>
      entry instanceof SsrNode ? entry : new SsrText(this.ownerDocument, String(entry)),
    );
    if (normalized.includes(this)) {
      const anchor = new SsrComment(this.ownerDocument, '');
      parent.childNodes.splice(index, 1, anchor);
      anchor.parentNode = parent;
      this.parentNode = null;
      for (const node of normalized) {
        parent.insertBefore(node, anchor);
      }
      parent.removeChild(anchor);
      return;
    }

    parent.childNodes.splice(index, 1);
    this.parentNode = null;
    let cursor = index;
    for (const node of normalized) {
      if (node.parentNode === parent) {
        const existingIndex = parent.childNodes.indexOf(node);
        if (existingIndex < cursor) cursor--;
        parent.childNodes.splice(existingIndex, 1);
      } else if (node.parentNode) {
        node.parentNode.removeChild(node);
      }
      node.parentNode = parent;
      parent.childNodes.splice(cursor, 0, node);
      cursor++;
    }
  }

  public append(...nodes: Array<SsrNode | string>): void {
    for (const entry of nodes) {
      if (entry instanceof SsrNode) {
        this.appendChild(entry);
      } else {
        this.appendChild(new SsrText(this.ownerDocument, String(entry)));
      }
    }
  }

  public addEventListener(): void {
    // No-op on the server.
  }

  public removeEventListener(): void {
    // No-op on the server.
  }

  public dispatchEvent(): boolean {
    return true;
  }

  public focus(): void {
    if (this instanceof SsrElement) {
      this.ownerDocument.activeElement = this;
    }
  }

  public blur(): void {
    if (this instanceof SsrElement && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
  }

  public toHtml(): string {
    return '';
  }
}

class _SsrText extends _SsrNode {
  public data: string;

  constructor(ownerDocument: SsrDocument, data: string) {
    super(ownerDocument, SsrNode.TEXT_NODE, '#text');
    this.data = data;
  }

  public override get textContent(): string {
    return this.data;
  }

  public override set textContent(value: string | null) {
    this.data = value == null ? '' : String(value);
  }

  public override toHtml(): string {
    return escapeHtml(this.data);
  }
}

class _SsrComment extends _SsrNode {
  public data: string;

  constructor(ownerDocument: SsrDocument, data: string) {
    super(ownerDocument, SsrNode.COMMENT_NODE, '#comment');
    this.data = data;
  }

  public override get textContent(): string {
    return this.data;
  }

  public override set textContent(value: string | null) {
    this.data = value == null ? '' : String(value);
  }

  public override toHtml(): string {
    return `<!--${escapeComment(this.data)}-->`;
  }
}

class _SsrClassList {
  private readonly element: SsrElement;

  constructor(element: SsrElement) {
    this.element = element;
  }

  private getTokens(): string[] {
    const raw = this.element.getAttribute('class');
    if (!raw) return [];
    return raw.trim().split(/\s+/).filter(Boolean);
  }

  private setTokens(tokens: string[]): void {
    if (tokens.length === 0) {
      this.element.removeAttribute('class');
    } else {
      this.element.setAttribute('class', tokens.join(' '));
    }
  }

  public add(...tokens: string[]): void {
    const current = this.getTokens();
    const set = new Set(current);
    for (const token of tokens) {
      if (token && !set.has(token)) {
        set.add(token);
        current.push(token);
      }
    }
    this.setTokens(current);
  }

  public remove(...tokens: string[]): void {
    if (tokens.length === 0) return;
    const removeSet = new Set(tokens);
    this.setTokens(this.getTokens().filter((token) => !removeSet.has(token)));
  }

  public toggle(token: string, force?: boolean): boolean {
    const has = this.contains(token);
    const shouldAdd = force ?? !has;
    if (shouldAdd && !has) {
      this.add(token);
      return true;
    }
    if (!shouldAdd && has) {
      this.remove(token);
      return false;
    }
    return shouldAdd;
  }

  public contains(token: string): boolean {
    return this.getTokens().includes(token);
  }

  public replace(oldToken: string, newToken: string): boolean {
    const tokens = this.getTokens();
    const index = tokens.indexOf(oldToken);
    if (index === -1) return false;
    if (oldToken === newToken) return true;
    const existingNewIndex = tokens.indexOf(newToken);
    if (existingNewIndex !== -1) {
      tokens.splice(index, 1);
    } else {
      tokens[index] = newToken;
    }
    this.setTokens(tokens);
    return true;
  }

  public toString(): string {
    return this.getTokens().join(' ');
  }
}

class _SsrElement extends _SsrNode {
  public readonly tagName: string;
  public readonly localName: string;
  public readonly namespaceURI: string | null;
  public readonly style = new SsrStyleDeclaration();
  public readonly classList: SsrClassList;

  protected readonly _attributes = new Map<string, string>();
  protected readonly _isSvg: boolean;
  private _dataset?: Record<string, string | undefined>;

  constructor(ownerDocument: SsrDocument, localName: string, namespaceURI: string | null, isSvg: boolean) {
    super(ownerDocument, SsrNode.ELEMENT_NODE, isSvg ? localName : localName.toUpperCase());
    this.localName = localName;
    this.tagName = isSvg ? localName : localName.toUpperCase();
    this.namespaceURI = namespaceURI;
    this._isSvg = isSvg;
    this.classList = new SsrClassList(this);
  }

  public get children(): SsrElement[] {
    return this.childNodes.filter((child): child is SsrElement => child instanceof SsrElement);
  }

  public get dataset(): Record<string, string | undefined> {
    if (!this._dataset) {
      this._dataset = new Proxy<Record<string, string | undefined>>(
        {},
        {
          get: (_target, prop) => {
            if (typeof prop !== 'string') return undefined;
            return this.getAttribute(datasetPropToAttr(prop)) ?? undefined;
          },
          set: (_target, prop, value) => {
            if (typeof prop !== 'string') return false;
            if (value === undefined) {
              this.removeAttribute(datasetPropToAttr(prop));
            } else {
              this.setAttribute(datasetPropToAttr(prop), String(value));
            }
            return true;
          },
          deleteProperty: (_target, prop) => {
            if (typeof prop !== 'string') return false;
            this.removeAttribute(datasetPropToAttr(prop));
            return true;
          },
          has: (_target, prop) => {
            if (typeof prop !== 'string') return false;
            return this.hasAttribute(datasetPropToAttr(prop));
          },
          ownKeys: () => {
            const keys: string[] = [];
            for (const attr of this._attributes.keys()) {
              if (attr.startsWith('data-')) {
                keys.push(attrToDatasetProp(attr));
              }
            }
            return keys;
          },
          getOwnPropertyDescriptor: (_target, prop) => {
            if (typeof prop !== 'string') return undefined;
            const value = this.getAttribute(datasetPropToAttr(prop));
            if (value === null) return undefined;
            return { value, writable: true, enumerable: true, configurable: true };
          },
        },
      );
    }
    return this._dataset;
  }

  public get id(): string {
    return this.getAttribute('id') ?? '';
  }

  public set id(value: string) {
    this.setAttribute('id', String(value));
  }

  public get className(): string {
    return this.getAttribute('class') ?? '';
  }

  public set className(value: string) {
    const normalized = value == null ? '' : String(value);
    if (normalized === '') {
      this.removeAttribute('class');
    } else {
      this.setAttribute('class', normalized);
    }
  }

  protected normalizeAttrName(name: string): string {
    return this._isSvg ? name : name.toLowerCase();
  }

  public setAttribute(name: string, value: string): void {
    const normalized = this.normalizeAttrName(name);
    if (!isValidAttrName(normalized)) return;
    if (normalized === 'style') {
      this.style.cssText = String(value);
      return;
    }
    this._attributes.set(normalized, String(value));
  }

  public getAttribute(name: string): string | null {
    const normalized = this.normalizeAttrName(name);
    if (normalized === 'style') {
      const css = this.style.toCssText();
      return css === '' ? null : css;
    }
    return this._attributes.get(normalized) ?? null;
  }

  public hasAttribute(name: string): boolean {
    const normalized = this.normalizeAttrName(name);
    if (normalized === 'style') {
      return this.style.toCssText() !== '';
    }
    return this._attributes.has(normalized);
  }

  public removeAttribute(name: string): void {
    const normalized = this.normalizeAttrName(name);
    if (normalized === 'style') {
      this.style.cssText = '';
      return;
    }
    this._attributes.delete(normalized);
  }

  public get outerHTML(): string {
    return this.toHtml();
  }

  public get innerHTML(): string {
    return this.serializeInnerHtml();
  }

  protected serializeInnerHtml(selectValue?: string | null): string {
    return this.childNodes
      .map((child) => (child instanceof SsrElement ? child.toHtml(selectValue) : child.toHtml()))
      .join('');
  }

  protected serializeAttributes(): string {
    const attrs = new Map<string, string | true>();
    for (const [key, value] of this._attributes) {
      if (!isValidAttrName(key)) continue;
      if (BOOLEAN_ATTRS.has(key) && !this._isSvg) {
        attrs.set(key, true);
      } else {
        attrs.set(key, value);
      }
    }

    const cssText = this.style.toCssText();
    if (cssText !== '') {
      attrs.set('style', cssText);
    }

    if (attrs.size === 0) return '';
    const parts: string[] = [];
    for (const [key, value] of attrs) {
      if (value === true) {
        parts.push(` ${key}`);
      } else {
        parts.push(` ${key}="${escapeAttr(value)}"`);
      }
    }
    return parts.join('');
  }

  public override toHtml(selectValue?: string | null): string {
    const attrs = this.serializeAttributes();
    return `<${this.localName}${attrs}>${this.serializeInnerHtml(selectValue)}</${this.localName}>`;
  }

  public override toString(): string {
    return this.outerHTML;
  }
}

const SKIPPED_DEFAULT_ATTRS = new Set(['defaultvalue', 'defaultchecked', 'defaultselected']);

class _SsrHtmlElement extends _SsrElement {
  private _value = '';
  private _hasValue = false;
  private _defaultValue: string | undefined;
  private _hasChecked = false;
  private _defaultChecked: boolean | undefined;
  private _selected: boolean | undefined;
  private _defaultSelected: boolean | undefined;

  constructor(
    ownerDocument: SsrDocument,
    localName: string,
    namespaceURI: string | null = 'http://www.w3.org/1999/xhtml',
  ) {
    super(ownerDocument, localName.toLowerCase(), namespaceURI, false);
  }

  public get value(): string {
    if (this._hasValue) return this._value;
    if (this.localName === 'textarea') {
      return this.textContent;
    }
    if (this.localName === 'option') {
      return this.getAttribute('value') ?? this.textContent;
    }
    if (this.localName === 'select') {
      const options = this.collectOptions();
      const selectedOption = options.find((opt) => opt.selected);
      const chosen = selectedOption ?? options[0];
      return chosen ? chosen.value : '';
    }
    return this.getAttribute('value') ?? '';
  }

  private collectOptions(): SsrHtmlElement[] {
    const options: SsrHtmlElement[] = [];
    const visit = (node: SsrNode): void => {
      for (const child of node.childNodes) {
        if (child instanceof SsrHtmlElement) {
          if (child.localName === 'option') {
            options.push(child);
          } else {
            visit(child);
          }
        }
      }
    };
    visit(this);
    return options;
  }

  public set value(val: string) {
    this._value = val == null ? '' : String(val);
    this._hasValue = true;
    if (this.localName !== 'textarea' && this.localName !== 'select') {
      if (this.localName === 'input' && (this.getAttribute('type') ?? '').toLowerCase() === 'file') {
        return;
      }
      this._attributes.set('value', this._value);
    }
  }

  public get defaultValue(): string {
    if (this.localName === 'textarea') {
      return this._defaultValue ?? this.textContent;
    }
    return this._defaultValue ?? this.getAttribute('value') ?? '';
  }

  public set defaultValue(val: string) {
    const next = val == null ? '' : String(val);
    this._defaultValue = next;
    if (this.localName === 'textarea') {
      if (!this._hasValue) {
        this.textContent = next;
      }
      return;
    }
    if (this.localName === 'input' && (this.getAttribute('type') ?? '').toLowerCase() !== 'file' && !this._hasValue) {
      this._attributes.set('value', next);
    }
  }

  public get checked(): boolean {
    return this._attributes.has('checked');
  }

  public set checked(val: boolean) {
    this._hasChecked = true;
    this.setBooleanAttr('checked', val);
  }

  public get defaultChecked(): boolean {
    return this._defaultChecked ?? this._attributes.has('checked');
  }

  public set defaultChecked(val: boolean) {
    this._defaultChecked = Boolean(val);
    if (!this._hasChecked) {
      this.setBooleanAttr('checked', val);
    }
  }

  public get selected(): boolean {
    if (this._selected !== undefined) return this._selected;
    return this._attributes.has('selected');
  }

  public set selected(val: boolean) {
    this._selected = Boolean(val);
    this.setBooleanAttr('selected', val);
  }

  public get defaultSelected(): boolean {
    return this._defaultSelected ?? this._attributes.has('selected');
  }

  public set defaultSelected(val: boolean) {
    this._defaultSelected = Boolean(val);
    if (this._selected === undefined) {
      this.setBooleanAttr('selected', val);
    }
  }

  public get disabled(): boolean {
    return this._attributes.has('disabled');
  }

  public set disabled(val: boolean) {
    this.setBooleanAttr('disabled', val);
  }

  public get hidden(): boolean {
    return this._attributes.has('hidden');
  }

  public set hidden(val: boolean) {
    this.setBooleanAttr('hidden', val);
  }

  public get required(): boolean {
    return this._attributes.has('required');
  }

  public set required(val: boolean) {
    this.setBooleanAttr('required', val);
  }

  public get multiple(): boolean {
    return this._attributes.has('multiple');
  }

  public set multiple(val: boolean) {
    this.setBooleanAttr('multiple', val);
  }

  public get open(): boolean {
    return this._attributes.has('open');
  }

  public set open(val: boolean) {
    this.setBooleanAttr('open', val);
  }

  public get readOnly(): boolean {
    return this._attributes.has('readonly');
  }

  public set readOnly(val: boolean) {
    this.setBooleanAttr('readonly', val);
  }

  public get noValidate(): boolean {
    return this._attributes.has('novalidate');
  }

  public set noValidate(val: boolean) {
    this.setBooleanAttr('novalidate', val);
  }

  public get autofocus(): boolean {
    return this._attributes.has('autofocus');
  }

  public set autofocus(val: boolean) {
    this.setBooleanAttr('autofocus', val);
  }

  public get autoplay(): boolean {
    return this._attributes.has('autoplay');
  }

  public set autoplay(val: boolean) {
    this.setBooleanAttr('autoplay', val);
  }

  public get controls(): boolean {
    return this._attributes.has('controls');
  }

  public set controls(val: boolean) {
    this.setBooleanAttr('controls', val);
  }

  public get loop(): boolean {
    return this._attributes.has('loop');
  }

  public set loop(val: boolean) {
    this.setBooleanAttr('loop', val);
  }

  public get muted(): boolean {
    return this._attributes.has('muted');
  }

  public set muted(val: boolean) {
    this.setBooleanAttr('muted', val);
  }

  public get defer(): boolean {
    return this._attributes.has('defer');
  }

  public set defer(val: boolean) {
    this.setBooleanAttr('defer', val);
  }

  public get async(): boolean {
    return this._attributes.has('async');
  }

  public set async(val: boolean) {
    this.setBooleanAttr('async', val);
  }

  public get reversed(): boolean {
    return this._attributes.has('reversed');
  }

  public set reversed(val: boolean) {
    this.setBooleanAttr('reversed', val);
  }

  public get inert(): boolean {
    return this._attributes.has('inert');
  }

  public set inert(val: boolean) {
    this.setBooleanAttr('inert', val);
  }

  public get draggable(): boolean {
    return this._attributes.get('draggable') === 'true';
  }

  public set draggable(val: boolean) {
    this._attributes.set('draggable', val ? 'true' : 'false');
  }

  public get spellcheck(): boolean {
    return this._attributes.get('spellcheck') !== 'false';
  }

  public set spellcheck(val: boolean) {
    this._attributes.set('spellcheck', val ? 'true' : 'false');
  }

  public get htmlFor(): string {
    return this.getAttribute('for') ?? '';
  }

  public set htmlFor(val: string) {
    this.setReflectedAttr('for', val);
  }

  public get for(): string {
    return this.getAttribute('for') ?? '';
  }

  public set for(val: string) {
    this.setReflectedAttr('for', val);
  }

  public get href(): string {
    return this.getAttribute('href') ?? '';
  }

  public set href(val: string) {
    this.setReflectedAttr('href', val);
  }

  public get src(): string {
    return this.getAttribute('src') ?? '';
  }

  public set src(val: string) {
    this.setReflectedAttr('src', val);
  }

  public get type(): string {
    return this.getAttribute('type') ?? '';
  }

  public set type(val: string) {
    this.setReflectedAttr('type', val);
  }

  public get name(): string {
    return this.getAttribute('name') ?? '';
  }

  public set name(val: string) {
    this.setReflectedAttr('name', val);
  }

  public get title(): string {
    return this.getAttribute('title') ?? '';
  }

  public set title(val: string) {
    this.setReflectedAttr('title', val);
  }

  public get alt(): string {
    return this.getAttribute('alt') ?? '';
  }

  public set alt(val: string) {
    this.setReflectedAttr('alt', val);
  }

  public get download(): string {
    return this.getAttribute('download') ?? '';
  }

  public set download(val: string) {
    this.setReflectedAttr('download', val);
  }

  public get placeholder(): string {
    return this.getAttribute('placeholder') ?? '';
  }

  public set placeholder(val: string) {
    this.setReflectedAttr('placeholder', val);
  }

  public get role(): string {
    return this.getAttribute('role') ?? '';
  }

  public set role(val: string) {
    this.setReflectedAttr('role', val);
  }

  public get target(): string {
    return this.getAttribute('target') ?? '';
  }

  public set target(val: string) {
    this.setReflectedAttr('target', val);
  }

  public get rel(): string {
    return this.getAttribute('rel') ?? '';
  }

  public set rel(val: string) {
    this.setReflectedAttr('rel', val);
  }

  public get width(): string {
    return this.getAttribute('width') ?? '';
  }

  public set width(val: string) {
    this.setReflectedAttr('width', val);
  }

  public get height(): string {
    return this.getAttribute('height') ?? '';
  }

  public set height(val: string) {
    this.setReflectedAttr('height', val);
  }

  public get action(): string {
    return this.getAttribute('action') ?? '';
  }

  public set action(val: string) {
    this.setReflectedAttr('action', val);
  }

  public get method(): string {
    return this.getAttribute('method') ?? '';
  }

  public set method(val: string) {
    this.setReflectedAttr('method', val);
  }

  public get loading(): string {
    return this.getAttribute('loading') ?? '';
  }

  public set loading(val: string) {
    this.setReflectedAttr('loading', val);
  }

  public get decoding(): string {
    return this.getAttribute('decoding') ?? '';
  }

  public set decoding(val: string) {
    this.setReflectedAttr('decoding', val);
  }

  public get srcset(): string {
    return this.getAttribute('srcset') ?? '';
  }

  public set srcset(val: string) {
    this.setReflectedAttr('srcset', val);
  }

  public get sizes(): string {
    return this.getAttribute('sizes') ?? '';
  }

  public set sizes(val: string) {
    this.setReflectedAttr('sizes', val);
  }

  public get accept(): string {
    return this.getAttribute('accept') ?? '';
  }

  public set accept(val: string) {
    this.setReflectedAttr('accept', val);
  }

  public get autocomplete(): string {
    return this.getAttribute('autocomplete') ?? '';
  }

  public set autocomplete(val: string) {
    this.setReflectedAttr('autocomplete', val);
  }

  public get min(): string {
    return this.getAttribute('min') ?? '';
  }

  public set min(val: string) {
    this.setReflectedAttr('min', val);
  }

  public get max(): string {
    return this.getAttribute('max') ?? '';
  }

  public set max(val: string) {
    this.setReflectedAttr('max', val);
  }

  public get step(): string {
    return this.getAttribute('step') ?? '';
  }

  public set step(val: string) {
    this.setReflectedAttr('step', val);
  }

  public get pattern(): string {
    return this.getAttribute('pattern') ?? '';
  }

  public set pattern(val: string) {
    this.setReflectedAttr('pattern', val);
  }

  public get rows(): string {
    return this.getAttribute('rows') ?? '';
  }

  public set rows(val: string) {
    this.setReflectedAttr('rows', val);
  }

  public get cols(): string {
    return this.getAttribute('cols') ?? '';
  }

  public set cols(val: string) {
    this.setReflectedAttr('cols', val);
  }

  public get tabIndex(): number {
    const raw = this.getAttribute('tabindex');
    return raw === null ? -1 : Number(raw);
  }

  public set tabIndex(val: number) {
    this.setReflectedAttr('tabindex', val);
  }

  public get colSpan(): number {
    const raw = this.getAttribute('colspan');
    return raw === null ? 1 : Number(raw);
  }

  public set colSpan(val: number) {
    this.setReflectedAttr('colspan', val);
  }

  public get rowSpan(): number {
    const raw = this.getAttribute('rowspan');
    return raw === null ? 1 : Number(raw);
  }

  public set rowSpan(val: number) {
    this.setReflectedAttr('rowspan', val);
  }

  public get maxLength(): number {
    const raw = this.getAttribute('maxlength');
    return raw === null ? -1 : Number(raw);
  }

  public set maxLength(val: number) {
    this.setReflectedAttr('maxlength', val);
  }

  public get minLength(): number {
    const raw = this.getAttribute('minlength');
    return raw === null ? -1 : Number(raw);
  }

  public set minLength(val: number) {
    this.setReflectedAttr('minlength', val);
  }

  public get crossOrigin(): string | null {
    return this.getAttribute('crossorigin');
  }

  public set crossOrigin(val: string | null) {
    this.setReflectedAttr('crossorigin', val);
  }

  public get referrerPolicy(): string {
    return this.getAttribute('referrerpolicy') ?? '';
  }

  public set referrerPolicy(val: string) {
    this.setReflectedAttr('referrerpolicy', val);
  }

  public get inputMode(): string {
    return this.getAttribute('inputmode') ?? '';
  }

  public set inputMode(val: string) {
    this.setReflectedAttr('inputmode', val);
  }

  public get enterKeyHint(): string {
    return this.getAttribute('enterkeyhint') ?? '';
  }

  public set enterKeyHint(val: string) {
    this.setReflectedAttr('enterkeyhint', val);
  }

  public get contentEditable(): string {
    return this.getAttribute('contenteditable') ?? 'inherit';
  }

  public set contentEditable(val: string) {
    this.setReflectedAttr('contenteditable', val);
  }

  private setBooleanAttr(name: string, value: unknown): void {
    if (value) {
      this._attributes.set(name, '');
    } else {
      this._attributes.delete(name);
    }
  }

  private setReflectedAttr(name: string, value: unknown): void {
    if (value == null) {
      this._attributes.delete(name);
    } else {
      this._attributes.set(name, String(value));
    }
  }

  protected override serializeInnerHtml(selectValue?: string | null): string {
    if (this.localName === 'textarea') {
      const content = this._hasValue ? escapeHtml(this._value) : super.serializeInnerHtml();
      return content.startsWith('\n') || content.startsWith('\r') ? `\n${content}` : content;
    }
    if (RAW_TEXT_TAGS.has(this.localName)) {
      return escapeRawText(this.textContent, this.localName);
    }
    if (this.localName === 'select') {
      const nextSelectValue = this._hasValue ? this._value : null;
      return super.serializeInnerHtml(nextSelectValue);
    }
    return super.serializeInnerHtml(selectValue);
  }

  protected override serializeAttributes(): string {
    return this.serializeHtmlAttributes();
  }

  private serializeHtmlAttributes(selectValue?: string | null): string {
    const attrs = new Map<string, string | true>();
    for (const [key, value] of this._attributes) {
      if (!isValidAttrName(key) || SKIPPED_DEFAULT_ATTRS.has(key)) continue;
      if (this.localName === 'textarea' && key === 'value') continue;
      if (this.localName === 'select' && key === 'value') continue;
      if (this.localName === 'input' && key === 'value' && (this.getAttribute('type') ?? '').toLowerCase() === 'file') {
        continue;
      }
      if (BOOLEAN_ATTRS.has(key)) {
        attrs.set(key, true);
      } else {
        attrs.set(key, value);
      }
    }

    // Reflect any remaining own enumerable DOM properties assigned by applyDomProp().
    const ownProps = this as unknown as Record<string, unknown>;
    for (const key of Object.keys(ownProps)) {
      if (key.startsWith('_') || INTERNAL_ELEMENT_KEYS.has(key)) continue;
      const rawValue = ownProps[key];
      if (
        rawValue === undefined ||
        rawValue === null ||
        typeof rawValue === 'function' ||
        typeof rawValue === 'symbol' ||
        typeof rawValue === 'object'
      ) {
        continue;
      }
      const attrName = PROP_TO_ATTR[key] ?? key.toLowerCase();
      if (attrName.startsWith('on') || !isValidAttrName(attrName) || SKIPPED_DEFAULT_ATTRS.has(attrName)) continue;
      if (this.localName === 'textarea' && attrName === 'value') continue;
      if (this.localName === 'select' && attrName === 'value') continue;
      if (
        this.localName === 'input' &&
        attrName === 'value' &&
        String(ownProps.type ?? this.getAttribute('type') ?? '').toLowerCase() === 'file'
      ) {
        continue;
      }
      if (BOOLEAN_ATTRS.has(attrName)) {
        if (rawValue) {
          attrs.set(attrName, true);
        } else {
          attrs.delete(attrName);
        }
      } else if (ENUMERATED_BOOL_ATTRS.has(attrName)) {
        attrs.set(attrName, rawValue ? 'true' : 'false');
      } else if (!attrs.has(attrName)) {
        attrs.set(attrName, String(rawValue));
      }
    }

    if (this.localName === 'input' && this._hasValue) {
      const effectiveType = String(ownProps.type ?? this.getAttribute('type') ?? '').toLowerCase();
      if (effectiveType === 'file') {
        attrs.delete('value');
      } else {
        attrs.set('value', this._value);
      }
    }

    if (this.localName === 'option' && selectValue != null) {
      const optionValue = this._hasValue ? this._value : (this.getAttribute('value') ?? this.textContent);
      if (optionValue === selectValue) {
        attrs.set('selected', true);
      } else {
        attrs.delete('selected');
      }
    }

    const cssText = this.style.toCssText();
    if (cssText !== '') {
      attrs.set('style', cssText);
    }

    if (attrs.size === 0) return '';
    const parts: string[] = [];
    for (const [key, value] of attrs) {
      if (value === true) {
        parts.push(` ${key}`);
      } else {
        parts.push(` ${key}="${escapeAttr(value)}"`);
      }
    }
    return parts.join('');
  }

  public override toHtml(selectValue?: string | null): string {
    const attrs = this.serializeHtmlAttributes(selectValue);
    if (HTML_VOID_TAGS.has(this.localName)) {
      return `<${this.localName}${attrs}>`;
    }
    return `<${this.localName}${attrs}>${this.serializeInnerHtml(selectValue)}</${this.localName}>`;
  }
}

class _SsrSvgElement extends _SsrElement {
  constructor(ownerDocument: SsrDocument, localName: string) {
    super(ownerDocument, localName, SVG_NAMESPACE, true);
  }

  protected override serializeAttributes(): string {
    const attrs = new Map<string, string>();
    if (this.localName === 'svg' && !this._attributes.has('xmlns') && !(this.parentNode instanceof SsrSvgElement)) {
      attrs.set('xmlns', SVG_NAMESPACE);
    }
    for (const [key, value] of this._attributes) {
      if (!isValidAttrName(key)) continue;
      attrs.set(key, value);
    }

    const cssText = this.style.toCssText();
    if (cssText !== '') {
      attrs.set('style', cssText);
    }

    if (attrs.size === 0) return '';
    const parts: string[] = [];
    for (const [key, value] of attrs) {
      parts.push(` ${key}="${escapeAttr(value)}"`);
    }
    return parts.join('');
  }

  public override toHtml(): string {
    const attrs = this.serializeAttributes();
    return `<${this.localName}${attrs}>${this.serializeInnerHtml()}</${this.localName}>`;
  }
}

interface BoundaryFrame {
  scope: string;
  markerCounter: number;
  idCounter: number;
}

class _SsrDocument extends _SsrNode {
  public readonly hydrateMarkers: boolean;
  public activeElement: SsrElement | null = null;
  public nodeCount = 0;

  private readonly boundaryStack: BoundaryFrame[];
  private readonly islandCounts = new Map<string, number>();

  constructor(options: { hydrate?: boolean } = {}) {
    super(null as unknown as SsrDocument, SsrNode.DOCUMENT_NODE, '#document');
    this.hydrateMarkers = options.hydrate ?? false;
    this.boundaryStack = [{ scope: '', markerCounter: 0, idCounter: 0 }];
  }

  public nextIslandInstance(name: string): number {
    const current = this.islandCounts.get(name) ?? 0;
    this.islandCounts.set(name, current + 1);
    return current;
  }

  private get activeFrame(): BoundaryFrame {
    return this.boundaryStack[this.boundaryStack.length - 1]!;
  }

  public nextHydrationId(): string {
    const frame = this.activeFrame;
    const id = frame.markerCounter++;
    return frame.scope ? `${frame.scope}:${id}` : String(id);
  }

  public createId(prefix = 'c'): string {
    const frame = this.activeFrame;
    const id = frame.idCounter++;
    return frame.scope ? `${frame.scope}:${prefix}-${id}` : `${prefix}-${id}`;
  }

  public runInBoundary<T>(scope: string, render: () => T): T {
    if (typeof scope !== 'string' || !isValidBoundaryScope(scope)) {
      throw new RangeError(`Invalid hydration boundary scope: ${JSON.stringify(scope)}`);
    }
    const parent = this.activeFrame;
    const fullScope = parent.scope ? `${parent.scope}/${scope}` : scope;
    this.boundaryStack.push({ scope: fullScope, markerCounter: 0, idCounter: 0 });
    try {
      return assertSyncBoundaryResult(render());
    } finally {
      this.boundaryStack.pop();
    }
  }

  public createElement(tagName: string): SsrHtmlElement {
    if (!isValidTagName(tagName, 'html')) {
      throw new Error(`Invalid tag name: ${JSON.stringify(tagName)}`);
    }
    this.nodeCount++;
    const el = new SsrHtmlElement(this, tagName);
    if (this.hydrateMarkers) {
      el.setAttribute('data-ch', this.nextHydrationId());
    }
    return el;
  }

  public createElementNS(namespaceURI: string | null, tagName: string): SsrElement {
    const nsKind = namespaceURI === SVG_NAMESPACE ? 'svg' : 'html';
    if (!isValidTagName(tagName, nsKind)) {
      throw new Error(`Invalid tag name: ${JSON.stringify(tagName)}`);
    }
    this.nodeCount++;
    const el =
      namespaceURI === SVG_NAMESPACE
        ? new SsrSvgElement(this, tagName)
        : new SsrHtmlElement(this, tagName, namespaceURI);
    if (this.hydrateMarkers) {
      el.setAttribute('data-ch', this.nextHydrationId());
    }
    return el;
  }

  public createComment(data = ''): SsrComment {
    this.nodeCount++;
    const content = this.hydrateMarkers && data === '' ? `ch:${this.nextHydrationId()}` : data;
    return new SsrComment(this, content);
  }

  public createTextNode(data = ''): SsrText {
    this.nodeCount++;
    return new SsrText(this, data);
  }
}

export interface SharedSsrDomConstructors {
  SsrNode: typeof _SsrNode;
  SsrText: typeof _SsrText;
  SsrComment: typeof _SsrComment;
  SsrClassList: typeof _SsrClassList;
  SsrElement: typeof _SsrElement;
  SsrHtmlElement: typeof _SsrHtmlElement;
  SsrSvgElement: typeof _SsrSvgElement;
  SsrDocument: typeof _SsrDocument;
}

export interface SharedAmbientRuntime {
  ctors?: SharedSsrDomConstructors;
  als?: unknown;
  installed?: boolean;
  globalGetters?: Map<string, () => unknown>;
  documentGetter?: () => unknown;
  wrappedDocument?: unknown;
  origCreateElement?: unknown;
  origCreateElementNS?: unknown;
  origCreateComment?: unknown;
  origCreateTextNode?: unknown;
}

const AMBIENT_RUNTIME_KEY = Symbol.for('control.ts.ssr.ambientRuntime');

export function getAmbientRuntimeStore(): SharedAmbientRuntime {
  const g = globalThis as Record<symbol, SharedAmbientRuntime | undefined>;
  let runtime = g[AMBIENT_RUNTIME_KEY];
  if (!runtime) {
    runtime = {};
    g[AMBIENT_RUNTIME_KEY] = runtime;
  }
  return runtime;
}

const runtimeStore = getAmbientRuntimeStore();
const sharedCtors: SharedSsrDomConstructors = (runtimeStore.ctors ??= {
  SsrNode: _SsrNode,
  SsrText: _SsrText,
  SsrComment: _SsrComment,
  SsrClassList: _SsrClassList,
  SsrElement: _SsrElement,
  SsrHtmlElement: _SsrHtmlElement,
  SsrSvgElement: _SsrSvgElement,
  SsrDocument: _SsrDocument,
});

export type SsrNode = _SsrNode;
export const SsrNode = sharedCtors.SsrNode;

export type SsrText = _SsrText;
export const SsrText = sharedCtors.SsrText;

export type SsrComment = _SsrComment;
export const SsrComment = sharedCtors.SsrComment;

export type SsrClassList = _SsrClassList;
export const SsrClassList = sharedCtors.SsrClassList;

export type SsrElement = _SsrElement;
export const SsrElement = sharedCtors.SsrElement;

export type SsrHtmlElement = _SsrHtmlElement;
export const SsrHtmlElement = sharedCtors.SsrHtmlElement;

export type SsrSvgElement = _SsrSvgElement;
export const SsrSvgElement = sharedCtors.SsrSvgElement;

export type SsrDocument = _SsrDocument;
export const SsrDocument = sharedCtors.SsrDocument;
