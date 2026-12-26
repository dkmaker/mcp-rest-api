import path from 'path';
import { pathToFileURL } from 'url';
import type { AxiosInstance } from 'axios';

export interface TokenContext {
  axios: AxiosInstance;
  env: NodeJS.ProcessEnv;
}

type TokenFunction = (context: TokenContext) => Promise<string> | string;

// Replace a JWT slightly before it expires, so it does not expire mid-request
const REFRESH_MARGIN_MS = 60_000;

// Expiry of a JWT in ms since epoch, or undefined for other tokens
const getJwtExpiry = (token: string): number | undefined => {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return Number.isFinite(payload.exp) ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
};

const withTimeout = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No token received within ${ms / 1000} seconds`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

// Gets bearer tokens from the function that a local JS module default-exports
export class TokenProvider {
  private token?: string;
  private expiresAt?: number;
  private pending?: Promise<string>;

  constructor(
    private readonly modulePath: string,
    private readonly timeoutMs = 30_000
  ) {}

  // 'cached' tells the caller whether a 401 can be caused by an outdated token
  async getToken(context: TokenContext): Promise<{ token: string; cached: boolean }> {
    if (this.token && (this.expiresAt === undefined || Date.now() < this.expiresAt - REFRESH_MARGIN_MS)) {
      return { token: this.token, cached: true };
    }
    // Concurrent requests share one call to the module
    this.pending ??= this.fetchToken(context);
    return { token: await this.pending, cached: false };
  }

  // Ignores tokens that another request has already replaced
  invalidate(token: string): void {
    if (this.token === token) this.token = undefined;
  }

  private async fetchToken(context: TokenContext): Promise<string> {
    try {
      const token = await withTimeout(this.callModule(context), this.timeoutMs);
      this.token = token;
      this.expiresAt = getJwtExpiry(token);
      return token;
    } finally {
      this.pending = undefined;
    }
  }

  private async callModule(context: TokenContext): Promise<string> {
    const module = await import(pathToFileURL(path.resolve(this.modulePath)).href);
    if (typeof module.default !== 'function') {
      throw new Error('AUTH_TOKEN_MODULE must default-export a function');
    }
    const result: unknown = await (module.default as TokenFunction)(context);
    const token = typeof result === 'string' ? result.trim() : '';
    if (!/^[\x21-\x7e]+$/.test(token)) {
      throw new Error('The AUTH_TOKEN_MODULE function must return a non-empty token string');
    }
    return token;
  }
}
