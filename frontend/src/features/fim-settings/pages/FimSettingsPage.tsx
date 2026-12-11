import React, { useCallback, useState } from 'react';
import { FileSearch } from 'lucide-react';
import { toast } from 'sonner';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { SettingsTabs } from '@/components/common/SettingsTabs.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { apiErrorMessage } from '@/lib/errors.ts';
import { fimSettingsService } from '../api/fimSettingsApi.ts';
import { FimDefaultsPanel } from '../components/FimDefaultsPanel.tsx';
import { PathListEditor } from '../components/PathListEditor.tsx';
import type {
  FimBaselineApply,
  FimExtras,
  FimFieldErrors,
  FimListKind,
  FimOs,
  IFimSettings,
} from '../types/fimSettings.types.ts';
import {
  OS_LABELS,
  fieldErrorsFrom,
  isChangedElsewhere,
  sameExtras,
  shiftErrorsAfterRemove,
} from '../utils/fimSettings.ts';

const OSES: readonly FimOs[] = ['linux', 'windows'];

const announce = (baseline: FimBaselineApply) => {
  if (baseline === null) toast.info('Nothing changed, so nothing was saved.');
  if (baseline === 'applied') {
    toast.success('Saved. Agents reload their configuration within a minute or two.');
  }
  if (baseline === 'pending') {
    toast.warning(
      "Saved. Wazuh can't be reached right now, so agents get the change once it answers (SIEMple checks every hour).",
    );
  }
  if (baseline === 'conflict') {
    toast.error(
      "Saved, but SIEMple's block in the agent configuration is damaged, so agents don't have it yet. Check the server log.",
    );
  }
};

export const FimSettingsPage: React.FC = () => {
  const fetchSettings = useCallback(() => fimSettingsService.get(), []);
  const { data, error, reload } = useRemote(
    fetchSettings,
    'Failed to load the file integrity settings.',
  );
  // The last version known to be stored, and the administrator's edits on top of it.
  const [stored, setStored] = useState<IFimSettings | null>(null);
  const [draft, setDraft] = useState<FimExtras | null>(null);
  const [errors, setErrors] = useState<FimFieldErrors>({});
  const [os, setOs] = useState<FimOs>('linux');
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);

  const settings = stored ?? data;
  const extras = draft ?? settings?.extras ?? null;
  const dirty = !!settings && !!draft && !sameExtras(draft, settings.extras);

  const edit = (target: FimOs, kind: FimListKind, paths: string[]) => {
    if (!extras) return;
    setDraft({ ...extras, [target]: { ...extras[target], [kind]: paths } });
  };

  const discard = () => {
    setDraft(null);
    setErrors({});
  };

  const reloadFromServer = () => {
    setStored(null);
    discard();
    setStale(false);
    reload();
  };

  const save = async () => {
    if (!settings || !extras) return;
    setSaving(true);
    try {
      const result = await fimSettingsService.save(extras, settings.version);
      setStored(result.settings);
      setDraft(null);
      setErrors({});
      announce(result.baseline);
    } catch (err: unknown) {
      const fields = fieldErrorsFrom(err);
      if (Object.keys(fields).length > 0) {
        setErrors(fields);
        // Show the system with the first refused entry.
        const first = Object.keys(fields)[0]?.split('.')[0];
        if (first === 'linux' || first === 'windows') setOs(first);
        toast.error('Some paths were refused. Fix or remove them, then save again.');
      } else if (isChangedElsewhere(err)) {
        setStale(true);
      } else {
        toast.error(apiErrorMessage(err, 'The file integrity settings could not be saved.'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page className="max-w-6xl">
      <PageHeader
        title="File integrity"
        description="Extra paths agents watch or leave out, added to what SIEMple watches by default."
        crumbs={[{ label: 'Settings' }, { label: 'File integrity' }]}
        icon={<FileSearch className="size-5" />}
      />
      <SettingsTabs />

      {error && !settings && (
        <p role="alert" className="text-sm text-critical">
          {error}
        </p>
      )}

      {settings && extras && (
        <>
          {stale && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded border border-high/50 bg-high/10 px-4 py-3 text-sm text-ink"
            >
              <span>
                Someone else changed these paths since you opened the page. Reload to see their
                changes; yours are not saved.
              </span>
              <Button variant="outline" size="sm" onClick={reloadFromServer}>
                Reload
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented options={OSES} value={os} onChange={setOs} />
            <span className="text-xs text-subtle">
              Last changed <LocalTime value={settings.updatedAt} empty="never" />
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="space-y-4">
              <PathListEditor
                key={`${os}-watch`}
                os={os}
                kind="watch"
                title={`Your watched paths (${OS_LABELS[os]})`}
                description="Watched as files change, with who made the change where the host can record it. Changed lines are never kept for these paths, so file contents don't leave the host. A folder includes everything in it; * matches one folder name."
                paths={extras[os].watch}
                errors={errors}
                limit={settings.limits.perList}
                maxLength={settings.limits.pathLength}
                disabled={saving}
                onAdd={(path) => edit(os, 'watch', [...extras[os].watch, path])}
                onRemove={(index) => {
                  edit(
                    os,
                    'watch',
                    extras[os].watch.filter((_, i) => i !== index),
                  );
                  setErrors((e) => shiftErrorsAfterRemove(e, os, 'watch', index));
                }}
              />
              <PathListEditor
                key={`${os}-ignore`}
                os={os}
                kind="ignore"
                title={`Your ignored paths (${OS_LABELS[os]})`}
                description="Left out of file integrity on every agent. Matched from the start of the path, ignoring case: /opt/app/cache also covers /opt/app/cache-old. SIEMple refuses an ignore that would hide one of its own paths."
                paths={extras[os].ignore}
                errors={errors}
                limit={settings.limits.perList}
                maxLength={settings.limits.pathLength}
                disabled={saving}
                onAdd={(path) => edit(os, 'ignore', [...extras[os].ignore, path])}
                onRemove={(index) => {
                  edit(
                    os,
                    'ignore',
                    extras[os].ignore.filter((_, i) => i !== index),
                  );
                  setErrors((e) => shiftErrorsAfterRemove(e, os, 'ignore', index));
                }}
              />
            </div>
            <FimDefaultsPanel defaults={settings.defaults[os]} />
          </div>

          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-canvas/95 py-3">
            <span className="mr-auto text-xs text-muted">
              {dirty
                ? 'Unsaved changes. Saving applies them to every agent, Linux and Windows.'
                : 'Saving makes every agent reload its configuration.'}
            </span>
            <Button variant="ghost" disabled={!dirty || saving} onClick={discard}>
              Discard
            </Button>
            <Button variant="primary" disabled={!dirty || saving || stale} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </>
      )}
    </Page>
  );
};
