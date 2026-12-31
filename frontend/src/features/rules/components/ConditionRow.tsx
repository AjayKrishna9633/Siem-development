import React, { useId } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Input, Select } from '@/components/ui/Form.tsx';
import { MITRE_FIELD, OPERATOR_LABELS, RULE_FIELDS, capitalize } from '../constants/ruleFields.ts';
import type { RuleOperator, RuleSource } from '../types/rule.types.ts';
import { withField, withOperator, type IConditionDraft } from '../utils/form.ts';
import { ChipInput } from './ChipInput.tsx';
import { TechniqueSuggestions } from './TechniqueSuggestions.tsx';

interface IConditionRowProps {
  number: number;
  source: RuleSource;
  condition: IConditionDraft;
  error?: string;
  onChange: (condition: IConditionDraft) => void;
  onRemove?: () => void;
}

export const ConditionRow: React.FC<IConditionRowProps> = ({
  number,
  source,
  condition,
  error,
  onChange,
  onRemove,
}) => {
  const suggestions = useId();
  const fields = RULE_FIELDS[source];
  const spec = fields[condition.field];
  const name = `Condition ${number}`;
  const { value } = condition;

  const valueInput = () => {
    if (Array.isArray(value)) {
      return (
        <ChipInput
          label={`${name} values`}
          values={value}
          typed={condition.typed}
          onChange={(values, typed) => onChange({ ...condition, value: values, typed })}
          options={spec?.options}
          splits={spec?.splits}
          placeholder={spec?.placeholder}
          invalid={!!error}
        />
      );
    }
    const change = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      onChange({ ...condition, value: e.target.value });
    if (spec?.options) {
      return (
        <Select aria-label={`${name} value`} value={value} onChange={change}>
          <option value="">Choose…</option>
          {Object.entries(spec.options).map(([option, label]) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </Select>
      );
    }
    return (
      <Input
        aria-label={`${name} value`}
        value={value}
        onChange={change}
        invalid={!!error}
        inputMode={spec?.numeric ? 'numeric' : undefined}
        placeholder={spec?.numeric ? '0 to 16' : spec?.placeholder}
        list={condition.field === MITRE_FIELD ? suggestions : undefined}
        autoComplete="off"
        spellCheck={false}
      />
    );
  };

  return (
    <li className="space-y-2 rounded border border-line bg-canvas/40 p-3">
      <div className="flex flex-wrap items-start gap-2">
        <Select
          className="min-w-44 flex-1"
          aria-label={`${name} field`}
          value={condition.field}
          onChange={(e) => onChange(withField(condition, source, e.target.value))}
        >
          {Object.entries(fields).map(([field, { label }]) => (
            <option key={field} value={field}>
              {capitalize(label)}
            </option>
          ))}
        </Select>
        <Select
          className="w-36 shrink-0"
          aria-label={`${name} test`}
          value={condition.op}
          onChange={(e) => onChange(withOperator(condition, e.target.value as RuleOperator))}
        >
          {(spec?.operators ?? [condition.op]).map((op) => (
            <option key={op} value={op}>
              {OPERATOR_LABELS[op]}
            </option>
          ))}
        </Select>
        {onRemove && (
          <Button
            variant="ghost"
            className="px-2"
            aria-label={`Remove condition ${number}`}
            icon={<Trash2 className="size-4" />}
            onClick={onRemove}
          />
        )}
      </div>
      {valueInput()}
      {condition.field === MITRE_FIELD && !Array.isArray(value) && (
        <TechniqueSuggestions id={suggestions} text={value} />
      )}
      {error && <p className="text-xs text-critical">{error}</p>}
      {condition.field === MITRE_FIELD && (
        <p className="text-xs text-muted">
          Matches this exact ID. T1110 doesn&apos;t match T1110.001, which is how Wazuh tags failed
          SSH logins. Enter the ID you see on the event.
        </p>
      )}
    </li>
  );
};
