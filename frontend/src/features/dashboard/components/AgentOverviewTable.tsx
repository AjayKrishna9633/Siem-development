import React from 'react';
import { Link } from 'react-router';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { AgentStatusBadge } from '@/features/agents';
import { SCORE_TEXT, scoreBand } from '@/features/sca';
import { cn } from '@/lib/cn.ts';
import { severityText, type Severity } from '@/lib/severity.ts';
import type { IOverviewAgent } from '../types/dashboard.types.ts';
import { agentEventsPath, agentPath, agentScorePath, alertsPath } from '../utils/links.ts';

const SEVERITIES: { key: Severity; label: string }[] = [
  { key: 'critical', label: 'Critical' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];
const COLUMNS = SEVERITIES.length + 5;

const counted = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

// "relative" keeps the hidden text inside the table's scroll box; without it a phone scrolls the
// whole page sideways.
const Dash: React.FC<{ meaning: string }> = ({ meaning }) => (
  <span className="relative text-subtle" title={meaning}>
    <span aria-hidden>—</span>
    <span className="sr-only">{meaning}</span>
  </span>
);

const CountLink: React.FC<{ count: number; to: string; label: string; className?: string }> = ({
  count,
  to,
  label,
  className,
}) =>
  count === 0 ? (
    <Dash meaning="0" />
  ) : (
    <Link to={to} aria-label={label} className={cn('hover:underline', className)}>
      {count.toLocaleString()}
    </Link>
  );

// Compares the policy the score comes from with itself: the lowest score of a week ago may have been
// another policy's.
const WeekChange: React.FC<{ sca: NonNullable<IOverviewAgent['sca']> }> = ({ sca }) => {
  const policy = sca.policies.find((p) => p.score === sca.score);
  if (!policy || policy.score === null || policy.scoreWeekAgo === null) return null;
  const change = policy.score - policy.scoreWeekAgo;
  if (change === 0) return null;
  return (
    <p className={cn('whitespace-nowrap text-xs', change < 0 ? 'text-high' : 'text-success')}>
      {change < 0 ? 'down' : 'up'} {Math.abs(change)} in 7 days
    </p>
  );
};

const Score: React.FC<{ agent: IOverviewAgent }> = ({ agent: { wazuhId, name, sca } }) => {
  if (!sca) return <Dash meaning="No result in the last 2 hours" />;
  if (sca.score === null) return <Dash meaning="No score: no check applied to this agent" />;
  return (
    <>
      <Link
        to={agentScorePath(wazuhId)}
        aria-label={`Configuration score of ${name}: ${sca.score}%`}
        className={cn('hover:underline', SCORE_TEXT[scoreBand(sca.score)])}
      >
        {sca.score}%
      </Link>
      <WeekChange sca={sca} />
      {sca.policies.length > 1 && (
        <p className="whitespace-nowrap text-xs text-muted">lowest of {sca.policies.length}</p>
      )}
    </>
  );
};

export const AgentOverviewTable: React.FC<{ agents: IOverviewAgent[]; loading: boolean }> = ({
  agents,
  loading,
}) => (
  <Table>
    <THead>
      <tr>
        <Th>Agent</Th>
        <Th>Status</Th>
        {SEVERITIES.map(({ key, label }) => (
          <Th key={key} className="text-right">
            {label}
          </Th>
        ))}
        <Th className="text-right">Events 24h</Th>
        <Th className="text-right">Config score</Th>
        <Th>Last seen</Th>
      </tr>
    </THead>
    <tbody>
      {loading ? (
        <TableStatusRow colSpan={COLUMNS} mono>
          LOADING AGENTS...
        </TableStatusRow>
      ) : (
        agents.map((agent) => (
          <Tr key={agent.wazuhId}>
            <Td>
              <Link
                to={agentPath(agent.wazuhId)}
                className="whitespace-nowrap font-medium text-ink hover:text-accent hover:underline"
              >
                {agent.name}
              </Link>
              {agent.osName && <p className="text-xs text-muted">{agent.osName}</p>}
            </Td>
            <Td className="whitespace-nowrap">
              <AgentStatusBadge status={agent.status} />
            </Td>
            {SEVERITIES.map(({ key }) => (
              <Td key={key} className="text-right tabular-nums">
                <CountLink
                  count={agent.openAlerts[key]}
                  to={alertsPath(key, agent.wazuhId)}
                  label={`${counted(agent.openAlerts[key], `open ${key} alert`)} on ${agent.name}`}
                  className={severityText[key]}
                />
              </Td>
            ))}
            <Td className="text-right tabular-nums">
              <CountLink
                count={agent.events24h}
                to={agentEventsPath(agent.wazuhId)}
                label={`${counted(agent.events24h, 'event')} from ${agent.name} in 24 hours`}
              />
            </Td>
            <Td className="text-right tabular-nums">
              <Score agent={agent} />
            </Td>
            <Td className="whitespace-nowrap">
              <LocalTime value={agent.lastKeepAliveAt} empty="Never" />
            </Td>
          </Tr>
        ))
      )}
    </tbody>
  </Table>
);
