import React, { useCallback, useState } from 'react';
import { ArrowUpCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Select } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { useAuthStore } from '@/features/auth';
import { useRemote } from '@/hooks/useRemote.ts';
import { alertsService } from '../api/alertsApi.ts';
import type { AlertStatus, IAlert } from '../types/alert.types.ts';
import { changeErrorMessage } from '../utils/errors.ts';
import {
  canEscalate,
  canSetStatus,
  canWork,
  nextStatuses,
  statusActionLabel,
} from '../utils/workflow.ts';

interface IAlertActionsProps {
  alert: IAlert;
  // Called after every change, and after a 409, so the drawer and list show the latest.
  onChanged: () => void;
}

const UNASSIGNED = '';

export const AlertActions: React.FC<IAlertActionsProps> = ({ alert, onChanged }) => {
  const user = useAuthStore((s) => s.user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statuses = nextStatuses(alert.status).filter((to) => canSetStatus(user, alert, to));
  const mayAssign = canWork(user, alert);
  const mayEscalate = canEscalate(user, alert);

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
    } catch (err) {
      setError(changeErrorMessage(err));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  if (statuses.length === 0 && !mayAssign && !mayEscalate) {
    return (
      <p className="text-xs text-muted">
        {alert.escalated
          ? 'This alert is escalated: only Tier 2 analysts and administrators can work it.'
          : 'You can view this alert but not change it.'}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {(statuses.length > 0 || mayEscalate) && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Change status">
          {statuses.map((to: AlertStatus) => (
            <Button
              key={to}
              size="sm"
              variant={to === 'false_positive' ? 'outline' : 'secondary'}
              disabled={busy}
              onClick={() => run(() => alertsService.changeStatus(alert.id, to, alert.version))}
            >
              {statusActionLabel(alert.status, to)}
            </Button>
          ))}
          {mayEscalate && (
            <Button
              size="sm"
              variant="danger"
              icon={<ArrowUpCircle className="size-3.5" />}
              disabled={busy}
              onClick={() => run(() => alertsService.escalate(alert.id, alert.version))}
            >
              Escalate
            </Button>
          )}
        </div>
      )}
      {mayAssign && (
        <AssigneePicker
          alert={alert}
          busy={busy}
          onAssign={(assigneeId) =>
            run(() => alertsService.assign(alert.id, assigneeId, alert.version))
          }
        />
      )}
      {error && (
        <p role="alert" className="text-xs text-high">
          {error}
        </p>
      )}
    </div>
  );
};

const AssigneePicker: React.FC<{
  alert: IAlert;
  busy: boolean;
  onAssign: (assigneeId: string | null) => void;
}> = ({ alert, busy, onAssign }) => {
  const fetchAssignees = useCallback(() => alertsService.assignees(), []);
  const { data } = useRemote(fetchAssignees, 'Failed to load the people alerts can go to.');
  const options = (data ?? []).filter((u) => !alert.escalated || u.canWorkEscalated);
  const current = alert.assignee?.id ?? UNASSIGNED;
  // The current assignee stays listed even if they could no longer take it.
  const missing = alert.assignee && !options.some((o) => o.id === alert.assignee?.id);

  return (
    <label className="flex items-center gap-2">
      <MonoLabel>Assignee:</MonoLabel>
      <Select
        aria-label="Assignee"
        value={current}
        disabled={busy || !data}
        onChange={(e) => onAssign(e.target.value === UNASSIGNED ? null : e.target.value)}
        className="w-56 [&_select]:h-8 [&_select]:text-xs"
      >
        <option value={UNASSIGNED}>Unassigned</option>
        {missing && alert.assignee && (
          <option value={alert.assignee.id}>{alert.assignee.name}</option>
        )}
        {options.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </Select>
    </label>
  );
};
