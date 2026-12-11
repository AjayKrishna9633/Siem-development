import React, { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Panel, PanelHeader } from '@/components/ui/Panel.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Input } from '@/components/ui/Form.tsx';
import type { FimFieldErrors, FimListKind, FimOs } from '../types/fimSettings.types.ts';
import { PLACEHOLDERS, quickProblem } from '../utils/fimSettings.ts';

interface IPathListEditorProps {
  os: FimOs;
  kind: FimListKind;
  title: string;
  description: React.ReactNode;
  paths: string[];
  errors: FimFieldErrors;
  limit: number;
  maxLength: number;
  disabled?: boolean;
  onAdd: (path: string) => void;
  onRemove: (index: number) => void;
}

// One of the administrator's lists: the entries, each with the server's reason if it was
// refused, and a box to add another.
export const PathListEditor: React.FC<IPathListEditorProps> = ({
  os,
  kind,
  title,
  description,
  paths,
  errors,
  limit,
  maxLength,
  disabled,
  onAdd,
  onRemove,
}) => {
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const inputId = useId();
  const full = paths.length >= limit;
  const listError = errors[`${os}.${kind}`];

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const found = quickProblem(draft, paths, os, maxLength);
    if (found) {
      setProblem(found);
      return;
    }
    onAdd(draft.trim());
    setDraft('');
    setProblem(null);
  };

  return (
    <Panel>
      <PanelHeader
        title={title}
        actions={
          <span className="font-mono text-[11px] text-subtle">
            {paths.length} / {limit}
          </span>
        }
      />
      <div className="space-y-3 p-4">
        <p className="text-xs text-muted">{description}</p>

        {paths.length === 0 ? (
          <p className="text-xs text-subtle">None added.</p>
        ) : (
          <ul className="divide-y divide-line rounded border border-line" aria-label={title}>
            {paths.map((path, index) => {
              const error = errors[`${os}.${kind}.${index}`];
              return (
                <li key={`${path}-${index}`} className="flex items-start gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <code className="block break-all font-mono text-xs text-ink">{path}</code>
                    {error && (
                      <span role="alert" className="mt-1 block text-xs text-critical">
                        {error}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    aria-label={`Remove ${path}`}
                    icon={<X className="size-3.5" />}
                    onClick={() => onRemove(index)}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {listError && (
          <p role="alert" className="text-xs text-critical">
            {listError}
          </p>
        )}

        <form onSubmit={add} className="space-y-1.5">
          <label htmlFor={inputId} className="sr-only">
            {`Add to ${title.toLowerCase()}`}
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setProblem(null);
              }}
              placeholder={PLACEHOLDERS[os][kind]}
              className="font-mono text-xs"
              invalid={!!problem}
              disabled={disabled || full}
              maxLength={maxLength * 2}
            />
            <Button
              type="submit"
              variant="outline"
              icon={<Plus className="size-4" />}
              disabled={disabled || full}
            >
              Add
            </Button>
          </div>
          {problem && <span className="block text-xs text-critical">{problem}</span>}
          {full && !problem && (
            <span className="block text-xs text-subtle">The list is full ({limit} paths).</span>
          )}
        </form>
      </div>
    </Panel>
  );
};
