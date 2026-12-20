const HTML_ESCAPE_RE = /[&<>]/g;
const ATTR_ESCAPE_RE = /[&<>"']/g;
const SCRIPT_JSON_ESCAPE_RE = /[<>&\u2028\u2029]/g;
const INVALID_ATTR_NAME_CHAR_RE = /[<\s"'>/=]/;
const HTML_TAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/;
const SVG_TAG_NAME_RE = /^[a-zA-Z][a-zA-Z0-9:-]*$/;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

const ATTR_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const SCRIPT_JSON_ESCAPES: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** Escape HTML text content (`&`, `<`, `>`). */
export function escapeHtml(value: string): string {
  return value.replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/** Escape HTML attribute values (`&`, `<`, `>`, `"`, `'`). */
export function escapeAttr(value: string): string {
  return value.replace(ATTR_ESCAPE_RE, (ch) => ATTR_ESCAPES[ch] ?? ch);
}

/**
 * Neutralize sequences that can break out of an HTML comment (`<!-- ... -->`).
 */
export function escapeComment(value: string): string {
  return value
    .replace(/-{2,}/g, (dashes) => dashes.split('').join(' '))
    .replace(/^>/, ' >')
    .replace(/^->/, ' ->')
    .replace(/<!-$/, '<!- ')
    .replace(/-$/, '- ');
}

/**
 * Escape a serialized JSON string so it is safe to embed inside
 * `<script type="application/json">...</script>`.
 */
export function escapeScriptJson(value: string): string {
  return value.replace(SCRIPT_JSON_ESCAPE_RE, (ch) => SCRIPT_JSON_ESCAPES[ch] ?? ch);
}

/**
 * Safely escape raw text content inside `<script>` or `<style>` elements
 * without breaking valid script/style syntax.
 */
export function escapeRawText(content: string, tag: string): string {
  const lower = tag.toLowerCase();
  if (lower === 'script') {
    return content.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3c!--');
  }
  if (lower === 'style') {
    return content.replace(/<\/(style)/gi, '<\\/$1').replace(/<!--/g, '\\3c !--');
  }
  return escapeHtml(content);
}

/** Return `true` if `name` is a syntactically valid HTML/SVG attribute name. */
export function isValidAttrName(name: string): boolean {
  if (name.length === 0 || INVALID_ATTR_NAME_CHAR_RE.test(name)) {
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

/** Return `true` if `tag` is a syntactically valid HTML or SVG element tag name. */
export function isValidTagName(tag: string, namespace: 'html' | 'svg' = 'html'): boolean {
  return namespace === 'svg' ? SVG_TAG_NAME_RE.test(tag) : HTML_TAG_NAME_RE.test(tag);
}
