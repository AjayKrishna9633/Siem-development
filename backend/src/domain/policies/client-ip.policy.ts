// On a dual-stack socket an IPv4 client shows as ::ffff:a.b.c.d. Both the API and the enrollment
// service store it as a.b.c.d, so one client reads the same in the audit log wherever it acted.
const IPV4_MAPPED = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i;

export const normalizeClientIp = (ip: string | null | undefined): string | null => {
  if (!ip) return null;
  return IPV4_MAPPED.exec(ip)?.[1] ?? ip;
};
