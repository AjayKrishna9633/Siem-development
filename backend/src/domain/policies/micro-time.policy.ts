// Database times as whole microseconds. They fit a JS number exactly (until the year 2255), while
// a Date would round them to milliseconds.

export const MICROS_PER_MINUTE = 60_000_000;

const UTC_MICROS = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d{6})Z$/;

// From the text our queries return, e.g. 2026-12-12T10:00:00.123456Z.
export const microsOf = (text: string): number => {
  const [, seconds, fraction] = UTC_MICROS.exec(text) ?? [];
  if (!seconds || !fraction) throw new Error('Expected a UTC time with microseconds');
  // Only whole seconds go through Date.
  return Date.parse(`${seconds}Z`) * 1000 + Number(fraction);
};

export const microsText = (micros: number): string => {
  const seconds = Math.floor(micros / 1_000_000);
  const fraction = String(micros - seconds * 1_000_000).padStart(6, '0');
  return `${new Date(seconds * 1000).toISOString().slice(0, 19)}.${fraction}Z`;
};
