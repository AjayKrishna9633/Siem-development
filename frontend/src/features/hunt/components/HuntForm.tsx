import React from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Field, Input, Segmented } from '@/components/ui/Form.tsx';
import { FormSection } from '@/components/common/FormSection.tsx';
import { CustomRange, MAX_SEARCH_LENGTH, RANGE_OPTIONS, type EventRange } from '@/features/events';
import { ConditionList, type RuleErrors } from '@/features/rules';
import type { IHuntDraft } from '../types/hunt.types.ts';
import { huntOf, huntQuery } from '../utils/hunt.ts';

interface IHuntFormProps {
  draft: IHuntDraft;
  errors: RuleErrors;
  message: string | null;
  onChange: (patch: Partial<IHuntDraft>) => void;
  onSearch: () => void;
}

export const HuntForm: React.FC<IHuntFormProps> = ({
  draft,
  errors,
  message,
  onChange,
  onSearch,
}) => {
  const setRange = (range: EventRange) => {
    if (range !== 'custom' || draft.range === 'custom') {
      onChange({ range });
      return;
    }
    // Starts from the period that was chosen before.
    const now = new Date();
    onChange({ range, from: huntQuery(huntOf(draft), now).from, to: now.toISOString() });
  };

  return (
    <form
      aria-label="Hunt"
      noValidate
      className="space-y-6 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch();
      }}
    >
      <FormSection title="Conditions">
        <ConditionList
          source="events"
          conditions={draft.conditions}
          errors={errors}
          onChange={(conditions) => onChange({ conditions })}
        />
      </FormSection>

      <div className="grid gap-6 lg:grid-cols-2">
        <Field
          label="Text"
          hint="Optional. Looks in the rule, agent, user, IP address and log line, in any case."
          error={errors['q']}
        >
          <Input
            value={draft.q}
            maxLength={MAX_SEARCH_LENGTH}
            invalid={!!errors['q']}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onChange({ q: e.target.value })}
          />
        </Field>

        <div className="space-y-3">
          <div className="space-y-1.5" role="group" aria-label="Time range">
            <span className="block text-sm text-ink">Time range</span>
            <Segmented options={RANGE_OPTIONS} value={draft.range} onChange={setRange} />
          </div>
          {draft.range === 'custom' && (
            <CustomRange
              from={draft.from}
              to={draft.to}
              error={errors['range'] ?? null}
              onChange={onChange}
            />
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" icon={<Search className="size-4" />}>
          Search
        </Button>
        {message && (
          <p role="alert" className="text-sm text-high">
            {message}
          </p>
        )}
      </div>
    </form>
  );
};
