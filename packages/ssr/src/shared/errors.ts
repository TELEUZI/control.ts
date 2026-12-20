export type RedirectStatus = 301 | 302 | 303 | 307 | 308;

export class SsrRedirectError extends Error {
  public readonly status: RedirectStatus;
  public readonly location: string;

  constructor(location: string, status: RedirectStatus = 302) {
    super(`SSR redirect to ${location} (${status})`);
    this.name = 'SsrRedirectError';
    this.location = location;
    this.status = status;
  }
}

export class SsrNotFoundError extends Error {
  public readonly status = 404;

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
