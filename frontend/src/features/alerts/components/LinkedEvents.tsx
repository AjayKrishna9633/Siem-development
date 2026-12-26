import React from 'react';
import { Link } from 'react-router';
import { auditRangePath } from '@/features/audit';
import { can, useAuthStore } from '@/features/auth';
import { useRule } from '@/features/rules';
import type { IAlert, IAlertEventPage } from '../types/alert.types.ts';
import { AlertEventsList } from './AlertEventsList.tsx';

interface ILinkedEventsProps {
  alert: IAlert;
  first: IAlertEventPage;
}

export const LinkedEvents: React.FC<ILinkedEventsProps> = ({ alert, first }) => {
  const mayCountAudit = alert.source === 'rule' && first.items.length === 0;
  if (mayCountAudit && alert.rule.ref) {
    return <NoLinkedEvents alert={alert} ruleId={alert.rule.ref} first={first} />;
  }
  return <AlertEventsList key={`${alert.id}:${alert.count}`} alertId={alert.id} first={first} />;
};

// The alert doesn't say what its rule reads, so the rule is asked. If that fails, this is an alert
// with no linked events like any other.
const NoLinkedEvents: React.FC<ILinkedEventsProps & { ruleId: string }> = ({
  alert,
  ruleId,
  first,
}) => {
  const user = useAuthStore((s) => s.user);
  const { rule, loading } = useRule(ruleId);
  if (loading && !rule) return <p className="font-mono text-xs text-muted">Loading…</p>;
  if (rule?.source !== 'audit') return <AlertEventsList alertId={alert.id} first={first} />;
  return (
    <div className="space-y-2 text-sm text-muted">
      <p>
        This rule counts audit log entries, so there are no linked events:{' '}
        {alert.count === 1 ? '1 entry' : `${alert.count} entries`} counted.
      </p>
      {can(user, 'audit.view') && (
        <Link
          to={auditRangePath(alert.firstSeen, alert.lastSeen)}
          className="inline-block text-accent hover:underline"
        >
          Open the audit log for that time
        </Link>
      )}
    </div>
  );
};
