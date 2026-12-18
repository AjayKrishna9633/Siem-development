import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { useDebounced } from '@/hooks/useDebounced.ts';
import type { IPaging } from '@/components/common/ListToolbar.tsx';
import { searchProblem } from '@/features/agents';
import { scaService } from '../api/scaApi.ts';
import type { IScaCheck, IScaCheckList, IScaPolicy, ScaResult } from '../types/sca.types.ts';

export const CHECKS_PAGE_SIZE = 50;

export const useAgentScaPolicies = (wazuhId: string) => {
  const fetchPolicies = useCallback(() => scaService.listPolicies(wazuhId), [wazuhId]);
  return useRemote<IScaPolicy[]>(fetchPolicies, "Couldn't load the configuration assessment.");
};

// One policy's checks: like the inventory tabs (debounced search, a search the API would refuse is
// never sent, paging by the server), plus the result filter.
export const useAgentScaChecks = (wazuhId: string, policyId: string | null) => {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [result, setResultState] = useState<ScaResult | null>(null);
  const debounced = useDebounced(text.trim());
  const problem = searchProblem(text);
  if (debounced !== search && !searchProblem(debounced)) {
    setSearch(debounced);
    setPage(1);
  }
  // Another policy starts again from page 1 with no filter.
  const [forPolicy, setForPolicy] = useState(policyId);
  if (forPolicy !== policyId) {
    setForPolicy(policyId);
    setPage(1);
    setResultState(null);
    setText('');
    setSearch('');
  }

  const setResult = (next: ScaResult | null) => {
    setResultState(next);
    setPage(1);
  };

  const fetchPage = useCallback(
    () =>
      policyId
        ? scaService.listChecks(wazuhId, policyId, {
            limit: CHECKS_PAGE_SIZE,
            offset: (page - 1) * CHECKS_PAGE_SIZE,
            ...(result && { result }),
            ...(search && { search }),
          })
        : Promise.resolve<IScaCheckList>({
            items: [],
            total: 0,
            limit: CHECKS_PAGE_SIZE,
            offset: 0,
          }),
    [wazuhId, policyId, page, search, result],
  );
  const remote = useRemote<IScaCheckList>(fetchPage, "Couldn't load the checks.");
  const total = remote.data?.total ?? 0;
  const offset = remote.data?.offset ?? 0;
  const paging: IPaging = {
    page,
    pages: Math.max(1, Math.ceil(total / CHECKS_PAGE_SIZE)),
    from: total ? offset + 1 : 0,
    to: offset + (remote.data?.items.length ?? 0),
    total,
    setPage,
  };
  return { ...remote, text, setText, search, problem, result, setResult, paging };
};

// The check a link points at. It is taken from the page on screen when it is there; otherwise
// (a shared link, another page) it is fetched by id. `pageSettled` is true once the page has
// loaded (or failed), so a check that is on it is not fetched a second time.
export const useScaCheck = (
  wazuhId: string,
  policyId: string,
  checkId: number | null,
  onPage: IScaCheck[],
  pageSettled: boolean,
) => {
  const local = checkId === null ? undefined : onPage.find((c) => c.id === checkId);
  const needsFetch = checkId !== null && !local && policyId !== '' && pageSettled;
  const fetchOne = useCallback(
    () =>
      needsFetch
        ? scaService
            .listChecks(wazuhId, policyId, { limit: 1, offset: 0, id: checkId })
            .then((page) => page.items[0] ?? null)
        : Promise.resolve(null),
    [needsFetch, wazuhId, policyId, checkId],
  );
  const remote = useRemote<IScaCheck | null>(fetchOne, "Couldn't load this check.");
  const fetched = remote.data?.id === checkId ? remote.data : null;
  return {
    check: local ?? fetched,
    loading: checkId !== null && !local && (!pageSettled || remote.loading),
    error: needsFetch ? remote.error : null,
  };
};
