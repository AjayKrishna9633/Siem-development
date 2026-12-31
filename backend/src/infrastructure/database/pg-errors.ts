const QUERY_CANCELED = '57014';

// A query that ran into statement_timeout.
export const isStatementTimeout = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === QUERY_CANCELED;
