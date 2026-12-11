import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

// The URL rules of the fetcher (architecture.md, Section 5.1), applied by the fetcher on every
// request and redirect and by the admin routes when a source is saved: only http and https URLs on the
// allow-list of hosts (FETCH_ALLOWED_HOSTS, by default uni-obuda.hu and its subdomains), whose
// host resolves to public addresses only, so that an address typed on the admin page cannot
// reach the server's own network. Every redirect goes through the same check. The guard returns
// the addresses it checked, and the fetcher connects to one of them instead of resolving the host
// a second time, so a name that answers a public address to the check and a private one to the
// connection (DNS rebinding) cannot pass.

export const DEFAULT_ALLOWED_HOSTS: readonly string[] = ['uni-obuda.hu'];

export type Resolver = (hostname: string) => Promise<string[]>;

export const dnsResolver: Resolver = async hostname => (await lookup(hostname, { all: true })).map(entry => entry.address);

// FETCH_ALLOWED_HOSTS: host names separated by commas or spaces; an empty value gives the default
export function parseAllowedHosts(value: string | undefined): string[] {
  const hosts = (value ?? '')
    .split(/[\s,]+/u)
    .map(host => host.trim().toLowerCase().replace(/^\.+/u, '').replace(/\.+$/u, ''))
    .filter(Boolean);
  return hosts.length > 0 ? hosts : [...DEFAULT_ALLOWED_HOSTS];
}

export function hostAllowed(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  return allowed.some(entry => host === entry || host.endsWith(`.${entry}`));
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split('.').map(Number);
  return parts.length === 4 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255) ? parts : null;
}

function isPublicIpv4(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) return false;
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  // 192.0.0.0/24 protocol assignments, 192.0.2.0/24, 198.51.100.0/24 and 203.0.113.0/24
  // documentation, 192.88.99.0/24 the former 6to4 relay
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false;
  return true;
}

// The eight 16-bit groups of an IPv6 address, a dotted IPv4 tail read as the last two groups, or
// null when the text is not an IPv6 address
export function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  let tail4: number[] = [];
  const v4 = /:(\d+\.\d+\.\d+\.\d+)$/u.exec(text)?.[1] ?? null;
  if (v4) {
    const parts = ipv4Parts(v4);
    if (!parts) return null;
    tail4 = [(parts[0]! << 8) | parts[1]!, (parts[2]! << 8) | parts[3]!];
    text = text.slice(0, text.length - v4.length - 1) + (text.endsWith(`::${v4}`) ? ':' : '');
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const split = (half: string | undefined) => (half ? half.split(':') : []);
  const head = split(halves[0]);
  const tail = halves.length === 2 ? split(halves[1]) : [];
  const width = 8 - tail4.length;
  const missing = width - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...head, ...Array.from({ length: missing }, () => '0'), ...tail];
  if (words.some(word => !/^[0-9a-f]{1,4}$/u.test(word))) return null;
  return [...words.map(word => Number.parseInt(word, 16)), ...tail4];
}

const ipv4Of = (high: number, low: number) => `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;

// An IPv6 address is public unless it is unspecified, loopback, private, link-local, multicast, or
// one of the forms that embed or translate an IPv4 address (Section 5.1). The IPv4-mapped form
// (::ffff:a.b.c.d, also written in hex as ::ffff:7f00:1) is judged by its IPv4 address; the
// deprecated IPv4-compatible form (::a.b.c.d, ::7f00:1), the SIIT translated form (::ffff:0:a.b.c.d),
// NAT64 (64:ff9b::/96, 64:ff9b:1::/48), 6to4 (2002::/16) and Teredo (2001::/32) are refused
// outright, because the address the packet reaches is not the one written.
function isPublicIpv6(address: string): boolean {
  const g = ipv6Groups(address);
  if (!g) return false;
  const zeroUpTo = (n: number) => g.slice(0, n).every(word => word === 0);
  if (zeroUpTo(8)) return false;
  if (zeroUpTo(7) && g[7] === 1) return false;
  if (zeroUpTo(5) && g[5] === 0xffff) return isPublicIpv4(ipv4Of(g[6]!, g[7]!));
  if (zeroUpTo(6)) return false;
  if (zeroUpTo(4) && g[4] === 0xffff && g[5] === 0) return false;
  const first = g[0]!;
  // fc00::/7 unique local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast
  if ((first & 0xfe00) === 0xfc00) return false;
  if ((first & 0xffc0) === 0xfe80) return false;
  if ((first & 0xffc0) === 0xfec0) return false;
  if ((first & 0xff00) === 0xff00) return false;
  // 64:ff9b::/96 and 64:ff9b:1::/48 NAT64, 100::/64 discard, 2002::/16 6to4
  if (first === 0x0064) return false;
  if (first === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return false;
  if (first === 0x2002) return false;
  // 2001::/32 Teredo, 2001:2::/48 benchmarking, 2001:10::/28 and 2001:20::/28 ORCHID, 2001:db8::/32 documentation
  if (first === 0x2001 && (g[1] === 0 || (g[1] === 2 && g[2] === 0) || (g[1]! & 0xfff0) === 0x0010 || (g[1]! & 0xfff0) === 0x0020 || g[1] === 0x0db8)) return false;
  return true;
}

export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return isPublicIpv4(address);
  if (kind === 6) return isPublicIpv6(address);
  return false;
}

export class RefusedUrlError extends Error {}

export interface GuardOptions {
  allowedHosts: readonly string[];
  resolve: Resolver;
}

// Refuses a URL the fetcher may not request; returns the resolved public addresses otherwise
export async function assertFetchable(url: URL, options: GuardOptions): Promise<string[]> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new RefusedUrlError(`${url.href}: only http and https URLs are fetched`);
  if (url.username || url.password) throw new RefusedUrlError(`${url.href}: credentials in the URL are refused`);
  const hostname = url.hostname.replace(/^\[|\]$/gu, '');
  if (isIP(hostname)) throw new RefusedUrlError(`${url.href}: a literal IP address is not on the allow-list of hosts`);
  if (!hostAllowed(hostname, options.allowedHosts)) throw new RefusedUrlError(`${url.href}: host ${hostname} is not on the allow-list (${options.allowedHosts.join(', ')})`);
  let addresses: string[];
  try {
    addresses = await options.resolve(hostname);
  } catch (error) {
    throw new RefusedUrlError(`${url.href}: host ${hostname} does not resolve (${(error as Error).message})`);
  }
  if (addresses.length === 0) throw new RefusedUrlError(`${url.href}: host ${hostname} does not resolve`);
  const refused = addresses.filter(address => !isPublicAddress(address));
  if (refused.length > 0) throw new RefusedUrlError(`${url.href}: host ${hostname} resolves to a private, loopback or link-local address (${refused.join(', ')})`);
  return addresses;
}

// The user agent of every request the assistant makes to a university site (Section 5.1): the
// fetcher of the worker and the type check of the admin page's "Add source" name themselves alike
export const PRODUCT_TOKEN = 'RagAssistantBot';

export function userAgentFor(contact: string | undefined): string {
  return contact ? `${PRODUCT_TOKEN}/0.1 (university assistant prototype; contact: ${contact})` : `${PRODUCT_TOKEN}/0.1 (university assistant prototype)`;
}
