import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Panel, PanelHeader } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { RemoveAgentDialog } from './RemoveAgentDialog.tsx';
import type { IAgentDetail, IRemovedAgent } from '../../types/agent.types.ts';

// Shown to admins (agents.manage) at the bottom of the agent detail page.
export const AgentDangerZone: React.FC<{ agent: IAgentDetail }> = ({ agent }) => {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);

  const removed = (result: IRemovedAgent) => {
    toast.success(`Removed ${result.name}. Uninstall the agent software on the host.`);
    void navigate('/agents');
  };

  return (
    <Panel className="border-critical/40">
      <PanelHeader title="Danger zone" className="border-critical/30" />
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="max-w-prose text-sm text-muted">
          Remove this agent from Wazuh. It stops sending events; what it already sent is kept.
        </p>
        <Button
          variant="danger"
          icon={<Trash2 className="size-4" />}
          onClick={() => setConfirming(true)}
        >
          Remove agent
        </Button>
      </div>
      {confirming && (
        <RemoveAgentDialog
          agent={agent}
          onCancel={() => setConfirming(false)}
          onRemoved={removed}
        />
      )}
    </Panel>
  );
};
