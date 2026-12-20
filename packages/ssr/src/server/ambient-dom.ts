import { AsyncLocalStorage } from 'node:async_hooks';

import { setServerSsrContextProvider } from '../shared/context';
import { SsrComment, type SsrDocument, SsrElement, SsrHtmlElement, SsrNode, SsrSvgElement, SsrText } from './ssr-dom';

const als = new AsyncLocalStorage<SsrDocument>();
let installed = false;

type DocumentFactoryHost = {
  createElement: (tagName: string, options?: ElementCreationOptions) => HTMLElement;
  createElementNS: (namespaceURI: string | null, qualifiedName: string, options?: ElementCreationOptions) => Element;
  createComment: (data: string) => Comment;
  createTextNode: (data: string) => Text;
};

let wrappedDocument: DocumentFactoryHost | undefined;
let origCreateElement: DocumentFactoryHost['createElement'] | undefined;
let origCreateElementNS: DocumentFactoryHost['createElementNS'] | undefined;
let origCreateComment: DocumentFactoryHost['createComment'] | undefined;
let origCreateTextNode: DocumentFactoryHost['createTextNode'] | undefined;

export function getActiveSsrDocument(): SsrDocument | undefined {
  return als.getStore();
}

function installAmbientGlobal(name: string, ssrCtor: unknown): void {
  const g = globalThis as Record<string, unknown>;
  const desc = Object.getOwnPropertyDescriptor(g, name);
  if (desc && desc.configurable === false) {
    return;
  }

  const original = desc ? g[name] : undefined;
  if (original !== undefined) {
    let currentOriginal: unknown = original;
    Object.defineProperty(g, name, {
      configurable: true,
      enumerable: desc?.enumerable ?? false,
      get() {
        return getActiveSsrDocument() ? ssrCtor : currentOriginal;
      },
      set(val: unknown) {
        currentOriginal = val;
      },
    });
    return;
  }

  Object.defineProperty(g, name, {
    value: ssrCtor,
    configurable: true,
    writable: true,
    enumerable: desc?.enumerable ?? false,
  });
}

function ensureDocumentBridge(): void {
  const g = globalThis as Record<string, unknown>;
  const desc = Object.getOwnPropertyDescriptor(g, 'document');

  if (!desc || desc.configurable) {
    let currentOriginal: unknown = desc ? g.document : undefined;
    Object.defineProperty(g, 'document', {
      configurable: true,
      enumerable: desc?.enumerable ?? true,
      get() {
        return getActiveSsrDocument() ?? currentOriginal;
      },
      set(val: unknown) {
        currentOriginal = val;
      },
    });
    return;
  }

  // Mixed environment (e.g. jsdom) where globalThis.document is non-configurable.
  const host = g.document as DocumentFactoryHost;
  if (wrappedDocument === host) return;

  wrappedDocument = host;
  origCreateElement = host.createElement.bind(host);
  origCreateElementNS = host.createElementNS.bind(host);
  origCreateComment = host.createComment.bind(host);
  origCreateTextNode = host.createTextNode.bind(host);

  host.createElement = (tagName: string, options?: ElementCreationOptions): HTMLElement => {
    const active = getActiveSsrDocument();
    if (active) return active.createElement(tagName) as unknown as HTMLElement;
    return origCreateElement!(tagName, options);
  };

  host.createElementNS = (
    namespaceURI: string | null,
    qualifiedName: string,
    options?: ElementCreationOptions,
  ): Element => {
    const active = getActiveSsrDocument();
    if (active) return active.createElementNS(namespaceURI, qualifiedName) as unknown as Element;
    return origCreateElementNS!(namespaceURI, qualifiedName, options);
  };

  host.createComment = (data: string): Comment => {
    const active = getActiveSsrDocument();
    if (active) return active.createComment(data) as unknown as Comment;
    return origCreateComment!(data);
  };

  host.createTextNode = (data: string): Text => {
    const active = getActiveSsrDocument();
    if (active) return active.createTextNode(data) as unknown as Text;
    return origCreateTextNode!(data);
  };
}

/**
 * Lazily install the ambient SSR DOM globals (NEVER defines `globalThis.window`)
 * and register the `AsyncLocalStorage` context bridge with `@control.ts/ssr`.
 */
export function ensureAmbientSsrDom(): void {
  if (installed) return;

  installAmbientGlobal('Node', SsrNode);
  installAmbientGlobal('Element', SsrElement);
  installAmbientGlobal('HTMLElement', SsrHtmlElement);
  installAmbientGlobal('SVGElement', SsrSvgElement);
  installAmbientGlobal('Comment', SsrComment);
  installAmbientGlobal('Text', SsrText);
  ensureDocumentBridge();

  setServerSsrContextProvider(() => {
    const doc = getActiveSsrDocument();
    if (!doc) return undefined;
    return {
      isServer: true,
      createId: (prefix?: string) => doc.createId(prefix),
      runInBoundary: <T>(scope: string, render: () => T) => doc.runInBoundary(scope, render),
    };
  });

  installed = true;
}

export function runWithSsrDocument<T>(doc: SsrDocument, fn: () => T): T {
  ensureAmbientSsrDom();
  return als.run(doc, fn);
}

export async function runWithSsrDocumentAsync<T>(doc: SsrDocument, fn: () => Promise<T>): Promise<T> {
  ensureAmbientSsrDom();
  return als.run(doc, fn);
}
