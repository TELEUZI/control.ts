import { Control } from '@control.ts/control';

import { escapeAttr, isValidTagName } from '../shared/escape';
import type { RenderIslandOptions, RenderToStringOptions, RenderToStringResult } from '../shared/types';
import { runWithSsrDocument, runWithSsrDocumentAsync } from './ambient-dom';
import { HTML_VOID_TAGS, isValidBoundaryScope, SsrDocument, type SsrElement } from './ssr-dom';

type Renderable = Control | HTMLElement | SVGElement | SsrElement;

const ISLAND_RAW_TEXT_TAGS = new Set([
  'script',
  'style',
  'textarea',
  'title',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'plaintext',
]);

function serializeRenderable(result: Renderable): string {
  if (result instanceof Control) {
    return result.node.outerHTML;
  }
  return result.outerHTML;
}

function destroyIfControl(result: Renderable | undefined, shouldDestroy: boolean, hasError: boolean): void {
  if (!shouldDestroy || !(result instanceof Control)) return;
  if (hasError) {
    try {
      result.destroy();
    } catch {
      // Preserve the primary render error over cleanup failures.
    }
    return;
  }
  result.destroy();
}

/**
 * Render a control.ts component or element synchronously into an HTML string
 * inside an isolated `SsrDocument`. Guarantees `result.destroy()` in `finally`
 * unless `options.destroy === false`.
 */
export function renderToString(render: () => Renderable, options: RenderToStringOptions = {}): RenderToStringResult {
  const doc = new SsrDocument({ hydrate: options.hydrate ?? false });
  const shouldDestroy = options.destroy ?? true;

  return runWithSsrDocument(doc, () => {
    let result: Renderable | undefined;
    let hasError = false;
    try {
      result = render();
      return {
        html: serializeRenderable(result),
        nodeCount: doc.nodeCount,
      };
    } catch (error) {
      hasError = true;
      throw error;
    } finally {
      destroyIfControl(result, shouldDestroy, hasError);
    }
  });
}

/**
 * Async equivalent of `renderToString()`. Preserves the request's
 * `AsyncLocalStorage<SsrDocument>` across `await` boundaries and guarantees
 * `result.destroy()` in `finally`.
 */
export async function renderToStringAsync(
  render: () => Promise<Renderable> | Renderable,
  options: RenderToStringOptions = {},
): Promise<RenderToStringResult> {
  const doc = new SsrDocument({ hydrate: options.hydrate ?? false });
  const shouldDestroy = options.destroy ?? true;

  return runWithSsrDocumentAsync(doc, async () => {
    let result: Renderable | undefined;
    let hasError = false;
    try {
      result = await render();
      return {
        html: serializeRenderable(result),
        nodeCount: doc.nodeCount,
      };
    } catch (error) {
      hasError = true;
      throw error;
    } finally {
      destroyIfControl(result, shouldDestroy, hasError);
    }
  });
}

/**
 * Render an interactive island wrapped in `<tag data-control-island="..." data-hydrate="...">`
 * with a scoped hydration boundary (`i:<name>`).
 */
export function renderIsland(
  name: string,
  render: () => Renderable,
  options: RenderIslandOptions = {},
): RenderToStringResult {
  if (typeof name !== 'string' || !isValidBoundaryScope(name)) {
    throw new RangeError(`Invalid island name: ${JSON.stringify(name)}`);
  }

  const trigger = options.hydrate ?? 'load';
  const rawTag = options.tag ?? 'div';
  const tag = rawTag.toLowerCase();
  if (!isValidTagName(tag, 'html') || HTML_VOID_TAGS.has(tag) || ISLAND_RAW_TEXT_TAGS.has(tag)) {
    throw new Error(`Invalid island wrapper tag: ${JSON.stringify(rawTag)}`);
  }

  const hydrateMarkers = options.hydrateMarkers ?? true;
  const shouldDestroy = options.destroy ?? true;

  const doc = new SsrDocument({ hydrate: hydrateMarkers });

  return runWithSsrDocument(doc, () => {
    let result: Renderable | undefined;
    let hasError = false;
    try {
      const innerHtml = doc.runInBoundary(`i:${name}`, () => {
        result = render();
        return serializeRenderable(result);
      });

      const attrs: string[] = [`data-control-island="${escapeAttr(name)}"`, `data-hydrate="${escapeAttr(trigger)}"`];
      if (options.media !== undefined) {
        attrs.push(`data-hydrate-media="${escapeAttr(options.media)}"`);
      }
      if (options.props !== undefined) {
        const serializedProps = options.serializer
          ? options.serializer.stringify(options.props)
          : JSON.stringify(options.props);
        if (serializedProps !== undefined) {
          attrs.push(`data-island-props="${escapeAttr(serializedProps)}"`);
        }
      }

      return {
        html: `<${tag} ${attrs.join(' ')}>${innerHtml}</${tag}>`,
        nodeCount: doc.nodeCount,
      };
    } catch (error) {
      hasError = true;
      throw error;
    } finally {
      destroyIfControl(result, shouldDestroy, hasError);
    }
  });
}
