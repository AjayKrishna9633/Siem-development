import React, { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Field, Input } from '@/components/ui/Form.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { agentsService } from '../../api/agentsApi.ts';
import { CommandBlock } from '../CommandBlock.tsx';
import { uninstallCommandsFor } from '../../utils/uninstallCommands.ts';
import type { IAgentDetail, IRemovedAgent } from '../../types/agent.types.ts';

interface IRemoveAgentDialogProps {
  agent: IAgentDetail;
  onCancel: () => void;
  onRemoved: (removed: IRemovedAgent) => void;
}

// Asks for the agent's name before removing it, and says what removal does and doesn't do.
export const RemoveAgentDialog: React.FC<IRemoveAgentDialogProps> = ({
  agent,
  onCancel,
  onRemoved,
}) => {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const commands = uninstallCommandsFor(agent.os.platform);

  const remove = async () => {
    setError(null);
    try {
      onRemoved(await agentsService.remove(agent.wazuhId));
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Couldn't remove the agent."));
    }
  };

  return (
    <ConfirmDialog
      title={`Remove ${agent.name}?`}
      confirmLabel="Remove agent"
      size="md"
      confirmDisabled={typed !== agent.name}
      onConfirm={remove}
      onCancel={onCancel}
    >
      {agent.status === 'active' && (
        <p
          role="alert"
          className="rounded border border-critical/40 bg-critical/10 px-3 py-2 text-critical"
        >
          This agent is connected and sending events now. They stop as soon as it's removed.
        </p>
      )}
      <p>
        Wazuh forgets the agent and its key, so it can't send events any more. Its events and file
        changes stay in SIEMple until normal retention.
      </p>
      {agent.installedWithLink ? (
        <p>Installed from a one-time link: it can't register again by itself.</p>
      ) : (
        <p className="text-high">
          Installed with the install command: it registers again by itself within about a minute, as
          a new agent with the same name, unless you uninstall it first. Uninstall, then remove.
        </p>
      )}
      <p>
        Removing doesn't uninstall the agent software. To do that, run this on the host. It also
        deletes the files the uninstaller leaves behind, which would otherwise make a new install
        fail with "already installed", and it prints "Wazuh agent removed" when it is done.
      </p>
      <div className="space-y-2">
        {commands.map((c) => (
          <CommandBlock key={c.label} label={c.label} command={c.command} />
        ))}
      </div>
      <div className="pt-2">
        <Field label={`Type ${agent.name} to confirm`}>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
};
