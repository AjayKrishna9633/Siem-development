const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

// Whether a page cursor's time is one Postgres can read. A cursor comes back from the client, so
// it can hold a day that doesn't exist, which the database would answer with an error.
export const isCursorTime = (value: unknown): value is string => {
  if (typeof value !== 'string' || !TIMESTAMP.test(value)) return false;
  const time = new Date(value);
  // Some impossible days, such as February 30, become a day in the next month.
  return time.getTime() > 0 && time.toISOString().slice(0, 19) === value.slice(0, 19);
};
