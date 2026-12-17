import React, { useState } from 'react';
import { Panel } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { cn } from '@/lib/cn.ts';
import { INSTALL_ERRORS, type IInstallError } from '../constants/enrollment.ts';
import { agentLogCommand, uninstallCommandForOs } from '../utils/installHelp.ts';
import { CommandBlock } from './CommandBlock.tsx';
import type { AgentOs } from '../types/agent.types.ts';

export interface IInstallHelp {
  os: AgentOs;
  connectivityCheck: string;
  onShowCommand: () => void;
}

type Outcome = 'ok' | 'error' | 'not-run';

const OUTCOMES: readonly { value: Outcome; label: string }[] = [
  { value: 'ok', label: 'It said "Wazuh agent installed and started"' },
  { value: 'error', label: 'It showed an error' },
  { value: 'not-run', label: "I haven't run it yet" },
];

const choiceClass = (selected: boolean) =>
  cn(
    'rounded border px-3 py-2 text-left text-sm transition-colors',
    selected
      ? 'border-accent/60 bg-accent/5 text-ink'
      : 'border-line-strong bg-canvas text-muted hover:border-accent/40 hover:text-ink',
  );

const ErrorHelp: React.FC<{ error: IInstallError; help: IInstallHelp }> = ({ error, help }) => {
  const commands =
    error.show === 'uninstall'
      ? uninstallCommandForOs(help.os)
      : error.show === 'log'
        ? [agentLogCommand(help.os)]
        : error.show === 'connectivity'
          ? [{ label: 'Connectivity check', command: help.connectivityCheck }]
          : [];
  return (
    <div className="space-y-2 rounded border border-line-strong p-3 text-sm">
      <p className="text-muted">
        <span className="font-medium text-ink">Cause.</span> {error.cause}
      </p>
      <p className="text-muted">
        <span className="font-medium text-ink">Fix.</span> {error.fix}
      </p>
      {commands.map((c) => (
        <CommandBlock key={c.label} label={c.label} command={c.command} />
      ))}
    </div>
  );
};

// The page can only see the server's side of an install. This asks the person at the machine what
// the command printed, and turns the answer into the fix for that failure.
export const InstallOutcome: React.FC<{ help: IInstallHelp }> = ({ help }) => {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const errors = INSTALL_ERRORS.filter((e) => !e.windowsOnly || help.os === 'windows');
  const chosen = errors.find((e) => e.message === message) ?? null;

  return (
    <Panel className="space-y-4 p-5">
      <h2 className="text-sm font-medium text-ink">What did the command print on the machine?</h2>
      <div role="group" aria-label="What the command printed" className="grid gap-2 sm:grid-cols-3">
        {OUTCOMES.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={outcome === o.value}
            onClick={() => setOutcome(o.value)}
            className={choiceClass(outcome === o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>

      {outcome === 'ok' && (
        <p className="text-sm text-muted">
          Good, the agent is installed. It should show up here within a minute. If it does not, the
          tips below list what to check once it has registered.
        </p>
      )}

      {outcome === 'not-run' && (
        <div className="space-y-2 text-sm text-muted">
          <p>Nothing can show up until the command has run on the machine.</p>
          <Button size="sm" onClick={help.onShowCommand}>
            Show the command again
          </Button>
        </div>
      )}

      {outcome === 'error' && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Which message did it show?</p>
          <div role="group" aria-label="Error message" className="grid gap-2">
            {errors.map((e) => (
              <button
                key={e.message}
                type="button"
                aria-pressed={message === e.message}
                onClick={() => setMessage(e.message)}
                className={cn(choiceClass(message === e.message), 'font-mono text-xs')}
              >
                {e.message}
              </button>
            ))}
          </div>
          {chosen && <ErrorHelp error={chosen} help={help} />}
        </div>
      )}
    </Panel>
  );
};
