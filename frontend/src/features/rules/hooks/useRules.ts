import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { rulesService } from '../api/rulesApi.ts';
import type { IRule } from '../types/rule.types.ts';

const none: IRule[] = [];

export const useRuleList = (archived: boolean, enabled = true) => {
  const fetchRules = useCallback(
    () => (enabled ? rulesService.list(archived) : Promise.resolve(none)),
    [archived, enabled],
  );
  const { data, loading, error, reload } = useRemote(fetchRules, 'Failed to load the rules.');
  return {
    rules: data ?? none,
    loaded: !!data,
    firstLoad: loading && !data,
    refreshing: loading && !!data,
    error,
    reload,
  };
};

export const useRule = (id: string | null) => {
  const fetchRule = useCallback(() => (id ? rulesService.get(id) : Promise.resolve(null)), [id]);
  const { data, loading, error, reload } = useRemote(fetchRule, 'Failed to load this rule.');
  // What a change answered, so the drawer shows it without loading the rule again.
  const [changed, setChanged] = useState<IRule | null>(null);
  const [newest] = [data, changed]
    .filter((rule): rule is IRule => !!rule && rule.id === id)
    .sort((a, b) => b.version - a.version);
  return {
    rule: newest ?? null,
    loading: !!id && loading,
    error: id ? error : null,
    reload,
    update: setChanged,
  };
};
