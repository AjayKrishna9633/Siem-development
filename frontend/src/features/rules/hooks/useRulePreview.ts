import { useState } from 'react';
import { apiErrorMessage } from '@/lib/errors.ts';
import { rulesService } from '../api/rulesApi.ts';
import type { IRulePreview } from '../types/rule.types.ts';
import { fieldErrorsFrom } from '../utils/errors.ts';
import { definitionOf, type IRuleDraft, type RuleErrors } from '../utils/form.ts';

export type RulePreviewState =
  | { status: 'loading' }
  | { status: 'done'; preview: IRulePreview }
  | { status: 'failed'; message: string; fields: RuleErrors };

// Tests the draft as it is. A result belongs to the draft it was asked for: every edit makes a new
// draft, so it goes away at once, and an answer that comes after an edit is never shown.
export const useRulePreview = (
  draft: IRuleDraft,
): { state: RulePreviewState | null; run: () => Promise<void> } => {
  const [last, setLast] = useState<{ draft: IRuleDraft; state: RulePreviewState } | null>(null);

  const run = async () => {
    const show = (state: RulePreviewState) =>
      setLast((now) =>
        state.status === 'loading' || now?.draft === draft ? { draft, state } : now,
      );
    show({ status: 'loading' });
    try {
      show({ status: 'done', preview: await rulesService.preview(definitionOf(draft)) });
    } catch (err: unknown) {
      const fields = fieldErrorsFrom(err);
      const message =
        Object.keys(fields).length > 0
          ? 'Check the marked fields.'
          : apiErrorMessage(err, 'The rule could not be tested.');
      show({ status: 'failed', message, fields });
    }
  };

  return { state: last?.draft === draft ? last.state : null, run };
};
