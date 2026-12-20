import { MESSAGE_LAYOUT } from '../../../domain/constants/message-layout.ts';

// "2026-12-12 09:00 UTC" from a stored time. Anything that isn't a time is shown as it came.
export const formatUtc = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
};

export const trimText = (text: string, max: number = MESSAGE_LAYOUT.DESCRIPTION_MAX): string =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}${MESSAGE_LAYOUT.ELLIPSIS}`;

export const capitalize = (text: string): string =>
  text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}`;

// "…the system." read in the middle of a line gives "system., on host": drop the final stop.
export const withoutFinalStop = (text: string): string => text.replace(/\.+$/, '');
