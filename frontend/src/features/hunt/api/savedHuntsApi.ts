import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import { isUuid } from '@/utils/validation.ts';
import type { ISavedHunt, ISavedHuntContents } from '../types/hunt.types.ts';

const path = (id: string, rest = '') => {
  if (!isUuid(id)) throw new Error('Invalid hunt ID.');
  return `/hunts/saved/${id}${rest}`;
};

export const savedHuntsService = {
  async list(): Promise<ISavedHunt[]> {
    const res = await api.get<IApiResponse<ISavedHunt[]>>('/hunts/saved', INLINE_ERRORS);
    return res.data.data;
  },

  async create(hunt: ISavedHuntContents): Promise<void> {
    await api.post('/hunts/saved', hunt, INLINE_ERRORS);
  },

  async update(id: string, hunt: ISavedHuntContents): Promise<void> {
    await api.put(path(id), hunt, INLINE_ERRORS);
  },

  async unshare(id: string): Promise<void> {
    await api.post(path(id, '/unshare'), undefined, INLINE_ERRORS);
  },

  async delete(id: string): Promise<void> {
    await api.delete(path(id), INLINE_ERRORS);
  },
};
