import React from 'react';
import { FilterChip } from '@/components/ui/Misc.tsx';
import { Input, Select } from '@/components/ui/Form.tsx';
import { withTyped } from '../utils/form.ts';

interface IChipInputProps {
  label: string;
  values: string[];
  typed: string;
  onChange: (values: string[], typed: string) => void;
  // Set when only known values are allowed: value to label.
  options?: Readonly<Record<string, string>>;
  // A pasted "5710, 5712" becomes two values.
  splits?: boolean;
  placeholder?: string;
  invalid?: boolean;
  // The id of a datalist with suggestions.
  suggestions?: string;
  describe?: (value: string) => string;
}

// Several values, each shown as a chip. Enter makes a chip of what was typed. Leaving the field must
// not: the new chip would move the Save button away from under the pointer, and the click be lost.
export const ChipInput: React.FC<IChipInputProps> = ({
  label,
  values,
  typed,
  onChange,
  options,
  splits,
  placeholder,
  invalid,
  suggestions,
  describe = (value) => options?.[value] ?? value,
}) => (
  <div className="space-y-2">
    {values.length > 0 && (
      <div className="flex flex-wrap gap-1.5">
        {values.map((value) => (
          <FilterChip
            key={value}
            value={describe(value)}
            removeLabel={`Remove ${value}`}
            onRemove={() =>
              onChange(
                values.filter((v) => v !== value),
                typed,
              )
            }
          />
        ))}
      </div>
    )}
    {options ? (
      <Select
        aria-label={label}
        value=""
        onChange={(e) => onChange(withTyped(values, e.target.value, false), '')}
      >
        <option value="">Add…</option>
        {Object.entries(options)
          .filter(([value]) => !values.includes(value))
          .map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
      </Select>
    ) : (
      <Input
        aria-label={label}
        value={typed}
        list={suggestions}
        invalid={invalid}
        placeholder={placeholder ? `${placeholder}, then Enter` : 'Type a value, then Enter'}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(values, e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          // Enter must not save the form.
          e.preventDefault();
          onChange(withTyped(values, typed, splits), '');
        }}
      />
    )}
  </div>
);
