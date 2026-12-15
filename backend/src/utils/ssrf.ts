import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from '../middleware/errorHandler';

export interface DnsLookupAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupAddress[]>;

export interface SsrfValidationOptions {
  allowHttp?: boolean;
  dnsLookup?: DnsLookupFn;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'] as const;

function isBlockedIpv4(ip: string): boolean {
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b] = octets;

  // 0.0.0.0/8 (this network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-Grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local and cloud instance metadata e.g. 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 (RFC 1918 private)
  if (a === 192 && b === 168) return true;
  // 224.0.0.0/4 (Multicast) and 240.0.0.0/4 (Reserved / Broadcast)
  if (a >= 224) return true;

  return false;
}

function parseMappedIpv4FromIpv6(ip: string): string | null {
  const lower = ip.toLowerCase();
  if (!lower.startsWith('::ffff:')) {
    return null;
  }

  const suffix = lower.slice('::ffff:'.length);
  if (net.isIP(suffix) === 4) {
    return suffix;
  }

  const hexParts = suffix.split(':');
  if (hexParts.length === 2) {
    const high = Number.parseInt(hexParts[0], 16);
    const low = Number.parseInt(hexParts[1], 16);
    if (!Number.isNaN(high) && !Number.isNaN(low)) {
      return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
    }
  }

  return null;
}

function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.split('%')[0].toLowerCase();

  const mappedIpv4 = parseMappedIpv4FromIpv6(ip);
  if (mappedIpv4) {
    return isBlockedIpv4(mappedIpv4);
  }

  // Loopback (::1) and unspecified (::)
  if (ip === '::1' || ip === '::' || /^0(:0){0,7}$/.test(ip) || /^0(:0){6,7}:1$/.test(ip)) {
    return true;
  }

  // Unique local addresses (fc00::/7)
  if (/^f[cd][0-9a-f]{2}:/.test(ip)) {
    return true;
  }

  // Link-local addresses (fe80::/10)
  if (/^fe[89ab][0-9a-f]:/.test(ip)) {
    return true;
  }

  // Multicast (ff00::/8)
  if (/^ff[0-9a-f]{2}:/.test(ip)) {
    return true;
  }

  return false;
}

// Check if an IP address is private, localhost, metadata, or reserved.
export function isBlockedIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    return isBlockedIpv6(ip);
  }
  return true;
}

async function defaultDnsLookup(hostname: string): Promise<DnsLookupAddress[]> {
  return dns.lookup(hostname, { all: true });
}

// Check outbound URLs and block SSRF attacks targeting localhost, private IPs, and metadata addresses.
export async function validateSafeOutboundUrl(
  rawUrl: string,
  options: SsrfValidationOptions = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError('Invalid outbound URL format', 400, 'UNSAFE_URL');
  }

  const allowHttp = options.allowHttp ?? process.env.NODE_ENV !== 'production';
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError('Outbound URL must use http:// or https://', 400, 'UNSAFE_URL');
  }

  if (parsed.protocol === 'http:' && !allowHttp) {
    throw new AppError('Only HTTPS outbound URLs are allowed in production', 400, 'UNSAFE_URL');
  }

  if (parsed.username || parsed.password) {
    throw new AppError('Outbound URL must not contain embedded credentials', 400, 'UNSAFE_URL');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) {
    throw new AppError('Outbound URL must include a hostname', 400, 'UNSAFE_URL');
  }

  if (
    hostname === 'localhost' ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new AppError(
      'Outbound requests to localhost or internal hostnames are blocked',
      400,
      'UNSAFE_URL'
    );
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new AppError(
        'Outbound requests to private, loopback, or metadata IP addresses are blocked',
        400,
        'UNSAFE_URL'
      );
    }
    return parsed;
  }

  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;
  let resolved: DnsLookupAddress[];
  try {
    resolved = await dnsLookup(hostname);
  } catch {
    throw new AppError('Target hostname could not be resolved safely', 400, 'UNSAFE_URL');
  }

  if (resolved.length === 0) {
    throw new AppError('Target hostname did not resolve to any IP address', 400, 'UNSAFE_URL');
  }

  for (const record of resolved) {
    if (isBlockedIpAddress(record.address)) {
      throw new AppError(
        'Outbound requests resolving to private, loopback, or metadata IP addresses are blocked',
        400,
        'UNSAFE_URL'
      );
    }
  }

  return parsed;
}
