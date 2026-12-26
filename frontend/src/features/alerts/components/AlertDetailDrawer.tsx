import React from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { CodeChip, SeverityBadge } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { mitreUrl } from '@/features/events/utils/filters.ts';
import type { IAlert, IAlertDetail } from '../types/alert.types.ts';
import { AlertStatusBadge, EscalatedBadge } from './AlertBadges.tsx';
import { AlertActions } from './AlertActions.tsx';
import { AlertNotes } from './AlertNotes.tsx';
import { AlertHistory } from './AlertHistory.tsx';
import { LinkedEvents } from './LinkedEvents.tsx';
import { alertTitle, ruleLabel } from '../utils/workflow.ts';

interface IAlertDetailDrawerProps {
  detail: IAlertDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onChanged: () => void;
}

const ruleSummary = (alert: IAlert): string =>
  alert.rule.level === null ? ruleLabel(alert) : `${ruleLabel(alert)}, level ${alert.rule.level}`;

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[7rem_1fr] gap-3 border-b border-line py-2.5 last:border-0">
    <dt>
      <MonoLabel>{label}</MonoLabel>
    </dt>
    <dd className="min-w-0 break-words text-sm text-ink">{children}</dd>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-3">
    <h3 className="text-sm font-semibold text-ink">{title}</h3>
    {children}
  </section>
);

export const AlertDetailDrawer: React.FC<IAlertDetailDrawerProps> = ({
  detail,
  loading,
  error,
  onClose,
  onChanged,
}) => (
  <Drawer
    label="Alert"
    title={detail ? alertTitle(detail.alert) : 'Alert'}
    description={detail ? ruleSummary(detail.alert) : undefined}
    onClose={onClose}
  >
    {detail ? (
      <AlertDetails detail={detail} onChanged={onChanged} />
    ) : (
      <p
        className={error ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
        role={error ? 'alert' : undefined}
      >
        {error ?? (loading ? 'Loading alert…' : 'This alert could not be found.')}
      </p>
    )}
  </Drawer>
);

const AlertDetails: React.FC<{ detail: IAlertDetail; onChanged: () => void }> = ({
  detail,
  onChanged,
}) => {
  const { alert, notes, events } = detail;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={alert.severity} />
        <AlertStatusBadge status={alert.status} />
        {alert.escalated && <EscalatedBadge />}
      </div>

      <AlertActions alert={alert} onChanged={onChanged} />

      <dl>
        <Row label="Agent">
          {alert.agent.id ? (
            <Link
              to={`/agents/${alert.agent.id}`}
              className="text-ink hover:text-accent hover:underline"
            >
              {alert.agent.name ?? alert.agent.id}
            </Link>
          ) : (
            <span className="text-muted">No agent</span>
          )}
          {alert.agent.id && (
            <span className="ml-2 font-mono text-xs text-muted">{alert.agent.id}</span>
          )}
        </Row>
        <Row label="Rule">
          {alert.source === 'rule' && alert.rule.ref ? (
            <Link
              to={`/rules?rule=${alert.rule.ref}`}
              className="text-ink hover:text-accent hover:underline"
            >
              {ruleLabel(alert)}
            </Link>
          ) : (
            <CodeChip>{alert.rule.id}</CodeChip>
          )}
          {alert.rule.level !== null && (
            <span className="ml-2 text-xs text-muted">level {alert.rule.level}</span>
          )}
        </Row>
        {alert.groupKey !== null && (
          <Row label="Matched on">
            <CodeChip>{alert.groupKey}</CodeChip>
          </Row>
        )}
        <Row label="Events">
          {alert.count}
          <span className="ml-2 text-xs text-muted">grouped into this alert</span>
        </Row>
        <Row label="First seen">
          <LocalTime value={alert.firstSeen} />
        </Row>
        <Row label="Last seen">
          <LocalTime value={alert.lastSeen} />
        </Row>
        <Row label="Assignee">
          {alert.assignee ? alert.assignee.name : <span className="text-muted">Unassigned</span>}
        </Row>
        <Row label="MITRE">
          {alert.rule.mitre.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {alert.rule.mitre.map((id) => {
                const url = mitreUrl(id);
                return url ? (
                  <a
                    key={id}
                    href={url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-mono text-xs text-accent hover:underline"
                  >
                    {id}
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <CodeChip key={id}>{id}</CodeChip>
                );
              })}
            </div>
          ) : (
            <span className="text-muted">—</span>
          )}
        </Row>
      </dl>

      <Section title="Notes">
        <AlertNotes alert={alert} notes={notes} onAdded={onChanged} />
      </Section>

      <Section title="Linked events">
        <LinkedEvents alert={alert} first={events} />
      </Section>

      <Section title="History">
        <AlertHistory alertId={alert.id} version={alert.version} notes={notes.length} />
      </Section>
    </div>
  );
};
