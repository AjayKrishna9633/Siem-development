import React from 'react';
import { Lock } from 'lucide-react';
import { Panel, PanelHeader } from '@/components/ui/Panel.tsx';
import { Tag } from '@/components/ui/Badge.tsx';
import type { IFimDefaults } from '../types/fimSettings.types.ts';

const Group: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <div className="space-y-1.5">
    <h4 className="font-mono text-[10px] uppercase tracking-[0.5px] text-muted">{title}</h4>
    {hint && <p className="text-xs text-subtle">{hint}</p>}
    <ul className="space-y-1">{children}</ul>
  </div>
);

const PathItem: React.FC<{ path: string; tag?: string }> = ({ path, tag }) => (
  <li className="flex flex-wrap items-center gap-2">
    <code className="break-all font-mono text-xs text-ink">{path}</code>
    {tag && <Tag>{tag}</Tag>}
  </li>
);

// What SIEMple itself watches and ignores on this system. Read-only: it's what keeps the
// persistence paths covered, and an administrator's ignores can't hide any of it.
export const FimDefaultsPanel: React.FC<{ defaults: IFimDefaults }> = ({ defaults }) => (
  <Panel>
    <PanelHeader
      title="SIEMple defaults"
      icon={<Lock className="size-3.5" />}
      subtitle="Read-only. Always applied, and your ignored paths can't hide them."
    />
    <div className="space-y-5 p-4">
      <Group title="Watched as files change">
        {defaults.watched.map((w) => (
          <PathItem key={w.path} path={w.path} tag={w.diffs ? 'changed lines' : undefined} />
        ))}
      </Group>
      {defaults.registry.length > 0 && (
        <Group title="Registry, at each scan" hint="With the new value of each change.">
          {defaults.registry.map((key) => (
            <PathItem key={key} path={key} />
          ))}
        </Group>
      )}
      {defaults.noDiff.length > 0 && (
        <Group
          title="Content never leaves the host"
          hint="Changes still alert, with sizes and hashes but no lines."
        >
          {defaults.noDiff.map((path) => (
            <PathItem key={path} path={path} />
          ))}
        </Group>
      )}
      <Group title="Ignored as noise" hint="Files the system rewrites on its own.">
        {defaults.ignored.map((path) => (
          <PathItem key={path} path={path} />
        ))}
      </Group>
    </div>
  </Panel>
);
