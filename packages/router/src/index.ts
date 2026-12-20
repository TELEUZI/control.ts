export {
  attachRouterLink,
  createRouterLink,
  createRouterOutlet,
  type RouterLinkOptions,
  type RouterLinkProps,
} from './dom';
export { createBrowserHistory, type RouterHistory } from './history';
export {
  type AnyRoute,
  defineRoute,
  type ExtractRouteParams,
  findMatchingRoute,
  matchRoute,
  normalizeBase,
  type ResolvedRoute,
  resolveHref,
  resolveRoute,
  type ResolveRouteOptions,
  type Route,
  type RouteComponent,
  type RouteComponentContext,
  type RouteDefinitionBase,
  type RouteDefinitionWithLoader,
  type RouteDefinitionWithoutLoader,
  type RouteLoaderContext,
  type RouteMatch,
  stripBase,
} from './matcher';
export {
  createRouter,
  type NavigateOptions,
  type Router,
  type RouterFallbackContext,
  type RouterLinkTarget,
  type RouterOptions,
  type RouterState,
  type StartOptions,
} from './router';
