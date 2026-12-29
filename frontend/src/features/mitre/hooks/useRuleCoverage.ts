import { useRemote } from '@/hooks/useRemote.ts';
import { mitreService } from '../api/mitreApi.ts';

export const useRuleCoverage = () =>
  useRemote(mitreService.coverage, 'Failed to load the rules for these techniques.');
