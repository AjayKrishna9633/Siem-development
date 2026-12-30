import { api, INLINE_ERRORS } from '@/services/api.ts';
import type { IApiResponse } from '@/types/auth.ts';
import { isUuid } from '@/utils/validation.ts';
import type { IRule, IRuleDefinition, IRulePreview } from '../types/rule.types.ts';

const path = (id: string, rest = '') => {
  if (!isUuid(id)) throw new Error('Invalid rule ID.');
  return `/rules/${id}${rest}`;
};

const act = async (id: string, action: string, version: number): Promise<IRule> => {
  const res = await api.post<IApiResponse<IRule>>(
    path(id, `/${action}`),
    { version },
    INLINE_ERRORS,
  );
  return res.data.data;
};

export const rulesService = {
  async list(archived: boolean): Promise<IRule[]> {
    const res = await api.get<IApiResponse<IRule[]>>('/rules', {
      ...INLINE_ERRORS,
      params: { archived },
    });
    return res.data.data;
  },

  async get(id: string): Promise<IRule> {
    const res = await api.get<IApiResponse<IRule>>(path(id), INLINE_ERRORS);
    return res.data.data;
  },

  async create(rule: IRuleDefinition, enabled: boolean): Promise<IRule> {
    const res = await api.post<IApiResponse<IRule>>('/rules', { ...rule, enabled }, INLINE_ERRORS);
    return res.data.data;
  },

  async preview(rule: IRuleDefinition): Promise<IRulePreview> {
    const res = await api.post<IApiResponse<IRulePreview>>('/rules/preview', rule, INLINE_ERRORS);
    return res.data.data;
  },

  async update(id: string, rule: IRuleDefinition, version: number): Promise<IRule> {
    const res = await api.put<IApiResponse<IRule>>(path(id), { ...rule, version }, INLINE_ERRORS);
    return res.data.data;
  },

  enable: (id: string, version: number) => act(id, 'enable', version),
  disable: (id: string, version: number) => act(id, 'disable', version),
  archive: (id: string, version: number) => act(id, 'archive', version),
};
