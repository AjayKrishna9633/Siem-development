import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  IAlertSettings,
  IAlertDeliveryStatus,
  IAlertSettingsInput,
  IChannelTestResult,
} from '../types/alertSettings.types.ts';

export const alertSettingsService = {
  async get(): Promise<IAlertSettings> {
    const res = await api.get<IApiResponse<IAlertSettings>>('/settings/alerts', INLINE_ERRORS);
    return res.data.data;
  },

  async save(input: IAlertSettingsInput): Promise<IAlertSettings> {
    const res = await api.put<IApiResponse<IAlertSettings>>(
      '/settings/alerts',
      input,
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async test(): Promise<IChannelTestResult[]> {
    const res = await api.post<IApiResponse<{ results: IChannelTestResult[] }>>(
      '/settings/alerts/test',
      {},
      INLINE_ERRORS,
    );
    return res.data.data.results;
  },

  async delivery(): Promise<IAlertDeliveryStatus> {
    const res = await api.get<IApiResponse<IAlertDeliveryStatus>>(
      '/settings/alerts/delivery',
      INLINE_ERRORS,
    );
    return res.data.data;
  },
};
