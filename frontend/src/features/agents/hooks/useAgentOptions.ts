import { useCallback, useMemo } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '../api/agentsApi.ts';

export interface IAgentOption {
  id: string;
  label: string;
}

// Agents to filter by: Wazuh's, plus any in `seen` (removed agents keep their alerts) and the
// selected one. Memoise `seen`.
export const useAgentOptions = (
  selectedId?: string,
  seen?: readonly { id: string | null; name: string | null }[],
): IAgentOption[] => {
  const fetchAgents = useCallback(() => agentsService.list(), []);
  const { data: agents } = useRemote(fetchAgents, 'Failed to load agents.');

  return useMemo(() => {
    const byId = new Map<string, string>();
    agents?.forEach((agent) => byId.set(agent.wazuhId, agent.name));
    seen?.forEach(({ id, name }) => {
      if (id && !byId.has(id)) byId.set(id, name ?? id);
    });
    if (selectedId && !byId.has(selectedId)) byId.set(selectedId, `Agent ${selectedId}`);
    return [...byId]
      .map(([id, name]) => ({ id, label: `${name} (${id})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [agents, seen, selectedId]);
};
