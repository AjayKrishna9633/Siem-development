import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type { IAlertQuery } from '@/features/alerts/types/alert.types.ts';
import type { ITechniqueCounts } from '../types/mitre.types.ts';

export const mitreService = {
  async counts(params: IAlertQuery): Promise<ITechniqueCounts> {
    const res = await api.get<IApiResponse<ITechniqueCounts>>('/alerts/mitre', {
      ...INLINE_ERRORS,
      params,
    });
    return res.data.data;
  },
};
