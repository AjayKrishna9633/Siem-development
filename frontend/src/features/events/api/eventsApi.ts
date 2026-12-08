import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import { isEventId } from '../utils/filters.ts';
import type { IEventDetail, IEventListParams, IEventPage } from '../types/event.types.ts';

export const eventsService = {
  async list(params: IEventListParams): Promise<IEventPage> {
    const res = await api.get<IApiResponse<IEventPage>>('/events', { ...INLINE_ERRORS, params });
    return res.data.data;
  },

  async get(id: string): Promise<IEventDetail> {
    if (!isEventId(id)) throw new Error('Invalid event ID.');
    const res = await api.get<IApiResponse<IEventDetail>>(`/events/${id}`, INLINE_ERRORS);
    return res.data.data;
  },
};
