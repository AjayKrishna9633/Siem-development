import React from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { CodeChip, SeverityBadge } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { mitreUrl } from '@/features/events/utils/filters.ts';
import { GROUP_LABELS, SOURCE_LABELS, TYPE_LABELS } from '../constants/ruleFields.ts';
import type { IRule } from '../types/rule.types.ts';
import { ruleAlertsPath } from '../utils/links.ts';
import { conditionText, ruleSentence } from '../utils/sentence.ts';
import { FailingBadge, RuleKindBadges, RuleStateBadge } from './RuleBadges.tsx';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[7rem_1fr] gap-3 border-b border-line py-2.5 last:border-0">
    <dt>
      <MonoLabel>{label}</MonoLabel>
    </dt>
    <dd className="min-w-0 break-words text-sm text-ink">{children}</dd>
  </div>
);

// Everyone sees that a rule fails; the server sends the reason only to people who can edit rules.
const FailingNotice: React.FC<{ rule: IRule; canEdit: boolean }> = ({ rule, canEdit }) => (
  <div
    role="alert"
    className="space-y-2 rounded border border-critical/40 bg-critical/10 px-3 py-2 text-sm text-ink"
  >
    <p>
      This rule isn&apos;t raising alerts right now. SIEMple keeps retrying, and catches up once it
      works.
    </p>
    {canEdit ? (
      <>
        {rule.lastError && (
          <p className="break-words font-mono text-xs text-critical">{rule.lastError}</p>
        )}
        <p className="text-muted">
          Turning it off and on again skips the events it hasn&apos;t read yet.
        </p>
      </>
    ) : (
      <p className="text-muted">Tell a Tier 2 analyst or an administrator.</p>
    )}
  </div>
);

export const RuleDetails: React.FC<{ rule: IRule; canEdit: boolean }> = ({ rule, canEdit }) => (
  <div className="space-y-6">
    <div className="flex flex-wrap items-center gap-2">
      <SeverityBadge severity={rule.severity} />
      <RuleStateBadge rule={rule} />
      {rule.failing && <FailingBadge />}
      <RuleKindBadges rule={rule} />
    </div>

    {rule.archivedAt && (
      <p className="rounded border border-line-strong bg-raised px-3 py-2 text-sm text-ink">
        Archived on <LocalTime value={rule.archivedAt} format="date" />. It raises no new alerts and
        can&apos;t be changed.
      </p>
    )}
    {rule.failing && <FailingNotice rule={rule} canEdit={canEdit} />}

    <p className="text-sm leading-relaxed text-ink">{ruleSentence(rule)}</p>

    <dl>
      {rule.description && <Row label="Description">{rule.description}</Row>}
      <Row label="Watches">{SOURCE_LABELS[rule.source]}</Row>
      <Row label="Conditions">
        <ul className="space-y-1">
          {rule.conditions.map((condition, i) => (
            <li key={i}>{conditionText(rule.source, condition)}</li>
          ))}
        </ul>
      </Row>
      <Row label="Alerts on">
        {rule.type === 'match'
          ? TYPE_LABELS.match
          : `${rule.thresholdCount} matches within ${rule.windowMinutes} min`}
      </Row>
      <Row label="Grouped by">{GROUP_LABELS[rule.groupBy]}</Row>
      <Row label="MITRE">
        <div className="flex flex-wrap gap-2">
          {rule.mitreIds.map((id) => {
            const url = mitreUrl(id);
            return url ? (
              <a
                key={id}
                href={url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 font-mono text-xs text-accent hover:underline"
              >
                {id}
                <ExternalLink className="size-3" />
              </a>
            ) : (
              <CodeChip key={id}>{id}</CodeChip>
            );
          })}
        </div>
      </Row>
      <Row label="Last fired">
        <LocalTime value={rule.lastFiredAt} empty="Never" />
      </Row>
      <Row label="Alerts, 24 h">{rule.recentAlerts}</Row>
      {/* Not on the number: the list goes by last activity and further back, so they can differ. */}
      <Row label="Alerts, 90 d">
        <Link to={ruleAlertsPath(rule.id)} className="text-accent hover:underline">
          View alerts
        </Link>
      </Row>
      <Row label="Created">
        <LocalTime value={rule.createdAt} />
        <span className="ml-2 text-xs text-muted">
          {rule.builtin ? 'by SIEMple' : rule.createdBy ? `by ${rule.createdBy.name}` : ''}
        </span>
      </Row>
      {rule.version > 0 && (
        <Row label="Last changed">
          <LocalTime value={rule.updatedAt} />
          {rule.updatedBy && (
            <span className="ml-2 text-xs text-muted">by {rule.updatedBy.name}</span>
          )}
        </Row>
      )}
    </dl>
  </div>
);
