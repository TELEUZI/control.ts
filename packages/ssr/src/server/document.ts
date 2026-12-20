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
  return `<script${nonceAttr}>(function(){var q=window.__CONTROL_EVENT_QUEUE__=[];function h(e){if(!e.target||!e.target.closest)return;if(!e.target.closest("[data-ch]"))return;q.push(e);if(e.type==="submit")e.preventDefault();}var ev=${serializedEvents};for(var i=0;i<ev.length;i++)document.addEventListener(ev[i],h,true);window.__CONTROL_EVENT_REPLAY__={queue:q,stop:function(){for(var j=0;j<ev.length;j++)document.removeEventListener(ev[j],h,true);}};})();</script>`;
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

function findOpeningTag(input: string, tagName: string): OpeningTagMatch | null {
  const target = `<${tagName.toLowerCase()}`;
  const lower = input.toLowerCase();
  let searchFrom = 0;

  while (searchFrom < input.length) {
    const start = lower.indexOf(target, searchFrom);
    if (start === -1) return null;

    const afterName = start + target.length;
    if (afterName >= input.length) return null;

    const nextCh = input[afterName]!;
    if (!isAsciiWhitespace(nextCh) && nextCh !== '>' && nextCh !== '/') {
      searchFrom = afterName;
      continue;
    }

    let quote: string | null = null;
    for (let i = afterName; i < input.length; i++) {
      const ch = input[i]!;
      if (quote) {
        if (ch === quote) {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        return {
          start,
          end: i + 1,
          rawAttrs: input.slice(afterName, i),
        };
      }
    }

    return null;
  }

  return null;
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

function findLastMatchIndex(input: string, pattern: RegExp): number {
  let lastIndex = -1;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    lastIndex = match.index;
  }
  return lastIndex;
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
  if (options.lang !== undefined && !('lang' in htmlAttrUpdates)) {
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
  const headIdx = template.indexOf(headMarker);
  if (headIdx !== -1) {
    patches.push({ start: headIdx, end: headIdx + headMarker.length, replacement: headHtml });
  } else if (headHtml) {
    const headCloseMatch = /<\/head>/i.exec(template);
    if (headCloseMatch) {
      patches.push({ start: headCloseMatch.index, end: headCloseMatch.index, replacement: `${headHtml}\n` });
    } else {
      throw new Error('Custom template has no "<!--ssr-head-->" placeholder or "</head>" tag to inject head content.');
    }
  }

  const outletMarker = '<!--ssr-outlet-->';
  const outletIdx = template.indexOf(outletMarker);
  if (outletIdx !== -1) {
    patches.push({ start: outletIdx, end: outletIdx + outletMarker.length, replacement: options.html });
  } else if (isCustomTemplate) {
    throw new Error('Custom template is missing required "<!--ssr-outlet-->" placeholder.');
  }

  const bodyFallbackParts: string[] = [];
  const dataMarker = '<!--ssr-data-->';
  const dataIdx = template.indexOf(dataMarker);
  if (dataIdx !== -1) {
    patches.push({ start: dataIdx, end: dataIdx + dataMarker.length, replacement: dataHtml });
  } else if (dataHtml) {
    bodyFallbackParts.push(dataHtml);
  }

  const scriptsMarker = '<!--ssr-scripts-->';
  const scriptsIdx = template.indexOf(scriptsMarker);
  if (scriptsIdx !== -1) {
    patches.push({ start: scriptsIdx, end: scriptsIdx + scriptsMarker.length, replacement: scriptsHtml });
  } else if (scriptsHtml) {
    bodyFallbackParts.push(scriptsHtml);
  }

  if (bodyFallbackParts.length > 0) {
    const bodyCloseIdx = findLastMatchIndex(template, /<\/body>/gi);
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
