/**
 * HTTP helpers shared by upstream adapters.
 */
import fs from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export const USER_AGENT = "skills-registry";

/** Build request headers, adding a bearer token when one is configured. */
export function headers(token: string | undefined, accept: string): Record<string, string> {
  const h: Record<string, string> = { Accept: accept, "User-Agent": USER_AGENT };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

/** fetch() that throws `GET <url>: <reason>` on network errors and non-2xx responses. */
export async function fetchOk(url: string, init: RequestInit): Promise<Response> {
  const requestUrl = new URL(url);
  const safeUrl = `${requestUrl.origin}${requestUrl.pathname}`;
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new Error(`GET ${safeUrl}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`GET ${safeUrl}: HTTP ${res.status} ${res.statusText}`.trimEnd());
  }
  return res;
}

/** GET a JSON document. */
export async function fetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetchOk(url, init);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`GET ${url}: response is not valid JSON`);
  }
}

/** Stream a response body to `dest`, aborting once more than `maxBytes` arrive. */
export async function downloadToFile(
  url: string,
  init: RequestInit,
  dest: string,
  maxBytes: number,
): Promise<void> {
  const res = await fetchOk(url, init);
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`GET ${url}: archive is ${declared} bytes, limit is ${maxBytes}`);
  }
  if (!res.body) throw new Error(`GET ${url}: empty response body`);
  let seen = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length;
      if (seen > maxBytes) {
        cb(new Error(`GET ${url}: archive exceeds limit of ${maxBytes} bytes`));
        return;
      }
      cb(null, chunk);
    },
  });
  await pipeline(
    Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
    limiter,
    fs.createWriteStream(dest),
  );
}
