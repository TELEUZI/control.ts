const KEBAB_RE = /-([a-z])/g;
const SIMPLE_KEBAB_RE = /^-?[a-z]+(-[a-z]+)*$/;
const CAMEL_RE = /[A-Z]/g;

const LOWER_VENDOR_PREFIX_RE = /^(?:webkit|moz|ms)[A-Z]/;
const UPPER_VENDOR_PREFIX_RE = /^(?:Webkit|Moz|Ms|O)[A-Z]/;
const INVALID_STYLE_PROP_NAME_RE = /[:;\s]/;

function isValidStylePropName(name: string): boolean {
  if (name.length === 0 || INVALID_STYLE_PROP_NAME_RE.test(name)) {
    return false;
  }
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return false;
    }
  }
  return true;
}

function normalizeStylePropName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('--') ? trimmed : trimmed.toLowerCase();
}

function camelToKebab(name: string): string {
  if (name === 'cssFloat') return 'float';
  if (name.startsWith('--')) return name;
  const converted = name.replace(CAMEL_RE, (ch) => `-${ch.toLowerCase()}`);
  if (UPPER_VENDOR_PREFIX_RE.test(name)) {
    return converted;
  }
  return LOWER_VENDOR_PREFIX_RE.test(name) ? `-${converted}` : converted;
}

function kebabToCamel(name: string): string {
  if (name === 'float') return 'cssFloat';
  return name.replace(KEBAB_RE, (_, ch: string) => ch.toUpperCase());
}

function stylePropTwin(camelKey: string): string | undefined {
  if (camelKey === 'cssFloat') return 'float';
  if (/^(?:Webkit|Moz|Ms)[A-Z]/.test(camelKey)) {
    return camelKey[0]!.toLowerCase() + camelKey.slice(1);
  }
  return undefined;
}

function splitCssDeclarations(cssText: string): string[] {
  const result: string[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;

  for (let i = 0; i < cssText.length; i++) {
    const ch = cssText[i]!;
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < cssText.length) {
        current += cssText[++i]!;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '/' && cssText[i + 1] === '*') {
      const commentEnd = cssText.indexOf('*/', i + 2);
      if (commentEnd === -1) {
        break;
      }
      current += ' ';
      i = commentEnd + 1;
    } else if (ch === '(') {
      parenDepth++;
      current += ch;
    } else if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      current += ch;
    } else if (ch === ';' && parenDepth === 0) {
      if (current.trim()) result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

function isSafeOwnStyleKey(key: string): boolean {
  return !key.startsWith('_') && !(key in SsrStyleDeclaration.prototype) && !(key in Object.prototype);
}

function extractImportantPriority(rawValue: string): { value: string; priority: string } {
  let quote: string | null = null;
  let parenDepth = 0;
  let lastBangOutside = -1;

  for (let i = 0; i < rawValue.length; i++) {
    const ch = rawValue[i]!;
    if (quote) {
      if (ch === '\\' && i + 1 < rawValue.length) {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
    } else if (ch === '!' && parenDepth === 0) {
      lastBangOutside = i;
    }
  }

  if (lastBangOutside !== -1) {
    const tail = rawValue.slice(lastBangOutside + 1).trim();
    if (tail.toLowerCase() === 'important') {
      return {
        value: rawValue.slice(0, lastBangOutside).trim(),
        priority: 'important',
      };
    }
  }

  return { value: rawValue, priority: '' };
}

interface PriorityEntry {
  value: string;
  priority: 'important';
}

const CUSTOM_PROPS = Symbol('ssr.style.customProps');
const PROP_PRIORITIES = Symbol('ssr.style.priorities');

/**
 * Lightweight CSSStyleDeclaration implementation for SSR with zero per-element Proxy.
 * Supports both direct camelCase property assignments (`style.backgroundColor = 'red'`)
 * and `setProperty`/`removeProperty`/`getPropertyValue`/`getPropertyPriority` (including `--*` custom properties).
 */
export class SsrStyleDeclaration {
  [key: string]: unknown;
  private [CUSTOM_PROPS]: Map<string, string>;
  private [PROP_PRIORITIES]: Map<string, PriorityEntry>;

  constructor() {
    this[CUSTOM_PROPS] = new Map<string, string>();
    this[PROP_PRIORITIES] = new Map<string, PriorityEntry>();
    Object.defineProperty(this, CUSTOM_PROPS, {
      enumerable: false,
      writable: false,
      configurable: false,
    });
    Object.defineProperty(this, PROP_PRIORITIES, {
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }

  public get cssText(): string {
    return this.toCssText();
  }

  public set cssText(value: string) {
    for (const key of Object.keys(this)) {
      delete this[key];
    }
    this[CUSTOM_PROPS].clear();
    this[PROP_PRIORITIES].clear();
    if (!value) return;

    for (const declaration of splitCssDeclarations(value)) {
      const colonIndex = declaration.indexOf(':');
      if (colonIndex === -1) continue;
      const name = declaration.slice(0, colonIndex).trim();
      const propValue = declaration.slice(colonIndex + 1).trim();
      if (name && propValue) {
        const extracted = extractImportantPriority(propValue);
        if (extracted.value) {
          this.setProperty(name, extracted.value, extracted.priority);
        }
      }
    }
  }

  public setProperty(name: string, value: string | null | undefined, priority?: string): void {
    const normalized = normalizeStylePropName(name);
    if (!normalized || !isValidStylePropName(normalized)) return;
    if (value == null || value === '') {
      this.removeProperty(normalized);
      return;
    }
    const stringValue = String(value);
    if (typeof priority === 'string' && priority.toLowerCase() === 'important') {
      this[PROP_PRIORITIES].set(normalized, { value: stringValue, priority: 'important' });
    } else {
      this[PROP_PRIORITIES].delete(normalized);
    }
    if (!normalized.startsWith('--') && SIMPLE_KEBAB_RE.test(normalized)) {
      const camelKey = kebabToCamel(normalized);
      if (isSafeOwnStyleKey(camelKey)) {
        this[CUSTOM_PROPS].delete(normalized);
        const twin = stylePropTwin(camelKey);
        if (twin && isSafeOwnStyleKey(twin)) {
          delete this[twin];
        }
        this[camelKey] = stringValue;
        return;
      }
    }
    this[CUSTOM_PROPS].set(normalized, stringValue);
  }

  public removeProperty(name: string): string {
    const normalized = normalizeStylePropName(name);
    if (!normalized) return '';
    const previous = this.getPropertyValue(normalized);
    this[CUSTOM_PROPS].delete(normalized);
    this[PROP_PRIORITIES].delete(normalized);
    if (!normalized.startsWith('--') && SIMPLE_KEBAB_RE.test(normalized)) {
      const camelKey = kebabToCamel(normalized);
      if (isSafeOwnStyleKey(camelKey)) {
        delete this[camelKey];
        const twin = stylePropTwin(camelKey);
        if (twin && isSafeOwnStyleKey(twin)) {
          delete this[twin];
        }
      }
    }
    return previous;
  }

  public getPropertyPriority(name: string): string {
    const normalized = normalizeStylePropName(name);
    if (!normalized) return '';
    const entry = this[PROP_PRIORITIES].get(normalized);
    if (!entry) return '';
    const currentValue = this.getPropertyValue(normalized);
    if (!currentValue || currentValue !== entry.value) {
      this[PROP_PRIORITIES].delete(normalized);
      return '';
    }
    return entry.priority;
  }

  private getOwnStyleValue(camelKey: string): string | undefined {
    const camelRaw = this[camelKey];
    const hasCamel = camelRaw != null && camelRaw !== '' && typeof camelRaw !== 'function';
    const twin = stylePropTwin(camelKey);
    const twinSafe = twin !== undefined && isSafeOwnStyleKey(twin);
    const twinRaw = twinSafe ? this[twin] : undefined;
    const hasTwin = twinSafe && twinRaw != null && twinRaw !== '' && typeof twinRaw !== 'function';

    if (hasCamel && hasTwin && twin !== undefined) {
      const keys = Object.keys(this);
      const camelIdx = keys.indexOf(camelKey);
      const twinIdx = keys.indexOf(twin);
      return String(twinIdx > camelIdx ? twinRaw : camelRaw);
    }
    if (hasCamel) return String(camelRaw);
    if (hasTwin) return String(twinRaw);
    return undefined;
  }

  public getPropertyValue(name: string): string {
    const normalized = normalizeStylePropName(name);
    if (!normalized) return '';
    const custom = this[CUSTOM_PROPS].get(normalized);
    if (custom !== undefined) return custom;
    if (!normalized.startsWith('--') && SIMPLE_KEBAB_RE.test(normalized)) {
      const camelKey = kebabToCamel(normalized);
      if (isSafeOwnStyleKey(camelKey)) {
        const ownValue = this.getOwnStyleValue(camelKey);
        if (ownValue !== undefined) return ownValue;
      }
    }
    return '';
  }

  public toCssText(): string {
    const merged = new Map<string, string>();
    for (const key of Object.keys(this)) {
      if (key.startsWith('_')) continue;
      const value = this[key];
      if (value == null || value === '' || typeof value === 'function') continue;
      merged.set(camelToKebab(key), String(value));
    }
    for (const [key, value] of this[CUSTOM_PROPS]) {
      if (value !== '' && isValidStylePropName(key)) {
        merged.set(key, value);
      }
    }
    if (merged.size === 0) return '';
    const parts: string[] = [];
    for (const [key, value] of merged) {
      const entry = this[PROP_PRIORITIES].get(key);
      if (entry && entry.value === value) {
        parts.push(`${key}: ${value} !${entry.priority}`);
      } else {
        if (entry) this[PROP_PRIORITIES].delete(key);
        parts.push(`${key}: ${value}`);
      }
    }
    return parts.join('; ');
  }
}
