import { defineRoute } from '@control.ts/router';
import { createSignalRouter, RouterLink$, type SignalRouter } from '@control.ts/router/signals';
import { type BaseComponent, h1$, p$, section$ } from '@control.ts/signals';
import { movieService } from '@services/movie.service';

import { MovieListPage } from './pages/movie-list';

export const appRouter: SignalRouter<BaseComponent> = createSignalRouter<BaseComponent>({
  base: import.meta.env.BASE_URL,
  routes: [
    defineRoute({
      path: '/',
      component: () => MovieListPage(movieService),
    }),
    defineRoute({
      path: '/favorites',
      component: () => MovieListPage(movieService, { initialFavoriteOnly: true, title: 'Favorite Movies' }),
    }),
    defineRoute({
      path: '/about',
      preload: () => import('./pages/about'),
      component: async () => {
        const { AboutPage } = await import('./pages/about');
        return AboutPage(appRouter);
      },
    }),
  ],
  fallback: ({ path }) =>
    section$(
      { style: { padding: '3rem 1rem' } },
      h1$({ txt: '404 — Page Not Found' }),
      p$({ txt: `No route matched "${path}".` }),
      RouterLink$(appRouter, {
        to: '/',
        exact: true,
        style: { color: 'var(--orange)', fontWeight: '600' },
        txt: 'Back to Movies',
      }),
    ),
});
