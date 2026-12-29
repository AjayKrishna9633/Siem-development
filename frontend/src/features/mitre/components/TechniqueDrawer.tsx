import React from 'react';
import { Link } from 'react-router';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { SeverityBadge } from '@/components/ui/Badge.tsx';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { mitreUrl } from '@/features/events/utils/filters.ts';
import { MITRE_TECHNIQUES } from '../constants/mitreTechniques.ts';
import type { IMatrixFilters, IRuleCoverage, ITechniqueCount } from '../types/mitre.types.ts';
import { alertsPath } from '../utils/filters.ts';
import { TechniqueRules } from './TechniqueRules.tsx';
import { alertCount, SEVERITIES, tacticNames } from '../utils/matrix.ts';

interface ITechniqueDrawerProps {
  id: string;
  // Undefined without alerts.
  technique?: ITechniqueCount;
  loading: boolean;
  error: string | null;
  filters: IMatrixFilters;
  noAlertsText: string;
  coverage: IRuleCoverage | null;
  coverageError: string | null;
  onClose: () => void;
}

const Counts: React.FC<{ technique: ITechniqueCount; filters: IMatrixFilters }> = ({
  technique,
  filters,
}) => {
  const path = alertsPath(filters, technique.id);
  return (
    <>
      {path && (
        <Link
          to={path}
          className="inline-flex h-9 items-center gap-2 rounded bg-accent px-3.5 text-sm font-medium text-canvas hover:bg-[#c4d6ff]"
        >
          {technique.count === 1 ? 'Show this alert' : `Show these ${technique.count} alerts`}
          <ArrowRight className="size-4" />
        </Link>
      )}
      <section>
        <MonoLabel>Alerts by severity</MonoLabel>
        <ul className="mt-2 flex flex-wrap gap-2">
          {SEVERITIES.filter((severity) => technique.severities[severity] > 0).map((severity) => (
            <li key={severity}>
              <SeverityBadge
                severity={severity}
                variant="outline"
                label={`${technique.severities[severity]} ${severity}`}
              />
            </li>
          ))}
        </ul>
      </section>
      {technique.subTechniques.length > 0 && (
        <section>
          <MonoLabel>Sub-techniques</MonoLabel>
          <ul className="mt-2 divide-y divide-line rounded border border-line">
            {technique.subTechniques.map((sub) => {
              const subPath = alertsPath(filters, sub.id);
              return (
                <li key={sub.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-sm text-ink">
                    {MITRE_TECHNIQUES[sub.id] ?? 'Unknown sub-technique'}
                    <span className="ml-2 font-mono text-[11px] text-muted">{sub.id}</span>
                  </span>
                  {subPath && (
                    <Link
                      to={subPath}
                      aria-label={`Show ${alertCount(sub.count)} for ${sub.id}`}
                      className="shrink-0 text-xs text-accent hover:underline"
                    >
                      {alertCount(sub.count)}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
};

export const TechniqueDrawer: React.FC<ITechniqueDrawerProps> = ({
  id,
  technique,
  loading,
  error,
  filters,
  noAlertsText,
  coverage,
  coverageError,
  onClose,
}) => {
  const url = mitreUrl(id);
  const tactics = tacticNames(id);
  return (
    <Drawer
      label="Technique details"
      title={MITRE_TECHNIQUES[id] ?? 'Unknown technique'}
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-xs">{id}</span>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
            >
              Read about it at MITRE
              <ExternalLink className="size-3" />
            </a>
          )}
        </span>
      }
      onClose={onClose}
    >
      <div className="space-y-6">
        {technique ? (
          <Counts technique={technique} filters={filters} />
        ) : (
          <p className="text-sm text-muted">{loading ? 'Loading…' : (error ?? noAlertsText)}</p>
        )}
        <TechniqueRules id={id} coverage={coverage} error={coverageError} />
        {tactics.length > 0 && (
          <section>
            <MonoLabel>{tactics.length === 1 ? 'Tactic' : 'Tactics'}</MonoLabel>
            <p className="mt-1 text-sm text-ink">{tactics.join(', ')}</p>
          </section>
        )}
      </div>
    </Drawer>
  );
};
