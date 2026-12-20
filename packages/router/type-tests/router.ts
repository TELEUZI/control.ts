import { BaseComponent } from '@control.ts/control';
import {
  attachRouterLink,
  createBrowserHistory,
  createRouter,
  createRouterLink,
  createRouterOutlet,
  defineRoute,
  type RouterHistory,
} from '@control.ts/router';
import { matchRoute, resolveRoute } from '@control.ts/router/matcher';
import { createSignalRouter, RouterLink$, RouterOutlet$ } from '@control.ts/router/signals';
import { $, div$, section$ } from '@control.ts/signals';

const matchedMovie = matchRoute('/movies/:id', '/movies/42');
if (matchedMovie) {
  const id: string = matchedMovie.params.id;
  void id;
  // @ts-expect-error nonExistent param does not exist on /movies/:id
  void matchedMovie.params.nonExistent;
}

declare const pattern: '/movies/:id' | '/people/:name';
const unionMatch = matchRoute(pattern, '/movies/42');
if (unionMatch) {
  // @ts-expect-error The people route does not provide an id.
  void unionMatch.params.id;
  // @ts-expect-error The movies route does not provide a name.
  void unionMatch.params.name;
  if ('id' in unionMatch.params) unionMatch.params.id.toUpperCase();
}

const matchedFiles = matchRoute('/files/*', '/files/a/b');
if (matchedFiles) {
  const rest: string = matchedFiles.params['*'];
  void rest;
}

const routes = [
  defineRoute({
    path: '/',
    component: ({ data, params }) => {
      const noData: undefined = data;
      void noData;
      // @ts-expect-error static route has no params
      void params.id;
      return div$({ txt: 'home' });
    },
  }),
  defineRoute({
    path: '/movies/:id',
    loader: async ({ params }) => {
      const id: string = params.id;
      // @ts-expect-error nonExistent param does not exist on /movies/:id
      void params.nonExistent;
      return { id, rating: 9.1 };
    },
    component: ({ data, params }) => {
      const id: string = params.id;
      const rating: number = data.rating;
      // @ts-expect-error badProp does not exist on loader return type
      void data.badProp;
      return section$({ txt: `${id}:${rating}` });
    },
  }),
  defineRoute({
    path: '/files/*',
    loader: ({ params }) => ({ path: params['*'] }),
    component: ({ data }) => new BaseComponent({ tag: 'div', txt: data.path }),
  }),
];

void resolveRoute(routes, '/movies/42');

const history: RouterHistory = createBrowserHistory(window);
const coreRouter = createRouter({ routes, history });
export const outlet = createRouterOutlet(coreRouter);
export const link = createRouterLink(coreRouter, { to: '/movies/42', activeClass: 'active' });
export const detach = attachRouterLink(document.createElement('a'), coreRouter, { to: '/' });

const signalRouter = createSignalRouter({ routes, history });
export const currentPath: string = signalRouter.path$.value;
export const isActive: boolean = signalRouter.isActive$('/movies').value;
export const signalOutlet = RouterOutlet$(signalRouter);
export const signalLink = RouterLink$(signalRouter, { to: '/movies/42', txt: $('Movies') });
