import { AsyncLocalStorage } from 'node:async_hooks';

import { getServerSsrContextProvider, setServerSsrContextProvider } from '../shared/context';
import {
  getAmbientRuntimeStore,
  SsrComment,
  type SsrDocument,
  SsrElement,
  SsrHtmlElement,
  SsrNode,
  SsrSvgElement,
  SsrText,
} from './ssr-dom';

type DocumentFactoryHost = {
  createElement: (tagName: string, options?: ElementCreationOptions) => HTMLElement;
  createElementNS: (namespaceURI: string | null, qualifiedName: string, options?: ElementCreationOptions) => Element;
  createComment: (data: string) => Comment;
  createTextNode: (data: string) => Text;
};

const runtimeStore = getAmbientRuntimeStore();
const als = (runtimeStore.als ??= new AsyncLocalStorage<SsrDocument>()) as AsyncLocalStorage<SsrDocument>;
const globalGetters = (runtimeStore.globalGetters ??= new Map<string, () => unknown>());
let localInstalled = false;

export function getActiveSsrDocument(): SsrDocument | undefined {
  return als.getStore();
}

const AMBIENT_GLOBALS = [
  ['Node', SsrNode],
  ['Element', SsrElement],
  ['HTMLElement', SsrHtmlElement],
  ['SVGElement', SsrSvgElement],
  ['Comment', SsrComment],
  ['Text', SsrText],
] as const;

function serverContextProvider() {
  const doc = getActiveSsrDocument();
  if (!doc) return undefined;
  return {
    isServer: true,
    createId: (prefix?: string) => doc.createId(prefix),
    runInBoundary: <T>(scope: string, render: () => T) => doc.runInBoundary(scope, render),
  };
}

function installAmbientGlobal(name: string, ssrCtor: unknown): void {
  const g = globalThis as Record<string, unknown>;
  const desc = Object.getOwnPropertyDescriptor(g, name);
  if (desc && desc.configurable === false) {
    return;
  }

  const installedGetter = globalGetters.get(name);
  if (installedGetter && desc?.get === installedGetter) {
    return;
  }

  const original = desc ? g[name] : undefined;
  let currentOriginal: unknown = original === ssrCtor ? undefined : original;
  const getter = (): unknown => (getActiveSsrDocument() ? ssrCtor : currentOriginal);
  globalGetters.set(name, getter);
  Object.defineProperty(g, name, {
    configurable: true,
    enumerable: desc?.enumerable ?? false,
    get: getter,
    set(val: unknown) {
      currentOriginal = val;
    },
  });
}

function isAmbientGlobalsActive(): boolean {
  const g = globalThis as Record<string, unknown>;
  for (const [name] of AMBIENT_GLOBALS) {
    const desc = Object.getOwnPropertyDescriptor(g, name);
    if (desc && desc.configurable === false) continue;
    const installedGetter = globalGetters.get(name);
    if (!installedGetter || desc?.get !== installedGetter) {
      return false;
    }
  }
  return true;
}

function isDocumentBridgeActive(): boolean {
  const g = globalThis as Record<string, unknown>;
  const desc = Object.getOwnPropertyDescriptor(g, 'document');
  if (!desc || desc.configurable) {
    return Boolean(runtimeStore.documentGetter && desc?.get === runtimeStore.documentGetter);
  }
  return runtimeStore.wrappedDocument === g.document;
}

function ensureDocumentBridge(): void {
  const g = globalThis as Record<string, unknown>;
  const desc = Object.getOwnPropertyDescriptor(g, 'document');

  if (!desc || desc.configurable) {
    if (runtimeStore.documentGetter && desc?.get === runtimeStore.documentGetter) {
      return;
    }

    let currentOriginal: unknown = desc ? g.document : undefined;
    const getter = (): unknown => getActiveSsrDocument() ?? currentOriginal;
    runtimeStore.documentGetter = getter;
    Object.defineProperty(g, 'document', {
      configurable: true,
      enumerable: desc?.enumerable ?? true,
      get: getter,
      set(val: unknown) {
        currentOriginal = val;
      },
    });
    return;
  }

  // Mixed environment (e.g. jsdom) where globalThis.document is non-configurable.
  const host = g.document as DocumentFactoryHost;
  if (runtimeStore.wrappedDocument === host) return;

  runtimeStore.wrappedDocument = host;
  const origCreateElement = host.createElement.bind(host);
  const origCreateElementNS = host.createElementNS.bind(host);
  const origCreateComment = host.createComment.bind(host);
  const origCreateTextNode = host.createTextNode.bind(host);
  runtimeStore.origCreateElement = origCreateElement;
  runtimeStore.origCreateElementNS = origCreateElementNS;
  runtimeStore.origCreateComment = origCreateComment;
  runtimeStore.origCreateTextNode = origCreateTextNode;

  host.createElement = (tagName: string, options?: ElementCreationOptions): HTMLElement => {
    const active = getActiveSsrDocument();
    if (active) return active.createElement(tagName) as unknown as HTMLElement;
    return origCreateElement(tagName, options);
  };

  host.createElementNS = (
    namespaceURI: string | null,
    qualifiedName: string,
    options?: ElementCreationOptions,
  ): Element => {
    const active = getActiveSsrDocument();
    if (active) return active.createElementNS(namespaceURI, qualifiedName) as unknown as Element;
    return origCreateElementNS(namespaceURI, qualifiedName, options);
  };

  host.createComment = (data: string): Comment => {
    const active = getActiveSsrDocument();
    if (active) return active.createComment(data) as unknown as Comment;
    return origCreateComment(data);
  };

  host.createTextNode = (data: string): Text => {
    const active = getActiveSsrDocument();
    if (active) return active.createTextNode(data) as unknown as Text;
    return origCreateTextNode(data);
  };
}

/**
 * Lazily install the ambient SSR DOM globals (NEVER defines `globalThis.window`)
 * and register the `AsyncLocalStorage` context bridge with `@control.ts/ssr`.
 * Shares a single runtime across dual ESM/CJS module copies via `Symbol.for`.
 */
export function ensureAmbientSsrDom(): void {
  const providerActive = getServerSsrContextProvider() !== undefined;
  if (
    localInstalled &&
    runtimeStore.installed &&
    providerActive &&
    isDocumentBridgeActive() &&
    isAmbientGlobalsActive()
  ) {
    return;
  }

  for (const [name, ctor] of AMBIENT_GLOBALS) {
    installAmbientGlobal(name, ctor);
  }
  ensureDocumentBridge();

  if (!runtimeStore.installed || !providerActive) {
    setServerSsrContextProvider(serverContextProvider);
    runtimeStore.installed = true;
  }

  localInstalled = true;
}

export function runWithSsrDocument<T>(doc: SsrDocument, fn: () => T): T {
  ensureAmbientSsrDom();
  return als.run(doc, fn);
}

export async function runWithSsrDocumentAsync<T>(doc: SsrDocument, fn: () => Promise<T>): Promise<T> {
  ensureAmbientSsrDom();
  return als.run(doc, fn);
}
