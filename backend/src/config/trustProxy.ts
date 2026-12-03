import { ipKeyGenerator } from 'express-rate-limit';
import type { Request } from 'express';

/**
 * Value accepted by Express's `trust proxy` setting that this app allows:
 * - `false`: trust no proxy, so `req.ip` is the socket address (local development default).
 * - a hop count, e.g. `1` behind Azure App Service, whose front end appends the
 *   client address to `X-Forwarded-For`.
 * - a comma-separated list of proxy addresses/subnets or Express names
 *   (`loopback`, `linklocal`, `uniquelocal`).
 *
 * `true` is deliberately rejected: it trusts the left-most `X-Forwarded-For`
 * entry, which any client can set, so anyone could bypass IP rate limits.
 */
export type TrustProxySetting = false | number | string[];

export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = (raw ?? '').trim();

  if (value === '' || value.toLowerCase() === 'false' || value === '0') {
    return false;
  }

  if (value.toLowerCase() === 'true') {
    throw new Error(
      "TRUST_PROXY=true is not allowed: it lets clients spoof their IP via X-Forwarded-For. " +
        'Use a hop count (1 for Azure App Service) or a list of proxy addresses.'
    );
  }

  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (!Number.isSafeInteger(hops) || hops > 10) {
      throw new Error(`TRUST_PROXY hop count must be between 0 and 10, got "${value}".`);
    }
    return hops;
  }

  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    return false;
  }
  return entries;
}

/**
 * Some Azure front ends report the client as `IP:port` in `X-Forwarded-For`,
 * which Express passes through to `req.ip`. The source port changes per
 * connection, so it must be removed or every request would get its own
 * rate-limit bucket.
 */
export function stripPort(ip: string): string {
  // [IPv6]:port
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) {
    return bracketed[1];
  }
  // IPv4:port (a bare IPv6 address has more than one colon, so it is left alone)
  const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  if (ipv4WithPort) {
    return ipv4WithPort[1];
  }
  return ip;
}

/** Rate-limit key: the client IP without any port, with IPv6 grouped by /56 subnet. */
export function clientIpKey(req: Request): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return ipKeyGenerator(stripPort(ip));
}
