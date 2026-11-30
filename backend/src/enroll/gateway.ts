import { readFileSync } from 'node:fs';

// The container's default gateway, from /proc/net/route. When client connections arrive from
// this address, Docker is forwarding them (Docker Desktop does this for published ports), so the
// service can't see real client IPs.

// /proc/net/route lists the gateway as 8 hex digits in little-endian order: 0100A8C0 = 192.168.0.1.
const hexToIpv4 = (hex: string): string | null => {
  if (!/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const bytes = [6, 4, 2, 0].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return bytes.join('.');
};

export const parseDefaultGateway = (routeTable: string): string | null => {
  for (const line of routeTable.split('\n').slice(1)) {
    const [, destination, gateway] = line.trim().split(/\s+/);
    if (destination === '00000000' && gateway && gateway !== '00000000') return hexToIpv4(gateway);
  }
  return null;
};

// Null outside Linux, or where /proc isn't readable.
export const readDefaultGateway = (): string | null => {
  try {
    return parseDefaultGateway(readFileSync('/proc/net/route', 'utf8'));
  } catch {
    return null;
  }
};
