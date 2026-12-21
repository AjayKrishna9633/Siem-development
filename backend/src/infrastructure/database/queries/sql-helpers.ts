// Makes %, _ and \ match themselves in a LIKE pattern.
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

// Microsecond UTC text, so a time used as a cursor round-trips exactly.
export const utcText = (column: string): string =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
