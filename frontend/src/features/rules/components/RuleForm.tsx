import React, { useEffect, useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button.tsx';
import { Field, Input, Select, Toggle } from '@/components/ui/Form.tsx';
import { FormSection } from '@/components/common/FormSection.tsx';
import { can, useAuthStore } from '@/features/auth';
import { MITRE_TECHNIQUES } from '@/features/mitre';
import { apiErrorMessage } from '@/lib/errors.ts';
import type { Severity } from '@/lib/severity.ts';
import { rulesService } from '../api/rulesApi.ts';
import {
  GROUPS_BY_SOURCE,
  GROUP_LABELS,
  RULE_LIMITS,
  SOURCE_LABELS,
  TYPE_LABELS,
  capitalize,
} from '../constants/ruleFields.ts';
import type { IRule, RuleGroupBy, RuleSource, RuleType } from '../types/rule.types.ts';
import { useRulePreview } from '../hooks/useRulePreview.ts';
import { AUDIT_SOURCE_REASON, AUDIT_TEST_REASON } from '../utils/access.ts';
import { fieldErrorsFrom, isArchivedError, isNameTaken, isStale } from '../utils/errors.ts';
import {
  definitionOf,
  draftErrors,
  draftOf,
  emptyDraft,
  isSameDraft,
  newCondition,
  withSource,
  withoutErrors,
  type IRuleDraft,
  type RuleErrors,
} from '../utils/form.ts';
import { conditionText, ruleSentence } from '../utils/sentence.ts';
import { ChipInput } from './ChipInput.tsx';
import { ConditionRow } from './ConditionRow.tsx';
import { LockedFields } from './LockedFields.tsx';
import { RuleConflict } from './RuleConflict.tsx';
import { RulePreview } from './RulePreview.tsx';
import { TechniqueSuggestions } from './TechniqueSuggestions.tsx';

const SEVERITIES: readonly Severity[] = ['low', 'medium', 'high', 'critical'];
const BUILTIN_REASON =
  'SIEMple maintains what this rule looks for, so an update can correct it. You can change how sensitive it is, or turn it off.';
const FIXED_REASON =
  'Fixed once a rule exists, because its open alerts are found by these. To change them, archive this rule and create a new one.';
const FIXED_LATER = "Can't be changed after the rule is created.";

const techniqueName = (id: string): string =>
  MITRE_TECHNIQUES[id] ? `${id} ${MITRE_TECHNIQUES[id]}` : id;

interface IRuleFormProps {
  // Null for a new rule.
  rule: IRule | null;
  onSaved: (rule: IRule) => void;
  // Someone else changed the rule, and the person chose their version.
  onLoadNewest: (rule: IRule) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export const RuleForm: React.FC<IRuleFormProps> = ({
  rule,
  onSaved,
  onLoadNewest,
  onCancel,
  onDirtyChange,
}) => {
  const user = useAuthStore((s) => s.user);
  const techniqueList = useId();
  const [initial] = useState<IRuleDraft>(() => (rule ? draftOf(rule) : emptyDraft()));
  const [draft, setDraft] = useState(initial);
  const [formErrors, setErrors] = useState<RuleErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [newest, setNewest] = useState<IRule | null>(null);
  const [saving, setSaving] = useState(false);
  const { state: preview, run: runPreview } = useRulePreview(draft);
  const errors = preview?.status === 'failed' ? { ...formErrors, ...preview.fields } : formErrors;

  const isNew = rule === null;
  const isBuiltin = rule?.builtin ?? false;
  const isThreshold = draft.type === 'threshold';
  const dirty = !isSameDraft(draft, initial);

  useEffect(() => {
    onDirtyChange(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, onDirtyChange]);

  const set = (patch: Partial<IRuleDraft>) => {
    setDraft((before) => ({ ...before, ...patch }));
    setErrors((before) => withoutErrors(before, Object.keys(patch)));
    setMessage(null);
  };

  const failed = async (err: unknown) => {
    if (rule && (isStale(err) || isArchivedError(err))) {
      try {
        setNewest(await rulesService.get(rule.id));
        return;
      } catch {
        // Falls through to the server's message, which says to load the rule again.
      }
    }
    if (isNameTaken(err)) {
      setErrors({ name: apiErrorMessage(err, 'Another rule already has this name') });
      setMessage('Check the marked fields.');
      return;
    }
    const byField = fieldErrorsFrom(err);
    setErrors(byField);
    setMessage(
      Object.keys(byField).length > 0
        ? 'Check the marked fields.'
        : apiErrorMessage(err, 'The rule could not be saved.'),
    );
  };

  // Marks what is missing. False when something is.
  const isComplete = (): boolean => {
    const missing = draftErrors(draft);
    const complete = Object.keys(missing).length === 0;
    setErrors(missing);
    setMessage(complete ? null : 'Check the marked fields.');
    return complete;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isComplete()) return;
    setSaving(true);
    try {
      const definition = definitionOf(draft);
      const saved = rule
        ? await rulesService.update(rule.id, definition, rule.version)
        : await rulesService.create(definition, draft.enabled);
      toast.success(rule ? 'Rule saved.' : 'Rule created.');
      onSaved(saved);
    } catch (err: unknown) {
      await failed(err);
    } finally {
      setSaving(false);
    }
  };

  const mayUseAudit = can(user, 'audit.view');
  const locked = [
    { label: 'Alerts on', value: TYPE_LABELS[draft.type] },
    { label: 'Watches', value: SOURCE_LABELS[draft.source] },
    { label: 'Grouped by', value: GROUP_LABELS[draft.groupBy] },
  ];
  const lockedBuiltin = rule
    ? [
        { label: 'Name', value: rule.name },
        ...(rule.description ? [{ label: 'Description', value: rule.description }] : []),
        ...locked,
        {
          label: 'Conditions',
          value: rule.conditions.map((c) => conditionText(rule.source, c)).join('; '),
        },
        { label: 'MITRE', value: rule.mitreIds.map(techniqueName).join(', ') },
      ]
    : [];

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {rule && newest && (
        <RuleConflict from={rule} to={newest} onLoad={() => onLoadNewest(newest)} />
      )}

      {!isBuiltin && (
        <FormSection title="Rule">
          <Field label="Name" required error={errors['name']}>
            <Input
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              maxLength={RULE_LIMITS.NAME}
              invalid={!!errors['name']}
            />
          </Field>
          <Field label="Description" error={errors['description']}>
            <Input
              value={draft.description}
              onChange={(e) => set({ description: e.target.value })}
              maxLength={RULE_LIMITS.DESCRIPTION}
              placeholder="What it means when this fires"
              invalid={!!errors['description']}
            />
          </Field>
        </FormSection>
      )}

      {isNew && (
        <FormSection title="What to watch">
          <Field
            label="Source"
            hint={mayUseAudit ? FIXED_LATER : `${FIXED_LATER} ${AUDIT_SOURCE_REASON}`}
          >
            <Select
              value={draft.source}
              onChange={(e) => {
                setDraft(withSource(draft, e.target.value as RuleSource));
                setErrors(withoutErrors(formErrors, ['conditions', 'groupBy']));
              }}
            >
              {(Object.keys(SOURCE_LABELS) as RuleSource[]).map((source) => (
                <option key={source} value={source} disabled={source === 'audit' && !mayUseAudit}>
                  {SOURCE_LABELS[source]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Raise an alert on" hint={FIXED_LATER}>
            <Select value={draft.type} onChange={(e) => set({ type: e.target.value as RuleType })}>
              {(Object.keys(TYPE_LABELS) as RuleType[]).map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          </Field>
        </FormSection>
      )}

      {!isBuiltin && (
        <FormSection title="Conditions">
          <p className="text-xs text-muted">All of them must match.</p>
          <ul className="space-y-3">
            {draft.conditions.map((condition, i) => (
              <ConditionRow
                key={condition.key}
                number={i + 1}
                source={draft.source}
                condition={condition}
                error={
                  errors[`conditions.${i}.value`] ??
                  errors[`conditions.${i}.op`] ??
                  errors[`conditions.${i}.field`]
                }
                onChange={(next) =>
                  set({ conditions: draft.conditions.map((c) => (c.key === next.key ? next : c)) })
                }
                onRemove={
                  draft.conditions.length > 1
                    ? () =>
                        set({ conditions: draft.conditions.filter((c) => c.key !== condition.key) })
                    : undefined
                }
              />
            ))}
          </ul>
          {errors['conditions'] && <p className="text-xs text-critical">{errors['conditions']}</p>}
          {draft.conditions.length < RULE_LIMITS.CONDITIONS && (
            <Button
              size="sm"
              variant="outline"
              icon={<Plus className="size-3.5" />}
              onClick={() => set({ conditions: [...draft.conditions, newCondition(draft.source)] })}
            >
              Add a condition
            </Button>
          )}
        </FormSection>
      )}

      <FormSection title="Alert">
        {isNew && (
          <Field
            label="Group by"
            hint={`Each ${GROUP_LABELS[draft.groupBy]} is counted on its own and gets its own alert. ${FIXED_LATER}`}
            error={errors['groupBy']}
          >
            <Select
              value={draft.groupBy}
              onChange={(e) => set({ groupBy: e.target.value as RuleGroupBy })}
            >
              {GROUPS_BY_SOURCE[draft.source].map((group) => (
                <option key={group} value={group}>
                  {capitalize(GROUP_LABELS[group])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {isThreshold && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Matches" required error={errors['thresholdCount']}>
              <Input
                inputMode="numeric"
                value={draft.thresholdCount}
                onChange={(e) => set({ thresholdCount: e.target.value })}
                invalid={!!errors['thresholdCount']}
              />
            </Field>
            <Field label="Within, minutes" required error={errors['windowMinutes']}>
              <Input
                inputMode="numeric"
                value={draft.windowMinutes}
                onChange={(e) => set({ windowMinutes: e.target.value })}
                invalid={!!errors['windowMinutes']}
              />
            </Field>
          </div>
        )}
        <Field label="Severity" error={errors['severity']}>
          <Select
            value={draft.severity}
            onChange={(e) => set({ severity: e.target.value as Severity })}
          >
            {SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {capitalize(severity)}
              </option>
            ))}
          </Select>
        </Field>
        {!isBuiltin && (
          <div role="group" aria-label="MITRE techniques" className="space-y-1.5">
            <span className="block text-sm text-ink">
              MITRE techniques<span className="ml-0.5 text-critical">*</span>
            </span>
            <ChipInput
              label="Add a MITRE technique"
              values={draft.mitreIds}
              typed={draft.typedMitreId}
              onChange={(mitreIds, typedMitreId) => set({ mitreIds, typedMitreId })}
              splits
              placeholder="T1110.001"
              suggestions={techniqueList}
              describe={techniqueName}
              invalid={!!errors['mitreIds']}
            />
            <TechniqueSuggestions id={techniqueList} text={draft.typedMitreId} />
            {errors['mitreIds'] ? (
              <p className="text-xs text-critical">{errors['mitreIds']}</p>
            ) : (
              <p className="text-xs text-subtle">
                Shown on the alert. Type part of an ID or a name for suggestions.
              </p>
            )}
          </div>
        )}
      </FormSection>

      {rule && (
        <LockedFields
          reason={isBuiltin ? BUILTIN_REASON : FIXED_REASON}
          fields={isBuiltin ? lockedBuiltin : locked}
        />
      )}

      {isNew && (
        <Toggle
          checked={draft.enabled}
          onChange={(enabled) => set({ enabled })}
          label={
            <span className="text-sm text-ink">
              Turn on now
              <span className="block text-xs text-subtle">
                It checks new events only, and its alerts can send notifications.
              </span>
            </span>
          }
        />
      )}

      <section aria-label="This rule in words" className="space-y-2">
        <h2 className="border-b border-line-strong pb-2 font-mono text-[11px] uppercase tracking-[1px] text-muted">
          This rule in words
        </h2>
        <p className="text-sm leading-relaxed text-ink">{ruleSentence(definitionOf(draft))}</p>
        {!isNew && (
          <p className="text-xs text-subtle">
            Alerts that are already open keep their name and severity.
          </p>
        )}
      </section>

      <RulePreview
        source={draft.source}
        groupBy={draft.groupBy}
        state={preview}
        blocked={draft.source === 'audit' && !mayUseAudit ? AUDIT_TEST_REASON : null}
        disabled={saving}
        onRun={() => {
          if (isComplete()) void runPreview();
        }}
      />

      {message && (
        <p
          role="alert"
          className="rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          {message}
        </p>
      )}
      <div className="flex justify-end gap-3 border-t border-line pt-4">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={saving || !!newest || !dirty}>
          {saving ? 'Saving…' : isNew ? 'Create rule' : 'Save'}
        </Button>
      </div>
    </form>
  );
};
