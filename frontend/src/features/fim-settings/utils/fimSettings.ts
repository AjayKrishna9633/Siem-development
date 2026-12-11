import axios from 'axios';
import type { FimExtras, FimFieldErrors, FimListKind, FimOs } from '../types/fimSettings.types.ts';

export const OS_LABELS: Record<FimOs, string> = { linux: 'Linux', windows: 'Windows' };

export const PLACEHOLDERS: Record<FimOs, Record<FimListKind, string>> = {
  linux: { watch: '/opt/app/config', ignore: '/opt/app/config/cache' },
  windows: { watch: 'C:\\Tools\\Agent', ignore: 'C:\\Tools\\Agent\\logs' },
};

// The checks worth doing before a round trip. The server applies every rule (what may be watched
// or ignored, what would hide SIEMple's paths) and says which entry it refused.
export const quickProblem = (
  path: string,
  existing: string[],
  os: FimOs,
  maxLength: number,
): string | null => {
  const value = path.trim();
  if (!value) return 'Enter a path';
  if (value.length > maxLength) return `A path can be at most ${maxLength} characters`;
  const key = (p: string) => (os === 'windows' ? p.toLowerCase() : p);
  if (existing.some((p) => key(p) === key(value))) return 'This path is already in the list';
  return null;
};

export const sameExtras = (a: FimExtras, b: FimExtras): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

interface IErrorBody {
  code?: string;
  data?: { field?: string; message?: string }[] | null;
}

// The API's 400 answer as messages per entry ("linux.ignore.2") or per list ("linux.watch").
export const fieldErrorsFrom = (err: unknown): FimFieldErrors => {
  if (!axios.isAxiosError<IErrorBody>(err) || err.response?.status !== 400) return {};
  const items = err.response.data?.data;
  if (!Array.isArray(items)) return {};
  const errors: FimFieldErrors = {};
  for (const item of items) {
    if (item.field && item.message && !(item.field in errors)) errors[item.field] = item.message;
  }
  return errors;
};

export const isChangedElsewhere = (err: unknown): boolean =>
  axios.isAxiosError<IErrorBody>(err) &&
  err.response?.status === 409 &&
  err.response.data?.code === 'FIM_SETTINGS_CHANGED_ELSEWHERE';

// Entries still being edited keep their errors when one above them is removed.
export const shiftErrorsAfterRemove = (
  errors: FimFieldErrors,
  os: FimOs,
  kind: FimListKind,
  removed: number,
): FimFieldErrors => {
  const prefix = `${os}.${kind}.`;
  const next: FimFieldErrors = {};
  for (const [field, message] of Object.entries(errors)) {
    if (field === `${os}.${kind}`) continue;
    if (!field.startsWith(prefix)) {
      next[field] = message;
      continue;
    }
    const index = Number(field.slice(prefix.length));
    if (index < removed) next[field] = message;
    if (index > removed) next[`${prefix}${index - 1}`] = message;
  }
  return next;
};
