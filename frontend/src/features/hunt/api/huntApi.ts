import type { IEventPage } from '@/features/events';
import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import type { IHuntQuery } from '../types/hunt.types.ts';

export const huntService = {
  async search(query: IHuntQuery): Promise<IEventPage> {
    const res = await api.post<IApiResponse<IEventPage>>('/hunts/search', query, INLINE_ERRORS);
    return res.data.data;
  },
};
