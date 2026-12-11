import { describe, expect, it } from 'vitest';
import { assertFetchable, hostAllowed, ipv6Groups, isPublicAddress, parseAllowedHosts, RefusedUrlError } from './url-guard.ts';

describe('allow-list of hosts', () => {
  it('defaults to uni-obuda.hu and reads FETCH_ALLOWED_HOSTS as a comma or space separated list', () => {
    expect(parseAllowedHosts(undefined)).toEqual(['uni-obuda.hu']);
    expect(parseAllowedHosts('')).toEqual(['uni-obuda.hu']);
    expect(parseAllowedHosts('Uni-Obuda.hu, nik.uni-obuda.hu example.org.')).toEqual(['uni-obuda.hu', 'nik.uni-obuda.hu', 'example.org']);
  });

  it('admits the host and its subdomains, nothing else', () => {
    const allowed = ['uni-obuda.hu'];
    expect(hostAllowed('uni-obuda.hu', allowed)).toBe(true);
    expect(hostAllowed('nik.uni-obuda.hu', allowed)).toBe(true);
    expect(hostAllowed('NIK.UNI-OBUDA.HU.', allowed)).toBe(true);
    expect(hostAllowed('uni-obuda.hu.evil.example', allowed)).toBe(false);
    expect(hostAllowed('xuni-obuda.hu', allowed)).toBe(false);
  });
});

describe('public addresses', () => {
  it('refuses private, loopback, link-local and reserved ranges', () => {
    for (const address of ['10.0.0.1', '172.16.5.5', '172.31.255.255', '192.168.1.1', '127.0.0.1', '169.254.169.254', '0.0.0.0', '100.64.1.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.1.2.3', '2002:c0a8:101::1']) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it('refuses IPv4 embedded in IPv6 in every notation, and the translating and special prefixes', () => {
    for (const address of [
      '::ffff:7f00:1',
      '::ffff:a01:203',
      '::FFFF:7F00:0001',
      '0:0:0:0:0:ffff:127.0.0.1',
      '::7f00:1',
      '::127.0.0.1',
      '::c1e0:4605',
      '::ffff:0:127.0.0.1',
      '::ffff:0:c1e0:4605',
      '64:ff9b::c1e0:4605',
      '64:ff9b:1::1',
      '100::1',
      '2001::1',
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '2001:db8::1',
      '2001:10::1',
      '2001:2::1',
      '192.0.2.10',
      '198.51.100.7',
      '203.0.113.1',
      '192.88.99.1',
      'fe80::1%eth0'
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it('reads the groups of an IPv6 address in every notation', () => {
    expect(ipv6Groups('::ffff:7f00:1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
    expect(ipv6Groups('::ffff:127.0.0.1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
    expect(ipv6Groups('::127.0.0.1')).toEqual([0, 0, 0, 0, 0, 0, 0x7f00, 1]);
    expect(ipv6Groups('2a00:1450:4001::1')).toEqual([0x2a00, 0x1450, 0x4001, 0, 0, 0, 0, 1]);
    expect(ipv6Groups('1:2:3:4:5:6:7')).toBeNull();
    expect(ipv6Groups('1::2::3')).toBeNull();
  });

  it('accepts public addresses', () => {
    for (const address of ['193.224.70.5', '8.8.8.8', '172.32.0.1', '2a00:1450:4001::1', '::ffff:193.224.70.5', '::ffff:c1e0:4605', '2001:4860:4860::8888']) expect(isPublicAddress(address), address).toBe(true);
    expect(isPublicAddress('not an address')).toBe(false);
  });
});

describe('assertFetchable', () => {
  const resolve = async (host: string) => (host === 'nik.uni-obuda.hu' ? ['193.224.70.5'] : host === 'intra.uni-obuda.hu' ? ['193.224.70.6', '10.0.0.5'] : []);
  const options = { allowedHosts: ['uni-obuda.hu'], resolve };

  it('accepts an allowed https URL that resolves to public addresses', async () => {
    await expect(assertFetchable(new URL('https://nik.uni-obuda.hu/tanulmanyi-ugyek/'), options)).resolves.toEqual(['193.224.70.5']);
  });

  it('refuses other schemes, literal addresses, hosts off the list, private resolutions and credentials', async () => {
    await expect(assertFetchable(new URL('ftp://nik.uni-obuda.hu/x'), options)).rejects.toThrow(RefusedUrlError);
    await expect(assertFetchable(new URL('file:///etc/passwd'), options)).rejects.toThrow(/only http and https/);
    await expect(assertFetchable(new URL('http://127.0.0.1/'), options)).rejects.toThrow(/literal IP/);
    await expect(assertFetchable(new URL('http://[::1]/'), options)).rejects.toThrow(/literal IP/);
    await expect(assertFetchable(new URL('https://example.org/'), options)).rejects.toThrow(/not on the allow-list/);
    await expect(assertFetchable(new URL('https://intra.uni-obuda.hu/'), options)).rejects.toThrow(/private, loopback or link-local/);
    await expect(assertFetchable(new URL('https://nowhere.uni-obuda.hu/'), options)).rejects.toThrow(/does not resolve/);
    await expect(assertFetchable(new URL('https://user:pw@nik.uni-obuda.hu/'), options)).rejects.toThrow(/credentials/);
  });
});
