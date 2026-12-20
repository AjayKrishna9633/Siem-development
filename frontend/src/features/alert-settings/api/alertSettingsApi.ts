import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type {
  AlertChannel,
  IAlertSettings,
  IAlertDeliveryStatus,
  IAlertSettingsInput,
  IResendResult,
  ITelegramChatLookup,
  ITelegramTokenCheck,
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

  // The typed token when there is one, otherwise the stored one.
  async telegramChats(telegramToken?: string): Promise<ITelegramChatLookup> {
    const res = await api.post<IApiResponse<ITelegramChatLookup>>(
      '/settings/alerts/telegram/chats',
      telegramToken ? { telegramToken } : {},
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async checkTelegramToken(): Promise<ITelegramTokenCheck> {
    const res = await api.post<IApiResponse<ITelegramTokenCheck>>(
      '/settings/alerts/telegram/check',
      {},
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async resendMissed(channel: AlertChannel): Promise<IResendResult> {
    const res = await api.post<IApiResponse<IResendResult>>(
      '/settings/alerts/delivery/resend',
      { channel },
      INLINE_ERRORS,
    );
    return res.data.data;
  },

  async delivery(): Promise<IAlertDeliveryStatus> {
    const res = await api.get<IApiResponse<IAlertDeliveryStatus>>(
      '/settings/alerts/delivery',
      INLINE_ERRORS,
    );
    return res.data.data;
  },
};
