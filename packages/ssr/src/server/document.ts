import { escapeAttr, escapeHtml, escapeRawText, escapeScriptJson, isValidAttrName } from '../shared/escape';
import type { DataSerializer, HeadConfig, HeadTagAttrValue, RenderDocumentOptions } from '../shared/types';

const DEFAULT_DATA_ID = '__CONTROL_SSR_DATA__';

const ALLOWED_HEAD_TAGS = new Set(['meta', 'link', 'script', 'style']);
const VOID_HEAD_TAGS = new Set(['meta', 'link']);

function renderHeadAttrs(attrs?: Record<string, HeadTagAttrValue>): string {
  if (!attrs) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(attrs)) {
    if (!isValidAttrName(key)) continue;
    if (value === undefined || value === null || value === false) continue;
    if (value === true) {
      parts.push(` ${key}`);
    } else {
      parts.push(` ${key}="${escapeAttr(String(value))}"`);
    }
  }
  return parts.join('');
}

function renderHeadTag(tag: string, attrs?: Record<string, HeadTagAttrValue>, content?: string): string {
  const normalizedTag = tag.toLowerCase();
  if (!ALLOWED_HEAD_TAGS.has(normalizedTag)) {
    throw new Error(`Invalid head tag: ${JSON.stringify(tag)}`);
  }
  const renderedAttrs = renderHeadAttrs(attrs);
  if (VOID_HEAD_TAGS.has(normalizedTag)) {
    return `<${normalizedTag}${renderedAttrs}>`;
  }
  const safeContent = content === undefined ? '' : escapeRawText(content, normalizedTag);
  return `<${normalizedTag}${renderedAttrs}>${safeContent}</${normalizedTag}>`;
}

/**
 * Safely render `<title>`, `<meta>`, `<link>`, `<style>`, and `<script>` tags
 * for injection into `<head>`.
 */
export function renderHead(head?: HeadConfig): string {
  if (!head) return '';
  const parts: string[] = [];

  if (head.title !== undefined) {
    parts.push(`<title>${escapeHtml(head.title)}</title>`);
  }
  if (head.meta) {
    for (const attrs of head.meta) {
      parts.push(renderHeadTag('meta', attrs));
    }
  }
  if (head.links) {
    for (const attrs of head.links) {
      parts.push(renderHeadTag('link', attrs));
    }
  }
  if (head.styles) {
    for (const style of head.styles) {
      parts.push(renderHeadTag('style', style.attrs, style.content));
    }
  }
  if (head.scripts) {
    for (const script of head.scripts) {
      parts.push(renderHeadTag('script', script.attrs, script.content));
    }
  }
  if (head.tags) {
    for (const tag of head.tags) {
      parts.push(renderHeadTag(tag.tag, tag.attrs, tag.content));
    }
  }

  return parts.join('\n');
}

/**
 * Serialize SSR payload data into a CSP-safe `<script type="application/json">` tag.
 */
export function serializeSsrData(payload: unknown, options: { id?: string; serializer?: DataSerializer } = {}): string {
  const id = options.id ?? DEFAULT_DATA_ID;
  const raw = (options.serializer ? options.serializer.stringify(payload) : JSON.stringify(payload)) ?? 'null';
  const safe = escapeScriptJson(raw);
  return `<script id="${escapeAttr(id)}" type="application/json">${safe}</script>`;
}

/**
 * Emit a compact inline script that queues user interactions on `[data-ch]`
 * elements into `window.__CONTROL_EVENT_QUEUE__` and exposes a cleanup handle
 * on `window.__CONTROL_EVENT_REPLAY__` until client hydration attaches listeners.
 */
export function renderEventReplayScript(events: readonly string[], options: { nonce?: string } = {}): string {
  if (events.length === 0) return '';
  const serializedEvents = escapeScriptJson(JSON.stringify(events));
  const nonceAttr = options.nonce ? ` nonce="${escapeAttr(options.nonce)}"` : '';
  return [
    `<script${nonceAttr}>(function(){var q=window.__CONTROL_EVENT_QUEUE__=[],ev=${serializedEvents},`,
    'r=window.__CONTROL_EVENT_REPLAY__={queue:q,paused:false,stop:function(){for(var j=0;j<ev.length;j++)document.removeEventListener(ev[j],h,true);}};',
    'function h(e){if(r.paused||!e.target||!e.target.closest)return;',
    'var t=e.target,el=t.closest("[data-ch]");if(!el)return;',
    'var isl=t.closest("[data-control-island]");if(isl&&!isl.contains(el))return;',
    'if(e.type==="click"){if(t.type==="checkbox")e.__ck=t.checked;',
    'var lb=t.closest("label"),sb=t.closest("button,input")||(lb&&lb.control),f=sb&&sb.form;',
    'if(f&&!f.noValidate&&!sb.formNoValidate&&(sb.type==="submit"||sb.type==="image")&&',
    // Reading ValidityState avoids the extra invalid events caused by checkValidity().
    'Array.prototype.some.call(f.elements,function(c){return c.willValidate&&c.validity&&!c.validity.valid;}))e.__ns=1;}',
    'q.push(e);if(e.type==="submit")e.preventDefault();}',
    'for(var i=0;i<ev.length;i++)document.addEventListener(ev[i],h,true);})();</script>',
  ].join('');
}

function defaultTemplate(lang: string): string {
  return `<!DOCTYPE html>
<html lang="${escapeAttr(lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <!--ssr-head-->
  </head>
  <body>
    <div id="app"><!--ssr-outlet--></div>
    <!--ssr-data-->
    <!--ssr-scripts-->
  </body>
</html>`;
}

interface TemplatePatch {
  start: number;
  end: number;
  replacement: string;
}

interface OpeningTagMatch {
  start: number;
  end: number;
  rawAttrs: string;
}

interface ParsedAttr {
  name: string;
  raw: string;
}

function isAsciiWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function toAsciiLowerChar(code: number): number {
  return code >= 0x41 && code <= 0x5a ? code + 0x20 : code;
}

function matchesTagNameAt(input: string, index: number, lowerTag: string): boolean {
  if (index + lowerTag.length > input.length) return false;
  for (let i = 0; i < lowerTag.length; i++) {
    if (toAsciiLowerChar(input.charCodeAt(index + i)) !== lowerTag.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function isTagDelimiter(ch: string | undefined): boolean {
  return ch !== undefined && (isAsciiWhitespace(ch) || ch === '>' || ch === '/');
}

function findOpeningTagEnd(input: string, afterName: number): number {
  let quote: string | null = null;
  let afterEquals = false;
  for (let i = afterName; i < input.length; i++) {
    const ch = input[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (afterEquals && (ch === '"' || ch === "'")) {
      quote = ch;
      afterEquals = false;
    } else if (ch === '>') {
      return i;
    } else if (ch === '=') {
      afterEquals = true;
    } else if (!isAsciiWhitespace(ch)) {
      afterEquals = false;
    }
  }
  return -1;
}

function findRawTextBlockEnd(input: string, start: number, lowerTag: string): number {
  const len = input.length;
  let i = start;
  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) return len;
    if (input[lt + 1] === '/' && matchesTagNameAt(input, lt + 2, lowerTag)) {
      const afterName = lt + 2 + lowerTag.length;
      if (afterName < len && isTagDelimiter(input[afterName])) {
        const gt = findOpeningTagEnd(input, afterName);
        return gt === -1 ? len : gt + 1;
      }
    }
    i = lt + 1;
  }
  return len;
}

const headMarker = '<!--ssr-head-->';
const outletMarker = '<!--ssr-outlet-->';
const dataMarker = '<!--ssr-data-->';
const scriptsMarker = '<!--ssr-scripts-->';
const markers = [headMarker, outletMarker, dataMarker, scriptsMarker];
const rawTextTags = new Set(['script', 'style', 'textarea', 'title', 'iframe', 'xmp', 'noembed', 'noframes']);

// Collect offsets only from the original template. All patch types share the
// same comment, attribute, raw text and foreign content boundaries.
function scanTemplate(input: string) {
  const placeholders = new Map<string, number>();
  let html: OpeningTagMatch | undefined;
  let body: OpeningTagMatch | undefined;
  let headClose = -1;
  let bodyClose = -1;
  const foreign: string[] = [];
  let i = 0;
  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt === -1) break;
    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      if (end === -1) break;
      for (const marker of markers) {
        if (!placeholders.has(marker) && input.startsWith(marker, lt)) placeholders.set(marker, lt);
      }
      i = end + 3;
      continue;
    }
    const inForeign = foreign.length > 0 && foreign.at(-1) !== 'foreignobject';
    if (inForeign && input.startsWith('<![CDATA[', lt)) {
      const end = input.indexOf(']]>', lt + 9);
      if (end === -1) break;
      i = end + 3;
      continue;
    }
    const closing = input[lt + 1] === '/';
    const start = lt + (closing ? 2 : 1);
    const first = toAsciiLowerChar(input.charCodeAt(start));
    if (!(first >= 0x61 && first <= 0x7a)) {
      i = lt + 1;
      continue;
    }
    let afterName = start + 1;
    while (afterName < input.length && !isTagDelimiter(input[afterName])) afterName++;
    const end = findOpeningTagEnd(input, afterName);
    if (end === -1) break;
    i = end + 1;
    const name = input.slice(start, afterName).toLowerCase();
    if (closing) {
      if (foreign.at(-1) === name) foreign.pop();
      else if (name === 'head' && headClose === -1) headClose = lt;
      else if (name === 'body') bodyClose = lt;
      continue;
    }
    if (name === 'html' || name === 'body') {
      const match = { start: lt, end: i, rawAttrs: input.slice(afterName, end) };
      if (name === 'html') html ??= match;
      else body ??= match;
    } else if (name === 'svg' || name === 'math' || (inForeign && name === 'foreignobject')) {
      if (input[end - 1] !== '/') foreign.push(name);
    } else if (rawTextTags.has(name) && !(inForeign && input[end - 1] === '/')) {
      i = findRawTextBlockEnd(input, i, name);
    }
  }
  return { html, body, headClose, bodyClose, placeholders };
}

function parseOpeningTagAttrs(rawAttrs: string): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  let i = 0;
  const len = rawAttrs.length;

  while (i < len) {
    while (i < len && (isAsciiWhitespace(rawAttrs[i]!) || rawAttrs[i] === '/')) {
      i++;
    }
    if (i >= len) break;

    const attrStart = i;
    while (i < len && !isAsciiWhitespace(rawAttrs[i]!) && rawAttrs[i] !== '=' && rawAttrs[i] !== '/') {
      i++;
    }
    const nameEnd = i;
    if (nameEnd === attrStart) {
      i++;
      continue;
    }

    const name = rawAttrs.slice(attrStart, nameEnd).toLowerCase();
    while (i < len && isAsciiWhitespace(rawAttrs[i]!)) {
      i++;
    }

    if (i < len && rawAttrs[i] === '=') {
      i++;
      while (i < len && isAsciiWhitespace(rawAttrs[i]!)) {
        i++;
      }
      if (i < len && (rawAttrs[i] === '"' || rawAttrs[i] === "'")) {
        const quote = rawAttrs[i]!;
        i++;
        while (i < len && rawAttrs[i] !== quote) {
          i++;
        }
        if (i < len) i++;
      } else {
        while (i < len && !isAsciiWhitespace(rawAttrs[i]!)) {
          i++;
        }
      }
      attrs.push({ name, raw: rawAttrs.slice(attrStart, i) });
    } else {
      i = nameEnd;
      attrs.push({ name, raw: rawAttrs.slice(attrStart, nameEnd) });
    }
  }

  return attrs;
}

function mergeOpeningTagAttrs(tagName: string, rawAttrs: string, updates: Record<string, HeadTagAttrValue>): string {
  let attrs = parseOpeningTagAttrs(rawAttrs);
  for (const [key, value] of Object.entries(updates)) {
    if (!isValidAttrName(key)) continue;
    const lowerKey = key.toLowerCase();
    attrs = attrs.filter((entry) => entry.name !== lowerKey);
    if (value === undefined || value === null || value === false) continue;
    if (value === true) {
      attrs.push({ name: lowerKey, raw: key });
    } else {
      attrs.push({ name: lowerKey, raw: `${key}="${escapeAttr(String(value))}"` });
    }
  }
  if (attrs.length === 0) return `<${tagName}>`;
  return `<${tagName} ${attrs.map((entry) => entry.raw).join(' ')}>`;
}

/**
 * Inject rendered HTML, head tags, serialized SSR payload, and optional event replay
 * script into a document template in a single pass over the original template so
 * injected content is never re-scanned and `$&` / `$$` are never interpreted.
 */
export function renderDocument(options: RenderDocumentOptions): string {
  const isCustomTemplate = options.template !== undefined;
  const lang = options.lang ?? 'en';
  const template = options.template ?? defaultTemplate(lang);

  const headParts: string[] = [];
  if (options.head) {
    const renderedHead = renderHead(options.head);
    if (renderedHead) headParts.push(renderedHead);
  }
  if (options.styles) {
    for (const href of options.styles) {
      headParts.push(`<link rel="stylesheet" href="${escapeAttr(href)}">`);
    }
  }
  const headHtml = headParts.join('\n');

  const dataHtml =
    options.data !== undefined
      ? serializeSsrData(options.data, { id: options.dataId, serializer: options.serializer })
      : '';

  const scriptParts: string[] = [];
  if (options.eventReplay && options.eventReplay.length > 0) {
    scriptParts.push(renderEventReplayScript(options.eventReplay));
  }
  if (options.scripts) {
    for (const src of options.scripts) {
      scriptParts.push(`<script type="module" src="${escapeAttr(src)}"></script>`);
    }
  }
  const scriptsHtml = scriptParts.join('\n');

  const index = scanTemplate(template);
  const patches: TemplatePatch[] = [];

  const htmlAttrUpdates: Record<string, HeadTagAttrValue> = { ...options.head?.htmlAttrs };
  const hasExplicitLang = Object.entries(htmlAttrUpdates).some(
    ([key, value]) => key.toLowerCase() === 'lang' && value !== undefined,
  );
  if (options.lang !== undefined && !hasExplicitLang) {
    htmlAttrUpdates.lang = options.lang;
  }
  if (Object.keys(htmlAttrUpdates).length > 0) {
    const htmlOpenMatch = index.html;
    if (htmlOpenMatch) {
      patches.push({
        start: htmlOpenMatch.start,
        end: htmlOpenMatch.end,
        replacement: mergeOpeningTagAttrs('html', htmlOpenMatch.rawAttrs, htmlAttrUpdates),
      });
    }
  }

  if (options.head?.bodyAttrs && Object.keys(options.head.bodyAttrs).length > 0) {
    const bodyOpenMatch = index.body;
    if (bodyOpenMatch) {
      patches.push({
        start: bodyOpenMatch.start,
        end: bodyOpenMatch.end,
        replacement: mergeOpeningTagAttrs('body', bodyOpenMatch.rawAttrs, options.head.bodyAttrs),
      });
    }
  }

  const headIdx = index.placeholders.get(headMarker) ?? -1;
  if (headIdx !== -1) {
    patches.push({ start: headIdx, end: headIdx + headMarker.length, replacement: headHtml });
  } else if (headHtml) {
    const headCloseIdx = index.headClose;
    if (headCloseIdx !== -1) {
      patches.push({ start: headCloseIdx, end: headCloseIdx, replacement: `${headHtml}\n` });
    } else {
      throw new Error('Custom template has no "<!--ssr-head-->" placeholder or "</head>" tag to inject head content.');
    }
  }

  const outletIdx = index.placeholders.get(outletMarker) ?? -1;
  if (outletIdx !== -1) {
    patches.push({ start: outletIdx, end: outletIdx + outletMarker.length, replacement: options.html });
  } else if (isCustomTemplate) {
    throw new Error('Custom template is missing required "<!--ssr-outlet-->" placeholder.');
  }

  const bodyFallbackParts: string[] = [];
  const dataIdx = index.placeholders.get(dataMarker) ?? -1;
  if (dataIdx !== -1) {
    patches.push({ start: dataIdx, end: dataIdx + dataMarker.length, replacement: dataHtml });
  } else if (dataHtml) {
    bodyFallbackParts.push(dataHtml);
  }

  const scriptsIdx = index.placeholders.get(scriptsMarker) ?? -1;
  if (scriptsIdx !== -1) {
    patches.push({ start: scriptsIdx, end: scriptsIdx + scriptsMarker.length, replacement: scriptsHtml });
  } else if (scriptsHtml) {
    bodyFallbackParts.push(scriptsHtml);
  }

  if (bodyFallbackParts.length > 0) {
    const bodyCloseIdx = index.bodyClose;
    if (bodyCloseIdx !== -1) {
      patches.push({
        start: bodyCloseIdx,
        end: bodyCloseIdx,
        replacement: `${bodyFallbackParts.join('\n')}\n`,
      });
    } else {
      const missing: string[] = [];
      if (dataIdx === -1 && dataHtml) missing.push('<!--ssr-data-->');
      if (scriptsIdx === -1 && scriptsHtml) missing.push('<!--ssr-scripts-->');
      throw new Error(
        `Custom template has no ${missing.map((m) => `"${m}"`).join(' or ')} placeholder or "</body>" tag to inject content.`,
      );
    }
  }

  patches.sort((a, b) => a.start - b.start);
  let output = '';
  let cursor = 0;
  for (const patch of patches) {
    if (patch.start < cursor) continue;
    output += template.slice(cursor, patch.start) + patch.replacement;
    cursor = patch.end;
  }
  output += template.slice(cursor);
  return output;
}
