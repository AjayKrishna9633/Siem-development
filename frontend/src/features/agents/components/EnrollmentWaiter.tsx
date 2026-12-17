import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Circle, CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Panel } from '@/components/ui/Panel.tsx';
import { useEnrollmentPolling } from '../hooks/useEnrollmentPolling.ts';
import { NOT_CONNECTED_TIPS, NOT_REGISTERED_TIPS } from '../constants/enrollment.ts';
import { AgentStatusBadge } from './AgentStatusBadge.tsx';
import { InstallOutcome, type IInstallHelp } from './InstallOutcome.tsx';
import type { IAgent } from '../types/agent.types.ts';

interface IEnrollmentWaiterProps {
  since: string;
  agentName: string | null;
  // What the person at the machine needs when the install does not go through. Omitted, no help
  // for install errors is offered.
  help?: IInstallHelp;
}

const Detail: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <dt className="font-mono text-[11px] uppercase tracking-[0.5px] text-muted">{label}</dt>
    <dd className="mt-0.5 text-sm text-ink">{value}</dd>
  </div>
);

const Connected: React.FC<{ agent: IAgent }> = ({ agent }) => (
  <Panel className="space-y-4 border-success/40 p-5" role="status">
    <div className="flex items-center gap-2 text-success">
      <CircleCheck className="size-5" />
      <h2 className="text-base font-medium">Connected</h2>
    </div>
    <dl className="grid gap-4 sm:grid-cols-4">
      <Detail label="Name" value={agent.name} />
      <Detail
        label="Operating system"
        value={[agent.os.name, agent.os.version].filter(Boolean).join(' ') || '—'}
      />
      <Detail label="IP" value={<span className="font-mono text-xs">{agent.ip ?? '—'}</span>} />
      <Detail label="Version" value={agent.version ?? '—'} />
    </dl>
    <Link
      to={`/agents?agent=${encodeURIComponent(agent.wazuhId)}`}
      className="inline-block text-sm text-accent hover:underline"
    >
      View the agent in Agents
    </Link>
  </Panel>
);

// Slow downloads are the usual reason for a long wait, so say so once it has been a while.
const SLOW_HINT_AFTER_SECONDS = 45;

const formatElapsed = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

// Counts from when it mounts, and the waiter is keyed per command, so each command starts at 0:00.
const useElapsedSeconds = () => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds;
};

type StageState = 'done' | 'active' | 'pending';

const STAGE_ICON: Readonly<Record<StageState, React.ReactNode>> = {
  done: <CircleCheck className="size-4 text-success" />,
  active: <LoaderCircle className="size-4 animate-working text-accent" />,
  pending: <Circle className="size-4 text-subtle" />,
};

const Stage: React.FC<{ state: StageState; title: string; detail: string }> = ({
  state,
  title,
  detail,
}) => (
  <li aria-current={state === 'active' ? 'step' : undefined} className="flex items-start gap-3">
    <span className="mt-0.5 shrink-0" aria-hidden>
      {STAGE_ICON[state]}
    </span>
    <div>
      <p className={state === 'pending' ? 'text-sm text-subtle' : 'text-sm text-ink'}>{title}</p>
      <p className="text-xs text-muted">{detail}</p>
    </div>
  </li>
);

// A moving icon, a sliding bar, a clock and the current stage, so a wait of a few minutes never
// looks like a frozen page.
const ConnectingPanel: React.FC<{
  agent: IAgent | null;
  agentName: string | null;
  error: string | null;
  allowSlowHint: boolean;
}> = ({ agent, agentName, error, allowSlowHint }) => {
  const elapsed = useElapsedSeconds();
  return (
    <Panel className="space-y-5 p-5">
      <div className="flex items-center gap-4">
        <span className="relative flex size-12 shrink-0 items-center justify-center" aria-hidden>
          <span className="absolute inset-0 rounded-full bg-accent/15 motion-safe:animate-ping" />
          <span className="absolute inset-0 rounded-full border border-accent/30" />
          <LoaderCircle className="size-7 animate-working text-accent" />
        </span>
        <div className="min-w-0 flex-1 space-y-1" role="status">
          <h2 className="text-base font-medium text-ink">
            {agent ? 'Agent registered, connecting...' : 'Waiting for agent...'}
          </h2>
          {agent ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              {agent.name} has enrolled and is connecting <AgentStatusBadge status={agent.status} />
            </p>
          ) : (
            <p className="text-sm text-muted">
              {agentName
                ? `Checking every few seconds for ${agentName}.`
                : 'Checking every few seconds for a newly enrolled agent.'}
            </p>
          )}
          {error && <p className="text-sm text-high">{error}</p>}
        </div>
        <span className="font-mono text-xs tabular-nums text-muted" aria-hidden>
          {formatElapsed(elapsed)}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label="Waiting for the agent to connect"
        className="h-1 overflow-hidden rounded-full bg-raised"
      >
        <div className="h-full w-1/3 rounded-full bg-accent animate-indeterminate" />
      </div>

      <ol aria-label="Connection progress" className="space-y-3">
        <Stage
          state={agent ? 'done' : 'active'}
          title="Install and register"
          detail={
            agent
              ? 'The agent is installed and registered with SIEMple.'
              : 'Downloading and installing on the machine, then registering with SIEMple.'
          }
        />
        <Stage
          state={agent ? 'active' : 'pending'}
          title="Connect"
          detail={
            agent
              ? 'Registered. Waiting for it to start reporting in.'
              : 'Starts once the agent has registered.'
          }
        />
      </ol>

      {allowSlowHint && elapsed >= SLOW_HINT_AFTER_SECONDS && (
        <p className="text-xs text-muted">
          Still working. Downloading the installer can take a few minutes on a slow connection, so
          there is no need to run the command again.
        </p>
      )}
    </Panel>
  );
};

export const EnrollmentWaiter: React.FC<IEnrollmentWaiterProps> = ({ since, agentName, help }) => {
  const [target] = useState(() => ({ since, agentName }));
  const { agent, connected, timedOut, error } = useEnrollmentPolling(target);

  if (connected && agent) return <Connected agent={agent} />;

  return (
    <div className="space-y-4">
      <ConnectingPanel
        agent={agent}
        agentName={agentName}
        error={error}
        allowSlowHint={!timedOut && !agent}
      />

      {help && !agent && <InstallOutcome help={help} />}

      {timedOut && (
        <Panel className="space-y-3 border-high/40 p-5">
          <div className="flex items-center gap-2 text-high">
            <TriangleAlert className="size-5" />
            <h2 className="text-base font-medium">
              {agent
                ? "The agent registered but hasn't connected yet"
                : "The agent hasn't connected yet"}
            </h2>
          </div>
          <p className="text-sm text-muted">
            {agent
              ? 'Still checking. It reached the server to register, so the address and the enrollment password are fine. These are the usual reasons it does not connect:'
              : "Still checking. These are the usual reasons an agent doesn't appear:"}
          </p>
          <ul className="space-y-2.5">
            {(agent ? NOT_CONNECTED_TIPS : NOT_REGISTERED_TIPS).map((tip) => (
              <li key={tip.title} className="text-sm">
                <span className="font-medium text-ink">{tip.title}.</span>{' '}
                <span className="text-muted">{tip.detail}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
};
