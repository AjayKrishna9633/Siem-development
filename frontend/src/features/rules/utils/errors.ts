import axios from 'axios';
import { apiErrorMessage } from '@/lib/errors.ts';

const codeOf = (err: unknown): string | undefined =>
  axios.isAxiosError<{ code?: string }>(err) ? err.response?.data?.code : undefined;

// Several problems answer 409, so go by the code, never by the status.
export const isStale = (err: unknown): boolean => codeOf(err) === 'RULE_CHANGED_ELSEWHERE';
export const isArchivedError = (err: unknown): boolean => codeOf(err) === 'RULE_ARCHIVED';
export const isNameTaken = (err: unknown): boolean => codeOf(err) === 'RULE_NAME_TAKEN';

export const actionErrorMessage = (err: unknown): string =>
  isStale(err)
    ? 'Someone else changed this rule. It now shows their change: check it, then try again.'
    : apiErrorMessage(err, 'The change could not be saved.');

// The server names the field: "conditions.1.value", or "mitreIds.0" for one item of a list.
export const fieldErrorsFrom = (err: unknown): Record<string, string> => {
  if (!axios.isAxiosError<{ data?: unknown }>(err)) return {};
  const issues = err.response?.data?.data;
  if (!Array.isArray(issues)) return {};
  const errors: Record<string, string> = {};
  for (const issue of issues as { field?: string; message?: string }[]) {
    if (!issue.field || !issue.message) continue;
    const path =
      /^(conditions\.\d+\.(?:field|op|value)|[A-Za-z]+)/.exec(issue.field)?.[0] ?? issue.field;
    errors[path] ??= issue.message;
  }
  return errors;
};
