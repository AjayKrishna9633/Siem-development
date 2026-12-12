import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  AlertStatus,
  IAlert,
  IAlertAssignee,
  IAlertDetail,
  IAlertEventPage,
  IAlertHistoryEntry,
  IAlertListParams,
  IAlertNote,
  IAlertPage,
  IAlertSummary,
} from '../types/alert.types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isAlertId = (value: string): boolean => UUID.test(value);

const path = (id: string, rest = '') => {
  if (!isAlertId(id)) throw new Error('Invalid alert ID.');
  return `/alerts/${id}${rest}`;
};

export const alertsService = {
  async list(params: IAlertListParams): Promise<IAlertPage> {
    const res = await api.get<IApiResponse<IAlertPage>>('/alerts', { ...INLINE_ERRORS, params });
    return res.data.data;
  },

  async summary(): Promise<IAlertSummary> {
    const res = await api.get<IApiResponse<IAlertSummary>>('/alerts/summary', INLINE_ERRORS);
    return res.data.data;
  },

  async get(id: string): Promise<IAlertDetail> {
    const res = await api.get<IApiResponse<IAlertDetail>>(path(id), INLINE_ERRORS);
    return res.data.data;
  },

  async events(id: string, cursor: string): Promise<IAlertEventPage> {
    const res = await api.get<IApiResponse<IAlertEventPage>>(path(id, '/events'), {
      ...INLINE_ERRORS,
      params: { cursor },
    });
    return res.data.data;
  },

  async history(id: string): Promise<IAlertHistoryEntry[]> {
    const res = await api.get<IApiResponse<IAlertHistoryEntry[]>>(
      path(id, '/history'),
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async assignees(): Promise<IAlertAssignee[]> {
    const res = await api.get<IApiResponse<IAlertAssignee[]>>('/alerts/assignees', INLINE_ERRORS);
    return res.data.data;
  },

  async changeStatus(id: string, status: AlertStatus, version: number): Promise<IAlert> {
    const res = await api.patch<IApiResponse<IAlert>>(
      path(id, '/status'),
      { status, version },
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async assign(id: string, assigneeId: string | null, version: number): Promise<IAlert> {
    const res = await api.patch<IApiResponse<IAlert>>(
      path(id, '/assignee'),
      { assigneeId, version },
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async escalate(id: string, version: number): Promise<IAlert> {
    const res = await api.post<IApiResponse<IAlert>>(
      path(id, '/escalate'),
      { version },
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async addNote(id: string, body: string): Promise<IAlertNote> {
    const res = await api.post<IApiResponse<IAlertNote>>(
      path(id, '/notes'),
      { body },
      INLINE_ERRORS,
    );
    return res.data.data;
  },
};
