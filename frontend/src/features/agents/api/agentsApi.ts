import axios from 'axios';
import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  ICreatedEnrollmentLink,
  IEnrollmentLink,
  IEnrollmentLinkRequest,
  IAgent,
  IAgentDetail,
  IRemovedAgent,
  IEnrollCommand,
  IEnrollCommandRequest,
  IEnrollmentCheck,
  IServerAddressCheck,
} from '../types/agent.types.ts';
import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IInventoryList,
  IInventoryListQuery,
  IListRows,
  InventorySection,
  ListSection,
} from '../types/inventory.types.ts';

export const agentsService = {
  async list(): Promise<IAgent[]> {
    const res = await api.get<IApiResponse<IAgent[]>>('/agents', INLINE_ERRORS);
    return res.data.data;
  },

  async groups(): Promise<string[]> {
    const res = await api.get<IApiResponse<string[]>>('/agents/groups', INLINE_ERRORS);
    return res.data.data;
  },

  async serverAddress(): Promise<IServerAddressCheck> {
    const res = await api.get<IApiResponse<IServerAddressCheck>>(
      '/agents/server-address',
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async enrollCommand(body: IEnrollCommandRequest): Promise<IEnrollCommand> {
    const res = await api.post<IApiResponse<IEnrollCommand>>(
      '/agents/enroll-command',
      body,
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async checkEnrollment(params: { since: string; agentName?: string }): Promise<IEnrollmentCheck> {
    const res = await api.get<IApiResponse<IEnrollmentCheck>>('/agents/enrollment-check', {
      ...INLINE_ERRORS,
      params,
    });
    return res.data.data;
  },

  async createLink(body: IEnrollmentLinkRequest): Promise<ICreatedEnrollmentLink> {
    const res = await api.post<IApiResponse<ICreatedEnrollmentLink>>(
      '/agents/enrollment-links',
      body,
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async listLinks(): Promise<IEnrollmentLink[]> {
    const res = await api.get<IApiResponse<IEnrollmentLink[]>>(
      '/agents/enrollment-links',
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async revokeLink(id: string): Promise<void> {
    await api.delete(`/agents/enrollment-links/${encodeURIComponent(id)}`, INLINE_ERRORS);
  },

  async reissueLink(id: string): Promise<ICreatedEnrollmentLink> {
    const res = await api.post<IApiResponse<ICreatedEnrollmentLink>>(
      `/agents/enrollment-links/${encodeURIComponent(id)}/reissue`,
      undefined,
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  // Null when Wazuh has no such agent (404), so the page can say so instead of showing an error.
  async get(wazuhId: string): Promise<IAgentDetail | null> {
    try {
      const res = await api.get<IApiResponse<IAgentDetail>>(
        `/agents/${encodeURIComponent(wazuhId)}`,
        INLINE_ERRORS,
      );
      return res.data.data;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 404) return null;
      throw err;
    }
  },

  // Admins only. The agent software stays on the host.
  async remove(wazuhId: string): Promise<IRemovedAgent> {
    const res = await api.delete<IApiResponse<IRemovedAgent>>(
      `/agents/${encodeURIComponent(wazuhId)}`,
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async hardware(wazuhId: string): Promise<IAgentHardware | null> {
    return inventory<IAgentHardware | null>(wazuhId, 'hardware');
  },

  async os(wazuhId: string): Promise<IAgentOs | null> {
    return inventory<IAgentOs | null>(wazuhId, 'os');
  },

  async network(wazuhId: string): Promise<IAgentNetwork> {
    return inventory<IAgentNetwork>(wazuhId, 'network');
  },

  async inventoryList<S extends ListSection>(
    wazuhId: string,
    section: S,
    query: IInventoryListQuery,
  ): Promise<IInventoryList<IListRows[S]>> {
    return inventory<IInventoryList<IListRows[S]>>(wazuhId, section, query);
  },
};

const inventory = async <T>(
  wazuhId: string,
  section: InventorySection,
  params?: IInventoryListQuery,
): Promise<T> => {
  const res = await api.get<IApiResponse<T>>(
    `/agents/${encodeURIComponent(wazuhId)}/inventory/${section}`,
    { ...INLINE_ERRORS, ...(params && { params }) },
  );
  return res.data.data;
};
