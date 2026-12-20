import type { Control } from '@control.ts/control';

import { trimTrailingSlashes } from './path';

type SplitPath<TPath extends string> = TPath extends `${infer Head}/${infer Tail}` ? Head | SplitPath<Tail> : TPath;

type ExtractParamKey<TSegment extends string> = TSegment extends `:${infer Param}`
  ? Param extends ''
    ? never
    : Param
  : TSegment extends '*'
    ? '*'
    : never;

export type ExtractRouteParams<TPath extends string> = TPath extends unknown
  ? string extends TPath
    ? Record<string, string>
    : { [K in ExtractParamKey<SplitPath<TPath>>]: string }
  : never;

export interface RouteMatch<TParams extends Record<string, string> = Record<string, string>> {
  params: TParams;
  path: string;
}

export interface RouteLoaderContext<TParams extends Record<string, string> = Record<string, string>> {
  url: URL;
  path: string;
  params: TParams;
  signal: AbortSignal;
}

export interface RouteComponentContext<
  TData = undefined,
  TParams extends Record<string, string> = Record<string, string>,
> {
  data: TData;
  url: URL;
  path: string;
  params: TParams;
  signal: AbortSignal;
}

export interface Route<TComponent extends Control = Control> {
  readonly path: string;
  readonly revalidate?: number;
  readonly preload?: () => Promise<unknown>;
  readonly load?: (context: RouteLoaderContext<Record<string, string>>) => unknown | Promise<unknown>;
  readonly render: (
    context: RouteComponentContext<unknown, Record<string, string>>,
  ) => TComponent | Promise<TComponent>;
}

export type AnyRoute<TComponent extends Control = Control> = Route<TComponent>;

export type RouteComponent<TRoute> = TRoute extends Route<infer TComponent> ? TComponent : never;

export interface RouteDefinitionBase<TPath extends string> {
  path: TPath;
  revalidate?: number;
  preload?: () => Promise<unknown>;
}

export interface RouteDefinitionWithoutLoader<
  TPath extends string,
  TComponent extends Control,
> extends RouteDefinitionBase<TPath> {
  loader?: undefined;
  component: (context: RouteComponentContext<undefined, ExtractRouteParams<TPath>>) => TComponent | Promise<TComponent>;
}

export interface RouteDefinitionWithLoader<
  TPath extends string,
  TData,
  TComponent extends Control,
> extends RouteDefinitionBase<TPath> {
  loader: (context: RouteLoaderContext<ExtractRouteParams<TPath>>) => TData | Promise<TData>;
  component: (context: RouteComponentContext<TData, ExtractRouteParams<TPath>>) => TComponent | Promise<TComponent>;
}

export interface ResolveRouteOptions {
  base?: string;
  origin?: string;
  signal?: AbortSignal;
}

export interface ResolvedRoute<TComponent extends Control = Control> {
  route: Route<TComponent>;
  params: Record<string, string>;
  path: string;
  url: URL;
  data: unknown;
  component: TComponent;
}

export function stripQueryAndHash(value: string): string {
  const index = value.search(/[?#]/);
  return index === -1 ? value : value.slice(0, index);
}

export function normalizePath(pathname: string): string {
  return pathname ? (pathname.startsWith('/') ? pathname : `/${pathname}`) : '/';
}

function splitSegments(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function normalizeBase(base?: string): string {
  if (!base) return '/';
  let start = 0;
  while (base[start] === '/') start++;
  return '/' + trimTrailingSlashes(base.slice(start));
}

/**
 * Strip a normalized base prefix on a segment boundary.
 * Returns the normalized pathname unchanged if it does not share that base prefix.
 */
export function stripBase(pathname: string, base?: string): string {
  const normalizedPath = normalizePath(pathname);
  const normalizedBase = normalizeBase(base);
  if (normalizedBase === '/') return normalizedPath;
  if (normalizedPath === normalizedBase) return '/';
  if (normalizedPath.startsWith(`${normalizedBase}/`)) {
    return normalizedPath.slice(normalizedBase.length);
  }
  return normalizedPath;
}

export function resolveHref(to: string, base?: string): string {
  const split = to.search(/[?#]/);
  const path = normalizePath(split === -1 ? to : to.slice(0, split));
  const suffix = split === -1 ? '' : to.slice(split);
  const normalizedBase = normalizeBase(base);
  if (normalizedBase === '/' || path === normalizedBase || path.startsWith(`${normalizedBase}/`)) {
    return path + suffix;
  }
  return normalizedBase + path + suffix;
}

export function matchRoute<TPath extends string>(
  pattern: TPath,
  urlPath: string,
): RouteMatch<ExtractRouteParams<TPath>> | null {
  const cleanPath = normalizePath(stripQueryAndHash(urlPath));
  const patternSegments = splitSegments(stripQueryAndHash(pattern));
  const urlSegments = splitSegments(cleanPath);
  const params: Record<string, string> = {};

  const lastPatternIndex = patternSegments.length - 1;
  const hasWildcard = lastPatternIndex >= 0 && patternSegments[lastPatternIndex] === '*';

  if (hasWildcard) {
    if (urlSegments.length < lastPatternIndex) return null;
  } else if (patternSegments.length !== urlSegments.length) {
    return null;
  }

  for (let i = 0; i < patternSegments.length; i++) {
    const patternSegment = patternSegments[i];
    if (patternSegment === '*' && i === lastPatternIndex) {
      params['*'] = urlSegments.slice(i).map(safeDecode).join('/');
      break;
    }

    const urlSegment = urlSegments[i];
    if (!patternSegment || !urlSegment) return null;
    if (patternSegment.startsWith(':') && patternSegment.length > 1) {
      params[patternSegment.slice(1)] = safeDecode(urlSegment);
    } else if (safeDecode(patternSegment) !== safeDecode(urlSegment)) {
      return null;
    }
  }

  return {
    params: params as ExtractRouteParams<TPath>,
    path: cleanPath,
  };
}

export function defineRoute<TPath extends string, TData, TComponent extends Control = Control>(
  definition: RouteDefinitionWithLoader<TPath, TData, TComponent>,
): Route<TComponent>;
export function defineRoute<TPath extends string, TComponent extends Control = Control>(
  definition: RouteDefinitionWithoutLoader<TPath, TComponent>,
): Route<TComponent>;
export function defineRoute<TPath extends string, TData, TComponent extends Control = Control>(
  definition: RouteDefinitionWithLoader<TPath, TData, TComponent> | RouteDefinitionWithoutLoader<TPath, TComponent>,
): Route<TComponent> {
  return {
    path: definition.path,
    revalidate: definition.revalidate,
    preload: definition.preload,
    load: definition.loader as Route<TComponent>['load'],
    render: definition.component as Route<TComponent>['render'],
  };
}

export function findMatchingRoute<TComponent extends Control = Control>(
  routes: readonly AnyRoute<TComponent>[],
  appPath: string,
): { route: Route<TComponent>; match: RouteMatch } | null {
  for (const route of routes) {
    const match = matchRoute(route.path, appPath);
    if (match) {
      return { route, match };
    }
  }
  return null;
}

export async function resolveRoute<TComponent extends Control = Control>(
  routes: readonly AnyRoute<TComponent>[],
  urlInput: string | URL,
  options?: ResolveRouteOptions,
): Promise<ResolvedRoute<TComponent> | null>;
export async function resolveRoute<TRoutes extends readonly AnyRoute[]>(
  routes: TRoutes,
  urlInput: string | URL,
  options?: ResolveRouteOptions,
): Promise<ResolvedRoute<RouteComponent<TRoutes[number]>> | null>;
export async function resolveRoute<TComponent extends Control = Control>(
  routes: readonly AnyRoute<TComponent>[],
  urlInput: string | URL,
  options?: ResolveRouteOptions,
): Promise<ResolvedRoute<TComponent> | null> {
  const url = urlInput instanceof URL ? urlInput : new URL(urlInput, options?.origin ?? 'http://localhost');
  const appPath = stripBase(url.pathname, options?.base);
  const found = findMatchingRoute(routes, appPath);
  if (!found) return null;

  const signal = options?.signal ?? new AbortController().signal;
  const { route, match } = found;
  const data = route.load ? await route.load({ url, path: appPath, params: match.params, signal }) : undefined;
  const component = await route.render({ data, url, path: appPath, params: match.params, signal });

  return {
    route,
    params: match.params,
    path: appPath,
    url,
    data,
    component,
  };
}
