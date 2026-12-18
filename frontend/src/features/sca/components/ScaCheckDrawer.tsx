import React from 'react';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { CodeChip, Tag } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { CONDITION_TEXT, TARGET_LABELS } from '../utils/sca.ts';
import type { IScaCheck } from '../types/sca.types.ts';
import { ScaResultBadge } from './ScaResultBadge.tsx';

interface IScaCheckDrawerProps {
  check: IScaCheck | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section aria-label={title} className="space-y-2">
    <MonoLabel>{title}</MonoLabel>
    {children}
  </section>
);

const Prose: React.FC<{ text: string }> = ({ text }) => (
  <p className="whitespace-pre-line break-words text-sm text-ink">{text}</p>
);

export const ScaCheckDrawer: React.FC<IScaCheckDrawerProps> = ({
  check,
  loading,
  error,
  onClose,
}) => (
  <Drawer
    label="Check"
    title={check ? check.title : 'Check'}
    description={check ? `Check ${check.id}` : undefined}
    onClose={onClose}
  >
    {check ? (
      <CheckDetails check={check} />
    ) : (
      <p
        className={error ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
        role={error ? 'alert' : undefined}
      >
        {error ?? (loading ? 'Loading check…' : 'This check could not be found.')}
      </p>
    )}
  </Drawer>
);

const CheckDetails: React.FC<{ check: IScaCheck }> = ({ check }) => {
  const targets = TARGET_LABELS.flatMap(([key, label]) => {
    const value = check.targets[key];
    return value ? [{ key, label, value }] : [];
  });
  const checked = check.rules.length > 0 || targets.length > 0;

  return (
    <div className="space-y-6">
      <ScaResultBadge result={check.result} />

      {check.result === 'not_applicable' && check.reason && (
        <Section title="Why N/A">
          <p className="break-words font-mono text-xs text-ink">{check.reason}</p>
        </Section>
      )}
      {check.description && (
        <Section title="Description">
          <Prose text={check.description} />
        </Section>
      )}
      {check.rationale && (
        <Section title="Rationale">
          <Prose text={check.rationale} />
        </Section>
      )}
      {check.remediation && (
        <Section title="Remediation">
          {/* Preformatted: it often holds commands, and the line breaks matter. */}
          <pre className="whitespace-pre-wrap break-words rounded border border-line bg-canvas p-3 font-mono text-xs text-ink">
            {check.remediation}
          </pre>
        </Section>
      )}
      {checked && (
        <Section title="What it checked">
          {check.condition && (
            <p className="text-xs text-muted">
              {CONDITION_TEXT[check.condition] ?? `Condition: ${check.condition}`}
            </p>
          )}
          {check.rules.length > 0 && (
            <ul className="space-y-1.5">
              {check.rules.map((rule, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Tag className="shrink-0">{rule.type}</Tag>
                  <code className="min-w-0 break-all font-mono text-xs text-ink">{rule.rule}</code>
                </li>
              ))}
            </ul>
          )}
          {targets.length > 0 && (
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
              {targets.map((t) => (
                <React.Fragment key={t.key}>
                  <dt>
                    <MonoLabel>{t.label}</MonoLabel>
                  </dt>
                  <dd className="break-all font-mono text-xs text-ink">{t.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
        </Section>
      )}
      {check.compliance.length > 0 && (
        <Section title="Compliance">
          <dl className="space-y-2">
            {check.compliance.map((c) => (
              <div key={c.framework} className="flex flex-wrap items-center gap-1.5">
                <dt className="w-36 shrink-0 text-xs text-muted" title={c.framework}>
                  {c.label}
                </dt>
                <dd className="flex flex-wrap gap-1.5">
                  {c.values.map((v) => (
                    <CodeChip key={v}>{v}</CodeChip>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </div>
  );
};
