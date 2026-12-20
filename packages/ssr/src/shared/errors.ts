export type RedirectStatus = 301 | 302 | 303 | 307 | 308;

const REDIRECT_ERROR_BRAND = Symbol.for('control.ts.ssr.redirectError');
const NOT_FOUND_ERROR_BRAND = Symbol.for('control.ts.ssr.notFoundError');

export class SsrRedirectError extends Error {
  public readonly status: RedirectStatus;
  public readonly location: string;
  public readonly [REDIRECT_ERROR_BRAND] = true;

  public static override [Symbol.hasInstance](instance: unknown): boolean {
    return (
      typeof instance === 'object' &&
      instance !== null &&
      (instance as Record<symbol, unknown>)[REDIRECT_ERROR_BRAND] === true
    );
  }

  constructor(location: string, status: RedirectStatus = 302) {
    super(`SSR redirect to ${location} (${status})`);
    this.name = 'SsrRedirectError';
    this.location = location;
    this.status = status;
  }
}

export class SsrNotFoundError extends Error {
  public readonly status = 404;
  public readonly [NOT_FOUND_ERROR_BRAND] = true;

  public static override [Symbol.hasInstance](instance: unknown): boolean {
    return (
      typeof instance === 'object' &&
      instance !== null &&
      (instance as Record<symbol, unknown>)[NOT_FOUND_ERROR_BRAND] === true
    );
  }

  constructor(message = 'Not Found') {
    super(message);
    this.name = 'SsrNotFoundError';
  }
}

export function redirect(location: string, status: RedirectStatus = 302): never {
  throw new SsrRedirectError(location, status);
}

export function notFound(message?: string): never {
  throw new SsrNotFoundError(message);
}
