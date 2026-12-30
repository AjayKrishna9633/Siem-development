import { can, type IUser } from '@/features/auth';
import type { IRule } from '../types/rule.types.ts';

export const AUDIT_SOURCE_REASON = 'Rules over the audit log need permission to view it.';

export const AUDIT_TEST_REASON =
  'Testing a rule over the audit log needs permission to view that log.';

export interface IRuleAccess {
  toggle: boolean;
  // Whether to offer the buttons at all, and why they are off when they are.
  edit: boolean;
  archive: boolean;
  blocked: string | null;
}

// What the server would accept from this person; it checks again on every change.
export const ruleAccess = (user: IUser | null, rule: IRule): IRuleAccess => {
  const edits = can(user, 'rules.edit') && !rule.archivedAt;
  const needsAudit = !rule.builtin && rule.source === 'audit' && !can(user, 'audit.view');
  return {
    toggle: edits,
    edit: edits,
    archive: edits && !rule.builtin,
    blocked: needsAudit ? AUDIT_SOURCE_REASON : null,
  };
};
