import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  IScaCheckList,
  IScaCheckQuery,
  IScaPolicy,
  IScaScoreHistory,
} from '../types/sca.types.ts';

const AGENT_ID = /^\d{3,8}$/;
const POLICY_ID = /^[A-Za-z0-9_.-]{1,64}$/;

const agentPath = (wazuhId: string) => {
  if (!AGENT_ID.test(wazuhId)) throw new Error('Invalid agent ID.');
  return `/agents/${wazuhId}/sca`;
};

export const scaService = {
  async listPolicies(wazuhId: string): Promise<IScaPolicy[]> {
    const res = await api.get<IApiResponse<IScaPolicy[]>>(agentPath(wazuhId), INLINE_ERRORS);
    return res.data.data;
  },

  async listChecks(
    wazuhId: string,
    policyId: string,
    query: IScaCheckQuery,
  ): Promise<IScaCheckList> {
    if (!POLICY_ID.test(policyId)) throw new Error('Invalid policy ID.');
    const res = await api.get<IApiResponse<IScaCheckList>>(
      `${agentPath(wazuhId)}/${policyId}/checks`,
      { ...INLINE_ERRORS, params: query },
    );
    return res.data.data;
  },

  async scoreHistory(wazuhId: string, policyId: string, days: number): Promise<IScaScoreHistory> {
    if (!POLICY_ID.test(policyId)) throw new Error('Invalid policy ID.');
    const res = await api.get<IApiResponse<IScaScoreHistory>>(
      `${agentPath(wazuhId)}/${policyId}/history`,
      { ...INLINE_ERRORS, params: { days } },
    );
    return res.data.data;
  },
};
