export type HeadTagAttrValue = string | number | boolean | null | undefined;

export interface HeadTag {
  tag: 'meta' | 'link' | 'script' | 'style';
  attrs?: Record<string, HeadTagAttrValue>;
  content?: string;
}

export interface HeadConfig {
  title?: string;
  htmlAttrs?: Record<string, HeadTagAttrValue>;
  bodyAttrs?: Record<string, HeadTagAttrValue>;
  tags?: HeadTag[];
  meta?: Array<Record<string, HeadTagAttrValue>>;
  links?: Array<Record<string, HeadTagAttrValue>>;
  scripts?: Array<{
    attrs?: Record<string, HeadTagAttrValue>;
    content?: string;
  }>;
  styles?: Array<{
    attrs?: Record<string, HeadTagAttrValue>;
    content?: string;
  }>;
}

export interface DataSerializer {
  stringify(value: unknown): string;
  parse(raw: string): unknown;
}

export interface SsrPayload<T = unknown> {
  v?: 1;
  path: string;
  data?: T;
  head?: HeadConfig;
  status?: number;
}

export type IslandTrigger = 'load' | 'visible' | 'idle' | 'media' | 'interaction';

export type HydrationMismatchKind = 'tag' | 'namespace' | 'text' | 'unexpected-child' | 'unadopted-node';

export interface HydrationMismatch {
  kind: HydrationMismatchKind;
  id: string;
  expected?: string;
  actual?: string;
  boundary?: string;
  node?: Node;
}

export interface RenderToStringOptions {
  /** Emit `data-ch` and `<!--ch:N-->` hydration markers. Defaults to `false`. */
  hydrate?: boolean;
  /** Call `result.destroy()` in `finally` when the returned value is a `Control`. Defaults to `true`. */
  destroy?: boolean;
}

export interface RenderToStringResult {
  html: string;
  nodeCount: number;
}

export interface RenderContext {
  /** Allocate the next automatic instance index for an island name within this render context. */
  nextIslandInstance(name: string): number;
}

export interface RenderIslandOptions {
  /** Hydration trigger strategy emitted in `data-hydrate`. Defaults to `'load'`. */
  hydrate?: IslandTrigger;
  /** Media query emitted in `data-hydrate-media` when `hydrate === 'media'`. */
  media?: string;
  /** Optional explicit instance identifier to disambiguate repeated islands of the same name. */
  instanceId?: string;
  /** Optional per-request context to disambiguate repeated standalone `renderIsland()` calls. */
  context?: RenderContext;
  /** JSON-serializable props emitted in `data-island-props`. */
  props?: Record<string, unknown>;
  /** Wrapper element tag name. Defaults to `'div'`. */
  tag?: keyof HTMLElementTagNameMap;
  /** Optional custom serializer (e.g. `devalue` / `superjson`) for `props`. */
  serializer?: DataSerializer;
  /** Emit `data-ch` and `<!--ch:N-->` hydration markers inside the island. Defaults to `true`. */
  hydrateMarkers?: boolean;
  /** Call `result.destroy()` in `finally` when the returned value is a `Control`. Defaults to `true`. */
  destroy?: boolean;
}

export interface RenderDocumentOptions {
  html: string;
  template?: string;
  head?: HeadConfig;
  lang?: string;
  data?: SsrPayload | unknown;
  dataId?: string;
  serializer?: DataSerializer;
  eventReplay?: string[];
  scripts?: string[];
  styles?: string[];
}
