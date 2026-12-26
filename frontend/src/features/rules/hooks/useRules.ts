import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { rulesService } from '../api/rulesApi.ts';
import type { IRule } from '../types/rule.types.ts';

const none: IRule[] = [];

const newer = (a: IRule, b: IRule | undefined): IRule => (b && b.version > a.version ? b : a);

export const useRuleList = (archived: boolean, enabled = true) => {
  const fetchRules = useCallback(
    () => (enabled ? rulesService.list(archived) : Promise.resolve(none)),
    [archived, enabled],
  );
  const { data, loading, error, reload } = useRemote(fetchRules, 'Failed to load the rules.');
  // What changes answered, so a switch doesn't jump back while the list loads again.
  const [changed, setChanged] = useState<Readonly<Record<string, IRule>>>({});
  const rules = (data ?? none)
    .map((rule) => newer(rule, changed[rule.id]))
    .filter((rule) => (rule.archivedAt !== null) === archived);

  const refresh = (rule?: IRule) => {
    if (rule) setChanged((before) => ({ ...before, [rule.id]: rule }));
    reload();
  };
  return {
    rules,
    loaded: !!data,
    firstLoad: loading && !data,
    refreshing: loading && !!data,
    error,
    refresh,
  };
};

export const useRule = (id: string | null) => {
  const fetchRule = useCallback(() => (id ? rulesService.get(id) : Promise.resolve(null)), [id]);
  const { data, loading, error, reload } = useRemote(fetchRule, 'Failed to load this rule.');
  // What a change answered, so the drawer shows it without loading the rule again.
  const [changed, setChanged] = useState<IRule | null>(null);
  const loaded = data?.id === id ? data : null;
  const known = changed?.id === id ? changed : null;
  return {
    rule: loaded ? newer(loaded, known ?? undefined) : known,
    loading: !!id && loading,
    error: id ? error : null,
    reload,
    update: setChanged,
  };
};
