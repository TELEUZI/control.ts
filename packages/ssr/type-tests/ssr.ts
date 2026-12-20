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

const islandResult = renderIsland('counter', () => new BaseComponent({ tag: 'button', txt: '0' }), {
  hydrate: trigger,
  props: { initial: 0 },
  serializer,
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

export { SsrDocument, SsrElement, SsrHtmlElement, SsrNode, SsrNotFoundError, SsrRedirectError, SsrSvgElement };
