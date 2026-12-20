import { BaseComponent } from '@control.ts/control';
import { describe, expect, it, vi } from 'vitest';

import { defineRoute, matchRoute, normalizeBase, resolveHref, resolveRoute, stripBase } from '../matcher';

describe('base path helpers', () => {
  it('normalizes base paths', () => {
    expect(normalizeBase()).toBe('/');
    expect(normalizeBase('')).toBe('/');
    expect(normalizeBase('/')).toBe('/');
    expect(normalizeBase('///')).toBe('/');
    expect(normalizeBase('movie-app')).toBe('/movie-app');
    expect(normalizeBase('/movie-app/')).toBe('/movie-app');
    expect(normalizeBase('/nested/app/')).toBe('/nested/app');
  });

  it('trims long slash runs only at the boundaries of a base', () => {
    const slashes = '/'.repeat(50_000);
    expect(normalizeBase(slashes)).toBe('/');
    const nested = 'app' + slashes + 'movies';
    expect(normalizeBase(slashes + nested + slashes)).toBe('/' + nested);
  });

  it('strips base on segment boundary only', () => {
    expect(stripBase('/movie-app', '/movie-app')).toBe('/');
    expect(stripBase('/movie-app/', '/movie-app/')).toBe('/');
    expect(stripBase('/movie-app/about', '/movie-app')).toBe('/about');
    expect(stripBase('/movie-app-extra', '/movie-app')).toBe('/movie-app-extra');
    expect(stripBase('/about', '/')).toBe('/about');
    expect(stripBase('about', undefined)).toBe('/about');
  });

  it('resolves hrefs without double-prefixing base and preserves query/hash', () => {
    expect(resolveHref('/', '/movie-app/')).toBe('/movie-app/');
    expect(resolveHref('/about?tab=1', '/movie-app/')).toBe('/movie-app/about?tab=1');
    expect(resolveHref('/about?tab=1#bio', '/movie-app')).toBe('/movie-app/about?tab=1#bio');
    expect(resolveHref('/movie-app/about?tab=1', '/movie-app/')).toBe('/movie-app/about?tab=1');
    expect(resolveHref('/movie-app', '/movie-app')).toBe('/movie-app');
    expect(resolveHref('/movie-app-extra', '/movie-app')).toBe('/movie-app/movie-app-extra');
    expect(resolveHref('/movies?page=2#list', '/')).toBe('/movies?page=2#list');
  });
});

describe('matchRoute', () => {
  it('matches static paths and ignores query/hash', () => {
    expect(matchRoute('/', '/')).toEqual({ params: {}, path: '/' });
    expect(matchRoute('/movies/popular', '/movies/popular?page=2#top')).toEqual({
      params: {},
      path: '/movies/popular',
    });
    expect(matchRoute('/movies/popular', '/movies/popular/')).toEqual({
      params: {},
      path: '/movies/popular/',
    });
    expect(matchRoute('/movies/popular', '/movies/top')).toBeNull();
  });

  it('extracts and safely decodes dynamic params', () => {
    expect(matchRoute('/movies/:id', '/movies/42')).toEqual({
      params: { id: '42' },
      path: '/movies/42',
    });
    expect(matchRoute('/movies/:movieId/reviews/:reviewId', '/movies/hello%20world/reviews/99?sort=new')).toEqual({
      params: { movieId: 'hello world', reviewId: '99' },
      path: '/movies/hello%20world/reviews/99',
    });
    expect(matchRoute('/movies/:id', '/movies/%E0%A4%A')).toEqual({
      params: { id: '%E0%A4%A' },
      path: '/movies/%E0%A4%A',
    });
    expect(matchRoute('/movies/:id', '/movies')).toBeNull();
  });

  it('matches trailing and catch-all wildcards', () => {
    expect(matchRoute('/files/*', '/files/a/b/c')).toEqual({
      params: { '*': 'a/b/c' },
      path: '/files/a/b/c',
    });
    expect(matchRoute('/files/*', '/files')).toEqual({
      params: { '*': '' },
      path: '/files',
    });
    expect(matchRoute('/files/*', '/files/')).toEqual({
      params: { '*': '' },
      path: '/files/',
    });
    expect(matchRoute('/files/*', '/files/dir/my%20file.txt')).toEqual({
      params: { '*': 'dir/my file.txt' },
      path: '/files/dir/my%20file.txt',
    });
    expect(matchRoute('/files/*', '/other')).toBeNull();
    expect(matchRoute('*', '/any/nested/path')).toEqual({
      params: { '*': 'any/nested/path' },
      path: '/any/nested/path',
    });
    expect(matchRoute('/*', '/')).toEqual({
      params: { '*': '' },
      path: '/',
    });
  });
});

describe('resolveRoute', () => {
  it('resolves matching route with loader data without relying on window', async () => {
    vi.stubGlobal('window', undefined);
    try {
      const routes = [
        defineRoute({
          path: '/movies/:id',
          loader: async ({ params, url, signal }) => ({
            id: params.id,
            tab: url.searchParams.get('tab'),
            aborted: signal.aborted,
          }),
          component: ({ data, params }) =>
            new BaseComponent({
              tag: 'div',
              txt: `${params.id}:${data.tab}:${data.aborted}`,
            }),
        }),
      ];

      const resolved = await resolveRoute(routes, '/movie-app/movies/42?tab=cast', {
        base: '/movie-app/',
        origin: 'https://example.test',
      });

      expect(resolved).not.toBeNull();
      expect(resolved?.path).toBe('/movies/42');
      expect(resolved?.params).toEqual({ id: '42' });
      expect(resolved?.url.href).toBe('https://example.test/movie-app/movies/42?tab=cast');
      expect(resolved?.data).toEqual({ id: '42', tab: 'cast', aborted: false });
      expect(resolved?.component.node.textContent).toBe('42:cast:false');
      resolved?.component.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns null when no route matches', async () => {
    const routes = [
      defineRoute({
        path: '/',
        component: () => new BaseComponent({ tag: 'div', txt: 'home' }),
      }),
    ];

    expect(await resolveRoute(routes, new URL('https://example.test/missing'))).toBeNull();
  });
});
