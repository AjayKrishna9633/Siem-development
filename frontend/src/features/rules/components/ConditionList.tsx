import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { RULE_LIMITS } from '../constants/ruleFields.ts';
import type { RuleSource } from '../types/rule.types.ts';
import { newCondition, type IConditionDraft, type RuleErrors } from '../utils/form.ts';
import { ConditionRow } from './ConditionRow.tsx';

interface IConditionListProps {
  source: RuleSource;
  conditions: IConditionDraft[];
  errors: RuleErrors;
  onChange: (conditions: IConditionDraft[]) => void;
}

// The conditions of a rule, or of a threat hunt.
export const ConditionList: React.FC<IConditionListProps> = ({
  source,
  conditions,
  errors,
  onChange,
}) => (
  <>
    <p className="text-xs text-muted">All of them must match.</p>
    <ul className="space-y-3">
      {conditions.map((condition, i) => (
        <ConditionRow
          key={condition.key}
          number={i + 1}
          source={source}
          condition={condition}
          error={
            errors[`conditions.${i}.value`] ??
            errors[`conditions.${i}.op`] ??
            errors[`conditions.${i}.field`]
          }
          onChange={(next) => onChange(conditions.map((c) => (c.key === next.key ? next : c)))}
          onRemove={
            conditions.length > 1
              ? () => onChange(conditions.filter((c) => c.key !== condition.key))
              : undefined
          }
        />
      ))}
    </ul>
    {errors['conditions'] && <p className="text-xs text-critical">{errors['conditions']}</p>}
    {conditions.length < RULE_LIMITS.CONDITIONS && (
      <Button
        size="sm"
        variant="outline"
        icon={<Plus className="size-3.5" />}
        onClick={() => onChange([...conditions, newCondition(source)])}
      >
        Add a condition
      </Button>
    )}
  </>
);
