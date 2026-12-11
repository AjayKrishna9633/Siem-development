import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type { FimExtras, IFimSettings, IFimSettingsSaved } from '../types/fimSettings.types.ts';

const URL = '/settings/file-integrity';

export const fimSettingsService = {
  async get(): Promise<IFimSettings> {
    const res = await api.get<IApiResponse<IFimSettings>>(URL, INLINE_ERRORS);
    return res.data.data;
  },

  // The whole set; entries left out are removed. Refused (409) if someone saved since `version`.
  async save(extras: FimExtras, expectedVersion: number): Promise<IFimSettingsSaved> {
    const res = await api.put<IApiResponse<IFimSettingsSaved>>(
      URL,
      { expectedVersion, ...extras },
      INLINE_ERRORS,
    );
    return res.data.data;
  },
};
