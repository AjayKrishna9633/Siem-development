import React from 'react';
import { UserX, FileDiff } from 'lucide-react';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import type { IFimCapabilities } from '../types/fim.types.ts';

const Notice: React.FC<{
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  fix: React.ReactNode | null;
}> = ({ icon, title, children, fix }) => (
  <div
    role="note"
    aria-label={title}
    className="flex gap-3 border-b border-line bg-medium/10 px-4 py-3 text-sm text-ink"
  >
    <span className="mt-0.5 shrink-0 text-medium">{icon}</span>
    <div className="space-y-1">
      <p className="font-medium">{title}</p>
      <p className="text-muted">{children}</p>
      {fix && <p className="text-muted">{fix}</p>}
    </div>
  </div>
);

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="font-mono text-xs text-ink">{children}</code>
);

// What the agent can't record, above its Files tab. Nothing is shown while it works, or when
// SIEMple can't tell. The fix is for the people who look after agents.
export const FimCapabilityNotices: React.FC<{
  capabilities: IFimCapabilities | null;
  showFix: boolean;
}> = ({ capabilities, showFix }) => {
  if (!capabilities) return null;
  const { whodata, diff, diffFailure } = capabilities;
  const diffFix = showFix ? (
    <>
      To fix it, install the diff program on the agent (<Code>apt install diffutils</Code> or{' '}
      <Code>dnf install diffutils</Code>). Changes after that show their lines.
    </>
  ) : null;

  return (
    <>
      {whodata === 'fallback' && (
        <Notice
          icon={<UserX className="size-4" />}
          title="Who made each change isn't recorded on this agent"
          fix={
            showFix ? (
              <>
                To fix it on Linux, install and start auditd (<Code>apt install auditd</Code> or{' '}
                <Code>dnf install audit</Code>, then <Code>systemctl enable --now auditd</Code>),
                then restart the Wazuh agent.
              </>
            ) : null
          }
        >
          The agent couldn't start whodata, usually because auditd isn't running, so it watches
          files in real time instead. Changes still appear, without the user and process behind
          them.
        </Notice>
      )}
      {diff === 'failing' && (
        <Notice
          icon={<FileDiff className="size-4" />}
          title="Config file changes arrive without the changed lines"
          fix={diffFix}
        >
          The agent couldn't run the diff program
          {diffFailure && (
            <>
              {' '}
              for its latest change, to <Code>{diffFailure.path}</Code> (
              <RelativeTime value={diffFailure.eventTime} />)
            </>
          )}
          . Wazuh still reports that the file changed, but not what changed inside it.
        </Notice>
      )}
      {diff === 'not-installed' && (
        <Notice
          icon={<FileDiff className="size-4" />}
          title="Config file changes will likely arrive without the changed lines"
          fix={diffFix}
        >
          This agent's package list has no diffutils, which provides the diff program Wazuh uses to
          show what changed inside a config file.
        </Notice>
      )}
    </>
  );
};
