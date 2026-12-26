import { useState } from 'react';
import { toast } from 'sonner';
import { rulesService } from '../api/rulesApi.ts';
import type { IRule } from '../types/rule.types.ts';
import { actionErrorMessage } from '../utils/errors.ts';

export type RuleAction = 'enable' | 'disable' | 'archive';

const DONE: Readonly<Record<RuleAction, string>> = {
  enable: 'Rule turned on.',
  disable: 'Rule turned off.',
  archive: 'Rule archived.',
};

export interface IRuleActions {
  // The rule being changed: its switch waits for the server.
  busyId: string | null;
  error: string | null;
  asking: { action: 'disable' | 'archive'; rule: IRule } | null;
  start: (action: RuleAction, rule: IRule) => void;
  confirm: () => Promise<void>;
  cancel: () => void;
  clearError: () => void;
}

interface IOptions {
  onDone: (rule: IRule) => void;
  // The rule may have been changed by someone else, so what is on screen may be old.
  onFailed: () => void;
}

// Turning on, off and archiving, from the list and from the drawer.
export const useRuleActions = ({ onDone, onFailed }: IOptions): IRuleActions => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<IRuleActions['asking']>(null);

  const run = async (action: RuleAction, rule: IRule) => {
    setBusyId(rule.id);
    setError(null);
    try {
      onDone(await rulesService[action](rule.id, rule.version));
      toast.success(DONE[action]);
    } catch (err: unknown) {
      setError(actionErrorMessage(err));
      onFailed();
    } finally {
      setBusyId(null);
      setAsking(null);
    }
  };

  return {
    busyId,
    error,
    asking,
    start: (action, rule) => {
      setError(null);
      if (action === 'enable') void run(action, rule);
      else setAsking({ action, rule });
    },
    confirm: async () => {
      if (asking) await run(asking.action, asking.rule);
    },
    cancel: () => setAsking(null),
    clearError: () => setError(null),
  };
};
