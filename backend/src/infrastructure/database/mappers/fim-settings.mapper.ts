import {
  emptyFimExtras,
  FIM_OSES,
  type FimExtras,
  type IFimSettings,
} from '../../../domain/types/fim-settings.types.ts';
import type { FimSettingsModel } from '../models/fim-settings.model.ts';

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

const field = (value: unknown, key: string): unknown =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined;

// Only lists of strings are taken from the column; anything else reads as empty. Whether each
// path may be used is decided later (usableFimExtras), never trusted from here.
export const toFimExtras = (value: unknown): FimExtras => {
  const extras = emptyFimExtras();
  for (const os of FIM_OSES) {
    const lists = field(value, os);
    extras[os] = { watch: strings(field(lists, 'watch')), ignore: strings(field(lists, 'ignore')) };
  }
  return extras;
};

export const toFimSettings = (
  row: Pick<FimSettingsModel, 'extras' | 'version' | 'updatedBy' | 'updatedAt'>,
): IFimSettings => ({
  extras: toFimExtras(row.extras),
  version: row.version,
  updatedBy: row.updatedBy,
  updatedAt: row.updatedAt,
});
