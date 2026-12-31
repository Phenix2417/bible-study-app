import { Platform } from 'react-native';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** "my-app.up.railway.app" -> "https://my-app.up.railway.app"; local addresses get http. No trailing slash. */
export function normalizeServer(input: string) {
  let s = input.trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) {
    const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s);
    s = `${local ? 'http' : 'https'}://${s}`;
  }
  return s;
}

/** The server the phone app uses unless the person picks another: the Railway deployment (EXPO_PUBLIC_API_URL, from
 * mobile/.env, overrides it when set — Expo's cloud builds don't read .env, so the address is written here too). */
export const DEFAULT_SERVER = normalizeServer(process.env.EXPO_PUBLIC_API_URL || 'https://bible-study-app-production.up.railway.app');

/** The server the app always uses (no "Server" box on the sign-in page; the owner: "hide the server url"). In a browser
 * the app is served by its own server, so that one (EXPO_PUBLIC_WEB_API_URL names another for `expo start --web`); on
 * phones DEFAULT_SERVER. */
export const FIXED_SERVER =
  Platform.OS === 'web' && typeof location !== 'undefined' ? normalizeServer(process.env.EXPO_PUBLIC_WEB_API_URL || location.origin) : DEFAULT_SERVER;

export type Api = <T = any>(method: string, path: string, body?: unknown) => Promise<T>;

/** Calls the Bible Study server's JSON API. Errors carry the server's message ({ error }). */
export function createApi(server: string, token: string | null, onUnauthorized?: () => void): Api {
  return async (method, path, body) => {
    let res: Response;
    try {
      res = await fetch(server + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(`Can't reach the server at ${server}. Check the address and your connection.`, 0);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && token) onUnauthorized?.();
      throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
    }
    return data;
  };
}
