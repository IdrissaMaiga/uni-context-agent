import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';

// The connection of the fetcher (architecture.md, Sections 5.1 and 9). The URL guard resolves the
// host and checks every address; the request then goes to the checked address and the host is not
// resolved again, so a name that answers a public address to the check and a private one to the
// connection (DNS rebinding) reaches nothing. The host name still travels in the Host header and,
// over https, in the server name of TLS, against which the certificate is verified. The answer is a
// web Response whose body streams, so the fetcher can cap its size and its time while reading.

export interface TransportInit {
  headers: Record<string, string>;
  signal: AbortSignal;
  // The address the guard checked, which the connection uses
  address: string;
}

export type Transport = (url: URL, init: TransportInit) => Promise<Response>;

const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

export const pinnedTransport: Transport = (url, init) =>
  new Promise<Response>((resolve, reject) => {
    const family = isIP(init.address);
    if (family === 0) {
      reject(new Error(`${init.address} is not an address`));
      return;
    }
    // Every lookup of this connection answers the checked address
    const lookup = ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
      if (options?.all) callback(null, [{ address: init.address, family }]);
      else callback(null, init.address, family);
    }) as unknown as LookupFunction;
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = send(url, { method: 'GET', headers: init.headers, lookup, signal: init.signal }, incoming => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) for (const item of value) headers.append(name, item);
        else headers.set(name, value);
      }
      const status = incoming.statusCode ?? 0;
      const empty = NULL_BODY_STATUSES.has(status);
      if (empty) incoming.resume();
      try {
        resolve(new Response(empty ? null : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>), { status, statusText: incoming.statusMessage ?? '', headers }));
      } catch (error) {
        incoming.destroy();
        reject(error as Error);
      }
    });
    request.on('error', reject);
    request.end();
  });

// A transport over a fetch function, for the tests that script a site; it cannot pin the address
export function fetchTransport(fetchFn: typeof fetch): Transport {
  return (url, init) => fetchFn(url.href, { method: 'GET', redirect: 'manual', headers: init.headers, signal: init.signal });
}
