export const DASH = '—';

export const orDash = (value: string | number | null | undefined): string =>
  value === null || value === undefined || value === '' ? DASH : String(value);

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

// 1024-based, as the OS tools show memory: 8 GB of RAM reads as 8 GB, not 8.6.
export const formatBytes = (bytes: number | null | undefined): string => {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return DASH;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
};

export const formatCount = (value: number | null | undefined): string =>
  value === null || value === undefined ? DASH : value.toLocaleString();

// The same rules the API applies (checked against Wazuh), so the user sees why at once instead of
// after a round trip. Null when the text is fine.
const ALLOWED = /^[\p{L}\p{N} ._\-:/\\+,()@~#'"<>=[\]]+$/u;
export const SEARCH_MAX = 100;

export const searchProblem = (text: string): string | null => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.length > SEARCH_MAX) return `Search can be up to ${SEARCH_MAX} characters.`;
  if (trimmed.startsWith('-')) return "Search can't start with a hyphen.";
  if (!ALLOWED.test(trimmed)) return "Search can't use ; & * | ^ or %.";
  return null;
};
