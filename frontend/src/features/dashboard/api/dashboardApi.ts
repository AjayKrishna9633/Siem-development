import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type { IAgentOverview } from '../types/dashboard.types.ts';

export const dashboardService = {
  async agentOverview(): Promise<IAgentOverview> {
    const res = await api.get<IApiResponse<IAgentOverview>>('/agents/overview', INLINE_ERRORS);
    return res.data.data;
  },
};
