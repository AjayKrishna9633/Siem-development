import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  IFimChangeDetail,
  IFimChangePage,
  IFimCapabilities,
  IFimChangeQuery,
  IFimFileList,
  IFimScan,
} from '../types/fim.types.ts';

const EVENT_ID = /^[1-9]\d{0,18}$/;
const AGENT_ID = /^\d{3,8}$/;

const agentPath = (wazuhId: string, rest: string) => {
  if (!AGENT_ID.test(wazuhId)) throw new Error('Invalid agent ID.');
  return `/agents/${wazuhId}/fim${rest}`;
};

export const fimService = {
  async listChanges(
    params: IFimChangeQuery & { limit: number; cursor?: string },
  ): Promise<IFimChangePage> {
    const res = await api.get<IApiResponse<IFimChangePage>>('/fim/changes', {
      ...INLINE_ERRORS,
      params,
    });
    return res.data.data;
  },

  async getChange(id: string): Promise<IFimChangeDetail> {
    if (!EVENT_ID.test(id)) throw new Error('Invalid change ID.');
    const res = await api.get<IApiResponse<IFimChangeDetail>>(`/fim/changes/${id}`, INLINE_ERRORS);
    return res.data.data;
  },

  async listFiles(
    wazuhId: string,
    query: { limit: number; offset: number; search?: string },
  ): Promise<IFimFileList> {
    const res = await api.get<IApiResponse<IFimFileList>>(agentPath(wazuhId, ''), {
      ...INLINE_ERRORS,
      params: query,
    });
    return res.data.data;
  },

  async lastScan(wazuhId: string): Promise<IFimScan | null> {
    const res = await api.get<IApiResponse<IFimScan | null>>(
      agentPath(wazuhId, '/last-scan'),
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async capabilities(wazuhId: string): Promise<IFimCapabilities> {
    const res = await api.get<IApiResponse<IFimCapabilities>>(
      agentPath(wazuhId, '/capabilities'),
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async startScan(wazuhId: string): Promise<void> {
    await api.post(agentPath(wazuhId, '/scan'), undefined, INLINE_ERRORS);
  },
};
