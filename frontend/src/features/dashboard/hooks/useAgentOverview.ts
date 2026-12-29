import { useRemote } from '@/hooks/useRemote.ts';
import { useVisibleInterval } from '@/hooks/useVisibleInterval.ts';
import { dashboardService } from '../api/dashboardApi.ts';

export const OVERVIEW_REFRESH_MS = 60_000;

export const useAgentOverview = () => {
  const remote = useRemote(dashboardService.agentOverview, 'Failed to load the dashboard.');
  useVisibleInterval(remote.reload, OVERVIEW_REFRESH_MS);
  return remote;
};
