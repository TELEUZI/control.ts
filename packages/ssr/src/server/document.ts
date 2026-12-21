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
  return `<script${nonceAttr}>(function(){var q=window.__CONTROL_EVENT_QUEUE__=[],ev=${serializedEvents},r=window.__CONTROL_EVENT_REPLAY__={queue:q,paused:false,stop:function(){for(var j=0;j<ev.length;j++)document.removeEventListener(ev[j],h,true);}};function h(e){if(r.paused||!e.target||!e.target.closest)return;var t=e.target,el=t.closest("[data-ch]");if(!el)return;var isl=t.closest("[data-control-island]");if(isl&&!isl.contains(el))return;if(e.type==="click"){if(t.type==="checkbox")e.__ck=t.checked;var lb=t.closest("label"),sb=t.closest("button,input")||(lb&&lb.control),f=sb&&sb.form;if(f&&!f.noValidate&&!sb.formNoValidate&&(sb.type==="submit"||sb.type==="image")&&f.checkValidity&&!f.checkValidity())e.__ns=1;}q.push(e);if(e.type==="submit")e.preventDefault();}for(var i=0;i<ev.length;i++)document.addEventListener(ev[i],h,true);})();</script>`;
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
        const gt = input.indexOf('>', afterName);
        return gt === -1 ? len : gt + 1;
      }
    }
    i = lt + 1;
  }
  return len;
}

function isForeignTag(input: string, nameStart: number, len: number): boolean {
  for (const tag of ['svg', 'math'] as const) {
    if (matchesTagNameAt(input, nameStart, tag)) {
      const after = nameStart + tag.length;
      if (after < len && isTagDelimiter(input[after])) return true;
    }
  }
  return false;
}

function skipIgnoredBlock(input: string, lt: number, target: string, inForeign: boolean): number {
  const len = input.length;
  if (input.startsWith('<!--', lt)) {
    const commentEnd = input.indexOf('-->', lt + 4);
    return commentEnd === -1 ? len : commentEnd + 3;
  }
  for (const rawTag of ['script', 'style', 'textarea', 'title'] as const) {
    if (target !== rawTag && matchesTagNameAt(input, lt + 1, rawTag)) {
      const afterName = lt + 1 + rawTag.length;
      if (afterName < len && isTagDelimiter(input[afterName])) {
        const openEnd = findOpeningTagEnd(input, afterName);
        if (openEnd === -1) return len;
        if (inForeign && input[openEnd - 1] === '/') return openEnd + 1;
        return findRawTextBlockEnd(input, openEnd + 1, rawTag);
      }
    }
  }
  return -1;
}

function isAsciiAlpha(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function skipOpeningTag(input: string, lt: number): number {
  const len = input.length;
  if (lt + 1 >= len || !isAsciiAlpha(input.charCodeAt(lt + 1))) return -1;
  let i = lt + 2;
  while (i < len && !isTagDelimiter(input[i])) i++;
  if (i >= len) return len;
  const openEnd = findOpeningTagEnd(input, i);
  return openEnd === -1 ? len : openEnd + 1;
}

function advanceForeignClose(input: string, lt: number, depth: number): number {
  if (depth > 0 && input[lt + 1] === '/' && isForeignTag(input, lt + 2, input.length)) {
    const closeEnd = input.indexOf('>', lt + 2);
    if (closeEnd !== -1) return closeEnd + 1;
  }
  return -1;
}

function findPlaceholder(input: string, placeholder: string): number {
  const len = input.length;
  let i = 0;
  let foreignDepth = 0;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) return -1;

    if (input.startsWith(placeholder, lt)) {
      return lt;
    }

    const skippedTo = skipIgnoredBlock(input, lt, '', foreignDepth > 0);
    if (skippedTo !== -1) {
      i = skippedTo;
      continue;
    }

    const closeEnd = advanceForeignClose(input, lt, foreignDepth);
    if (closeEnd !== -1) {
      foreignDepth--;
      i = closeEnd;
      continue;
    }

    const tagEnd = skipOpeningTag(input, lt);
    if (tagEnd !== -1) {
      if (isForeignTag(input, lt + 1, len) && input[tagEnd - 2] !== '/') foreignDepth++;
      i = tagEnd;
      continue;
    }

    i = lt + 1;
  }

  return -1;
}

function findOpeningTag(input: string, tagName: string): OpeningTagMatch | null {
  const target = tagName.toLowerCase();
  const len = input.length;
  let i = 0;
  let foreignDepth = 0;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) return null;

    const skippedTo = skipIgnoredBlock(input, lt, target, foreignDepth > 0);
    if (skippedTo !== -1) {
      i = skippedTo;
      continue;
    }

    if (matchesTagNameAt(input, lt + 1, target)) {
      const afterName = lt + 1 + target.length;
      if (afterName >= len) return null;
      if (!isTagDelimiter(input[afterName])) {
        const tagEnd = skipOpeningTag(input, lt);
        if (tagEnd !== -1 && isForeignTag(input, lt + 1, len) && input[tagEnd - 2] !== '/') foreignDepth++;
        i = tagEnd !== -1 ? tagEnd : afterName;
        continue;
      }

      const closeIdx = findOpeningTagEnd(input, afterName);
      if (closeIdx === -1) return null;
      return {
        start: lt,
        end: closeIdx + 1,
        rawAttrs: input.slice(afterName, closeIdx),
      };
    }

    const closeEnd = advanceForeignClose(input, lt, foreignDepth);
    if (closeEnd !== -1) {
      foreignDepth--;
      i = closeEnd;
      continue;
    }

    const tagEnd = skipOpeningTag(input, lt);
    if (tagEnd !== -1) {
      if (isForeignTag(input, lt + 1, len) && input[tagEnd - 2] !== '/') foreignDepth++;
      i = tagEnd;
      continue;
    }

    i = lt + 1;
  }

  return null;
}

function findClosingTag(input: string, tagName: string, options: { last?: boolean } = {}): number {
  const target = tagName.toLowerCase();
  const len = input.length;
  let i = 0;
  let matchIndex = -1;
  let foreignDepth = 0;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) break;

    const skippedTo = skipIgnoredBlock(input, lt, target, foreignDepth > 0);
    if (skippedTo !== -1) {
      i = skippedTo;
      continue;
    }

    if (input[lt + 1] === '/' && matchesTagNameAt(input, lt + 2, target)) {
      const afterName = lt + 2 + target.length;
      if (afterName < len && (isAsciiWhitespace(input[afterName]!) || input[afterName] === '>')) {
        const closeEnd = input.indexOf('>', afterName);
        if (closeEnd !== -1) {
          if (!options.last) return lt;
          matchIndex = lt;
          i = closeEnd + 1;
          continue;
        }
      }
    }

    const closeEnd = advanceForeignClose(input, lt, foreignDepth);
    if (closeEnd !== -1) {
      foreignDepth--;
      i = closeEnd;
      continue;
    }

    const tagEnd = skipOpeningTag(input, lt);
    if (tagEnd !== -1) {
      if (isForeignTag(input, lt + 1, len) && input[tagEnd - 2] !== '/') foreignDepth++;
      i = tagEnd;
      continue;
    }

    i = lt + 1;
  }

  return matchIndex;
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

  const patches: TemplatePatch[] = [];

  const htmlAttrUpdates: Record<string, HeadTagAttrValue> = { ...options.head?.htmlAttrs };
  const hasExplicitLang = Object.entries(htmlAttrUpdates).some(
    ([key, value]) => key.toLowerCase() === 'lang' && value !== undefined,
  );
  if (options.lang !== undefined && !hasExplicitLang) {
    htmlAttrUpdates.lang = options.lang;
  }
  if (Object.keys(htmlAttrUpdates).length > 0) {
    const htmlOpenMatch = findOpeningTag(template, 'html');
    if (htmlOpenMatch) {
      patches.push({
        start: htmlOpenMatch.start,
        end: htmlOpenMatch.end,
        replacement: mergeOpeningTagAttrs('html', htmlOpenMatch.rawAttrs, htmlAttrUpdates),
      });
    }
  }

  if (options.head?.bodyAttrs && Object.keys(options.head.bodyAttrs).length > 0) {
    const bodyOpenMatch = findOpeningTag(template, 'body');
    if (bodyOpenMatch) {
      patches.push({
        start: bodyOpenMatch.start,
        end: bodyOpenMatch.end,
        replacement: mergeOpeningTagAttrs('body', bodyOpenMatch.rawAttrs, options.head.bodyAttrs),
      });
    }
  }

  const headMarker = '<!--ssr-head-->';
  const headIdx = findPlaceholder(template, headMarker);
  if (headIdx !== -1) {
    patches.push({ start: headIdx, end: headIdx + headMarker.length, replacement: headHtml });
  } else if (headHtml) {
    const headCloseIdx = findClosingTag(template, 'head');
    if (headCloseIdx !== -1) {
      patches.push({ start: headCloseIdx, end: headCloseIdx, replacement: `${headHtml}\n` });
    } else {
      throw new Error('Custom template has no "<!--ssr-head-->" placeholder or "</head>" tag to inject head content.');
    }
  }

  const outletMarker = '<!--ssr-outlet-->';
  const outletIdx = findPlaceholder(template, outletMarker);
  if (outletIdx !== -1) {
    patches.push({ start: outletIdx, end: outletIdx + outletMarker.length, replacement: options.html });
  } else if (isCustomTemplate) {
    throw new Error('Custom template is missing required "<!--ssr-outlet-->" placeholder.');
  }

  const bodyFallbackParts: string[] = [];
  const dataMarker = '<!--ssr-data-->';
  const dataIdx = findPlaceholder(template, dataMarker);
  if (dataIdx !== -1) {
    patches.push({ start: dataIdx, end: dataIdx + dataMarker.length, replacement: dataHtml });
  } else if (dataHtml) {
    bodyFallbackParts.push(dataHtml);
  }

  const scriptsMarker = '<!--ssr-scripts-->';
  const scriptsIdx = findPlaceholder(template, scriptsMarker);
  if (scriptsIdx !== -1) {
    patches.push({ start: scriptsIdx, end: scriptsIdx + scriptsMarker.length, replacement: scriptsHtml });
  } else if (scriptsHtml) {
    bodyFallbackParts.push(scriptsHtml);
  }

  if (bodyFallbackParts.length > 0) {
    const bodyCloseIdx = findClosingTag(template, 'body', { last: true });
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
