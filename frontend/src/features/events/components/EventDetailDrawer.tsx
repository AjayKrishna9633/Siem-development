import React, { useState } from 'react';
import { Link } from 'react-router';
import { Braces, Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Drawer } from '@/components/ui/Drawer.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CodeChip, Tag } from '@/components/ui/Badge.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { copyText } from '@/utils/copyText.ts';
import { mitreUrl } from '../utils/filters.ts';
import type { IEventDetail } from '../types/event.types.ts';
import { EventSeverity } from './EventSeverity.tsx';

interface IEventDetailDrawerProps {
  event: IEventDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  // Shows only this group's events; left out where filtering isn't offered.
  onFilterGroup?: (group: string) => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[7rem_1fr] gap-3 border-b border-line py-2.5 last:border-0">
    <dt>
      <MonoLabel>{label}</MonoLabel>
    </dt>
    <dd className="min-w-0 break-words text-sm text-ink">{children}</dd>
  </div>
);

const Mono: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="break-all font-mono text-xs">{children}</span>
);

const Empty = () => <span className="text-muted">—</span>;

const exactTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
};

const textField = (raw: Record<string, unknown>, key: string): string | null => {
  const value = raw[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
};

export const EventDetailDrawer: React.FC<IEventDetailDrawerProps> = ({
  event,
  loading,
  error,
  onClose,
  onFilterGroup,
}) => (
  <Drawer
    label="Event"
    title={event ? (event.rule.description ?? `Rule ${event.rule.id}`) : 'Event'}
    description={event ? exactTime(event.time) : undefined}
    onClose={onClose}
  >
    {event ? (
      <EventDetails event={event} onFilterGroup={onFilterGroup} />
    ) : (
      <p
        className={error ? 'text-sm text-high' : 'font-mono text-xs text-muted'}
        role={error ? 'alert' : undefined}
      >
        {error ?? (loading ? 'Loading event…' : 'This event could not be found.')}
      </p>
    )}
  </Drawer>
);

const EventDetails: React.FC<{
  event: IEventDetail;
  onFilterGroup?: (group: string) => void;
}> = ({ event, onFilterGroup }) => {
  const [showRaw, setShowRaw] = useState(false);
  const fullLog = textField(event.raw, 'full_log');
  const previous = textField(event.raw, 'previous_output');
  const rawJson = JSON.stringify(event.raw, null, 2);

  const copyRaw = async () => {
    try {
      await copyText(rawJson);
      toast.success('Copied the raw alert');
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <EventSeverity level={event.rule.level} />
        {event.rule.groups.map((group) =>
          onFilterGroup ? (
            <button
              key={group}
              type="button"
              title="Show only events of this type"
              onClick={() => onFilterGroup(group)}
              className="rounded-sm hover:ring-1 hover:ring-accent/60"
            >
              <Tag>{group}</Tag>
            </button>
          ) : (
            <Tag key={group}>{group}</Tag>
          ),
        )}
      </div>

      <dl>
        <Row label="Time">
          <Mono>{event.time}</Mono>
        </Row>
        <Row label="Agent">
          <Link
            to={`/agents/${event.agent.id}`}
            className="text-ink hover:text-accent hover:underline"
          >
            {event.agent.name}
          </Link>
          <p>
            <Mono>
              {event.agent.id}
              {event.agent.ip ? ` · ${event.agent.ip}` : ''}
            </Mono>
          </p>
        </Row>
        <Row label="Rule">
          <CodeChip>{event.rule.id}</CodeChip>
          <span className="ml-2 text-xs text-muted">level {event.rule.level}</span>
        </Row>
        <Row label="MITRE">
          {event.rule.mitre.ids.length > 0 ? (
            <div className="space-y-1">
              {event.rule.mitre.ids.map((id) => {
                const url = mitreUrl(id);
                return url ? (
                  <a
                    key={id}
                    href={url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="mr-2 inline-flex items-center gap-1 font-mono text-xs text-accent hover:underline"
                  >
                    {id}
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <CodeChip key={id}>{id}</CodeChip>
                );
              })}
              {event.rule.mitre.tactics.length > 0 && (
                <p className="text-xs text-muted">{event.rule.mitre.tactics.join(', ')}</p>
              )}
            </div>
          ) : (
            <Empty />
          )}
        </Row>
        <Row label="Source IP">{event.srcIp ? <Mono>{event.srcIp}</Mono> : <Empty />}</Row>
        <Row label="Source user">{event.srcUser ? <Mono>{event.srcUser}</Mono> : <Empty />}</Row>
        <Row label="Target user">{event.dstUser ? <Mono>{event.dstUser}</Mono> : <Empty />}</Row>
        <Row label="Log source">
          <Mono>{event.location}</Mono>
          <p className="text-xs text-muted">decoder {event.decoder}</p>
        </Row>
        <Row label="Stored">
          <Mono>{event.receivedAt}</Mono>
        </Row>
        <Row label="Event ID">
          <Mono>{event.id}</Mono>
        </Row>
      </dl>

      {fullLog && (
        <section aria-label="Log line">
          <MonoLabel>Log line</MonoLabel>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-line-strong bg-canvas p-3 font-mono text-xs text-ink">
            {fullLog}
          </pre>
        </section>
      )}

      {previous && (
        <section aria-label="Earlier log lines">
          <MonoLabel>Earlier log lines that led to this alert</MonoLabel>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-line-strong bg-canvas p-3 font-mono text-xs text-muted">
            {previous}
          </pre>
        </section>
      )}

      <section>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            icon={<Braces className="size-3.5" />}
            aria-expanded={showRaw}
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? 'Hide raw alert' : 'Show raw alert'}
          </Button>
          <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={copyRaw}>
            Copy raw alert
          </Button>
        </div>
        {showRaw && (
          <pre
            aria-label="Raw alert"
            className="mt-3 max-h-96 overflow-auto rounded border border-line-strong bg-canvas p-3 font-mono text-xs text-ink"
          >
            {rawJson}
          </pre>
        )}
      </section>
    </div>
  );
};
