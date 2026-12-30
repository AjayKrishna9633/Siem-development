import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { scaService } from '../api/scaApi.ts';
import { HISTORY_RANGES, type HistoryRange, type IScaScoreHistory } from '../types/sca.types.ts';

const DAY_MS = 86_400_000;

export interface IScoreHistoryView {
  range: HistoryRange;
  setRange: (range: HistoryRange) => void;
  // Null until this policy's history has loaded. While another range loads, the old one stays.
  history: IScaScoreHistory | null;
  // The start of the range that `history` is for, in milliseconds.
  from: number;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export const useScoreHistory = (wazuhId: string, policyId: string | null): IScoreHistoryView => {
  const [range, setRange] = useState<HistoryRange>('90d');
  const fetchHistory = useCallback(async () => {
    if (!policyId) return null;
    const days = HISTORY_RANGES[range];
    const from = Date.now() - days * DAY_MS;
    return { policyId, from, history: await scaService.scoreHistory(wazuhId, policyId, days) };
  }, [wazuhId, policyId, range]);
  const { data, loading, error, reload } = useRemote(fetchHistory, "Couldn't load the scores.");
  const current = data?.policyId === policyId ? data : null;
  return {
    range,
    setRange,
    history: current?.history ?? null,
    from: current?.from ?? 0,
    loading,
    error,
    reload,
  };
};
