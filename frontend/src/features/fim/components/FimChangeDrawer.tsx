import React, { useState } from 'react';
import { Link } from 'react-router';
import { Braces, Check, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { copyText } from '@/utils/copyText.ts';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CodeChip } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { FILE_FIELDS, changedThing, describeChange, formatValue } from '../utils/fim.ts';
import type { IFimChangeDetail, IFimFileState } from '../types/fim.types.ts';
import { ChangeBadge } from './ChangeBadge.tsx';
import { DiffView } from './DiffView.tsx';

interface IFimChangeDrawerProps {
  change: IFimChangeDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  // Shows every change to this file (left out where that's the current view).
  onShowFile?: (path: string) => void;
}

const exactTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
};

// How Wazuh noticed the change: watching the path, watching with who-did-it, or at a scan.
const noticed = (mode: string | null) =>
  mode === 'realtime'
    ? 'in real time'
    : mode === 'whodata'
      ? 'in real time, with who did it'
      : 'at a scan';

const mitreUrl = (id: string) => {
  const m = /^T(\d{4})(?:\.(\d{3}))?$/.exec(id);
  return m ? `https://attack.mitre.org/techniques/T${m[1]}/${m[2] ? `${m[2]}/` : ''}` : null;
};

const HASHES: (keyof IFimFileState)[] = ['md5', 'sha1', 'sha256'];
// Shown only on request when SHA-256, the one to look up, is there.
const EXTRA_HASHES: (keyof IFimFileState)[] = ['md5', 'sha1'];

// A before, after or current value. Hashes get a copy button, to paste into a lookup tool.
const Value: React.FC<{ text: string; copyLabel: string | null }> = ({ text, copyLabel }) => {
  const [copied, setCopied] = useState(false);
  if (!copyLabel || text === '—') return <>{text}</>;

  const copy = async () => {
    try {
      await copyText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error('Copy failed. Select the text and copy it by hand.');
    }
  };
  const Icon = copied ? Check : Copy;

  return (
    <span className="flex items-start gap-1">
      <span className="min-w-0">{text}</span>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copyLabel}
        title={copied ? 'Copied' : 'Copy'}
        className="-mt-1 grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Icon className="size-3.5" />
      </button>
    </span>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section aria-label={title} className="space-y-2">
    <MonoLabel>{title}</MonoLabel>
    {children}
  </section>
);

export const FimChangeDrawer: React.FC<IFimChangeDrawerProps> = ({
  change,
  loading,
  error,
  onClose,
  onShowFile,
}) => (
  <Drawer
    label={
      change && changedThing(change) !== 'file'
        ? `R${changedThing(change).slice(1)} change`
        : 'File change'
    }
    title={change ? change.path : 'File change'}
    description={change ? exactTime(change.time) : undefined}
    onClose={onClose}
  >
    {change ? (
      <ChangeDetails change={change} onShowFile={onShowFile} />
    ) : (
      <p
        className={error ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
        role={error ? 'alert' : undefined}
      >
        {error ?? (loading ? 'Loading change…' : 'This change could not be found.')}
      </p>
    )}
  </Drawer>
);

const ChangeDetails: React.FC<{
  change: IFimChangeDetail;
  onShowFile?: (path: string) => void;
}> = ({ change, onShowFile }) => {
  const [showRaw, setShowRaw] = useState(false);
  const [showHashes, setShowHashes] = useState(false);
  const changed = new Set(Object.keys(change.before) as (keyof IFimFileState)[]);
  const rows =
    change.change === 'modified'
      ? FILE_FIELDS.filter((f) => changed.has(f.key))
      : FILE_FIELDS.filter((f) => change.after[f.key] !== null);
  const extras = rows.some((f) => f.key === 'sha256')
    ? rows.filter((f) => EXTRA_HASHES.includes(f.key))
    : [];
  const visible = showHashes ? rows : rows.filter((f) => !extras.includes(f));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <ChangeBadge change={change.change} />
        <span className="text-sm text-ink">{describeChange(change)}</span>
        <span className="text-xs text-muted">· noticed {noticed(change.mode)}</span>
      </div>

      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
        {change.valueName && (
          <>
            <dt>
              <MonoLabel>Value</MonoLabel>
            </dt>
            <dd className="break-all font-mono text-xs">{change.valueName}</dd>
          </>
        )}
        <dt>
          <MonoLabel>Agent</MonoLabel>
        </dt>
        <dd>
          <Link
            to={`/agents/${change.agent.id}?tab=files`}
            className="text-ink hover:text-accent hover:underline"
          >
            {change.agent.name}
          </Link>
          <span className="ml-2 font-mono text-xs text-muted">{change.agent.id}</span>
        </dd>
        <dt>
          <MonoLabel>Who</MonoLabel>
        </dt>
        <dd>
          {change.who ? (
            <span>
              {change.who.user ?? 'unknown user'}
              {change.who.loginUser && change.who.loginUser !== change.who.user && (
                <span className="text-muted"> (logged in as {change.who.loginUser})</span>
              )}
              {change.who.process && (
                <span className="block break-all font-mono text-xs text-muted">
                  {change.who.process}
                  {change.who.processId !== null && ` · PID ${change.who.processId}`}
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted">Not recorded on this host</span>
          )}
        </dd>
        <dt>
          <MonoLabel>Rule</MonoLabel>
        </dt>
        <dd className="flex flex-wrap items-center gap-2">
          <CodeChip>{change.rule.id}</CodeChip>
          <span className="text-xs text-muted">level {change.rule.level}</span>
          {change.rule.mitre.map((id) => {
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
            ) : null;
          })}
        </dd>
      </dl>

      <Section
        title={
          change.change === 'modified'
            ? 'What changed'
            : change.change === 'deleted'
              ? `The ${changedThing(change)} as it last was`
              : `The new ${changedThing(change)}`
        }
      >
        {rows.length === 0 ? (
          <p className="text-sm text-muted">Wazuh reported no details.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="w-20 py-1.5 sm:w-28 pr-3 font-mono text-[11px] font-normal uppercase text-muted">
                  Field
                </th>
                {change.change === 'modified' && (
                  <th className="py-1.5 pr-3 font-mono text-[11px] font-normal uppercase text-muted">
                    Before
                  </th>
                )}
                <th className="py-1.5 font-mono text-[11px] font-normal uppercase text-muted">
                  {change.change === 'modified' ? 'After' : 'Value'}
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((field) => (
                <tr key={field.key} className="border-b border-line last:border-0 align-top">
                  <td className="py-2 pr-3 text-muted">{field.label}</td>
                  {change.change === 'modified' && (
                    <td
                      className={`break-all py-2 pr-3 text-muted ${field.mono ? 'font-mono text-xs' : ''}`}
                    >
                      <Value
                        text={formatValue(field.key, change.before[field.key])}
                        copyLabel={HASHES.includes(field.key) ? `Copy ${field.label} before` : null}
                      />
                    </td>
                  )}
                  <td
                    className={`break-all py-2 text-ink ${field.mono ? 'font-mono text-xs' : ''}`}
                  >
                    <Value
                      text={formatValue(field.key, change.after[field.key])}
                      copyLabel={
                        HASHES.includes(field.key)
                          ? `Copy ${field.label}${change.change === 'modified' ? ' after' : ''}`
                          : null
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {extras.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={showHashes}
            onClick={() => setShowHashes((v) => !v)}
          >
            {showHashes ? 'Hide' : 'Show'} {extras.map((f) => f.label).join(' and ')}
          </Button>
        )}
      </Section>

      {change.change === 'modified' && (
        <Section title={changedThing(change) === 'file' ? 'Changed lines' : 'Changed data'}>
          <DiffView diff={change.diff} thing={changedThing(change)} />
        </Section>
      )}

      <div className="flex flex-wrap gap-2">
        {onShowFile && (
          <Button size="sm" variant="outline" onClick={() => onShowFile(change.path)}>
            Every change to this {changedThing(change) === 'file' ? 'file' : 'key'}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          icon={<Braces className="size-3.5" />}
          aria-expanded={showRaw}
          onClick={() => setShowRaw((v) => !v)}
        >
          {showRaw ? 'Hide raw alert' : 'Show raw alert'}
        </Button>
      </div>
      {showRaw && (
        <pre
          aria-label="Raw alert"
          className="max-h-96 overflow-auto rounded border border-line-strong bg-canvas p-3 font-mono text-xs text-ink"
        >
          {JSON.stringify(change.raw, null, 2)}
        </pre>
      )}
    </div>
  );
};
