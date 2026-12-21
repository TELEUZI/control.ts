import { BaseComponent } from '@control.ts/control';
import {
  createId,
  type DataSerializer,
  escapeAttr,
  escapeComment,
  escapeHtml,
  escapeRawText,
  escapeScriptJson,
  type HeadConfig,
  hydrationBoundary,
  type IslandTrigger,
  isServer,
  isValidAttrName,
  lazy,
  notFound,
  redirect,
  SsrNotFoundError,
  type SsrPayload,
  SsrRedirectError,
} from '@control.ts/ssr';
import {
  hydrate,
  hydrateIslands,
  type HydrateIslandsOptions,
  type HydrateOptions,
  type HydrateResult,
  HydrationMismatchError,
  type IslandLoader,
  type IslandRenderer,
  type IslandsController,
  readSsrData,
  type ReadSsrDataOptions,
  replayQueuedEvents,
} from '@control.ts/ssr/client';
import {
  createRenderContext,
  type RenderContext,
  renderDocument,
  renderEventReplayScript,
  renderHead,
  renderIsland,
  renderToString,
  renderToStringAsync,
  serializeSsrData,
  SsrDocument,
  SsrElement,
  SsrHtmlElement,
  SsrNode,
  SsrSvgElement,
} from '@control.ts/ssr/server';

const serverFlag: boolean = isServer();
const id: string = createId('field');
const scoped: string = hydrationBoundary('p:home', () => createId());
void serverFlag;
void id;
void scoped;

const lazyPage = lazy(
  async () => ({
    Page: (title: string) => new BaseComponent({ tag: 'div', txt: title }),
  }),
  (mod) => mod.Page,
);
const loaded: boolean = lazyPage.isLoaded();
void loaded;
void lazyPage.preload().then((fn) => fn('Hello'));

const trigger: IslandTrigger = 'visible';
const serializer: DataSerializer = { stringify: JSON.stringify, parse: JSON.parse };
const head: HeadConfig = {
  title: 'Test',
  meta: [{ name: 'description', content: 'SSR test' }],
};
const payload: SsrPayload<{ count: number }> = { path: '/home', data: { count: 1 }, head, status: 200 };

const syncResult = renderToString(() => new BaseComponent({ tag: 'div', txt: 'ok' }), { hydrate: true });
const syncHtml: string = syncResult.html;
const syncCount: number = syncResult.nodeCount;
void syncHtml;
void syncCount;

const asyncResult = renderToStringAsync(async () => new BaseComponent({ tag: 'section', txt: 'async' }));
void asyncResult;

const renderCtx: RenderContext = createRenderContext();
const islandResult = renderIsland('counter', () => new BaseComponent({ tag: 'button', txt: '0' }), {
  hydrate: trigger,
  props: { initial: 0 },
  serializer,
  context: renderCtx,
});
void islandResult.html;

const docHtml: string = renderDocument({
  html: syncResult.html,
  head,
  data: payload,
  serializer,
  eventReplay: ['click', 'submit'],
});
void docHtml;

void renderHead(head);
void serializeSsrData(payload, { serializer });
void renderEventReplayScript(['click']);
void escapeHtml('<a>');
void escapeAttr('"x"');
void escapeComment('-->');
void escapeScriptJson('{}');
void escapeRawText('</script>', 'script');
void isValidAttrName('data-id');

export function checkErrors(flag: boolean): void {
  if (flag) redirect('/login', 303);
  if (!flag) notFound('Missing page');
}

export function checkClientTypes(container: HTMLElement): void {
  const dataOpts: ReadSsrDataOptions = { id: 'DATA', serializer, remove: true };
  const ssrPayload: SsrPayload<{ count: number }> | null = readSsrData<{ count: number }>(dataOpts);
  void ssrPayload;

  const hydrateOpts: HydrateOptions = {
    mismatchStrategy: 'recover',
    replayEvents: replayQueuedEvents,
    stopEventReplay: true,
    onMismatch: (list) => {
      void list[0]?.kind;
    },
    onFallback: (reason) => {
      void reason;
    },
  };
  const hydrateResult: HydrateResult<BaseComponent<HTMLDivElement>> = hydrate(
    container,
    () => new BaseComponent({ tag: 'div', txt: 'ok' }),
    hydrateOpts,
  );
  void hydrateResult.hydrated;
  void hydrateResult.mismatches;
  void replayQueuedEvents(container, { stopGlobal: false });

  const renderer: IslandRenderer = (props) => new BaseComponent({ tag: 'div', txt: String(props ?? '') });
  const loader: IslandLoader = async () => ({ default: renderer });
  const islandOpts: HydrateIslandsOptions = { root: container, serializer, mismatchStrategy: 'throw' };
  const controller: IslandsController = hydrateIslands({ counter: loader }, islandOpts);
  void controller.hydrated;
  controller.stop();
  controller.destroy();
}

export {
  HydrationMismatchError,
  SsrDocument,
  SsrElement,
  SsrHtmlElement,
  SsrNode,
  SsrNotFoundError,
  SsrRedirectError,
  SsrSvgElement,
};
