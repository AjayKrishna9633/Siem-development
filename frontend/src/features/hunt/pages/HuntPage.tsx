import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Bookmark, BookmarkPlus, ShieldPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Page, PageHeader } from '@/components/ui/PageHeader.tsx';
import { Panel } from '@/components/ui/Panel.tsx';
import { can, useAuthStore } from '@/features/auth';
import { EventDetailDrawer, isEventId, useEvent } from '@/features/events';
import { newRulePath, type RuleErrors } from '@/features/rules';
import { HuntForm } from '../components/HuntForm.tsx';
import { HuntResults } from '../components/HuntResults.tsx';
import { SavedHuntDialog } from '../components/SavedHuntDialog.tsx';
import { SavedHuntsDrawer } from '../components/SavedHuntsDrawer.tsx';
import type { IHunt, IHuntDraft } from '../types/hunt.types.ts';
import {
  MAX_LINK_LENGTH,
  draftOf,
  huntErrors,
  huntFromParams,
  huntKey,
  huntOf,
  huntOfSaved,
  huntToParams,
} from '../utils/hunt.ts';

const OPEN_EVENT_PARAM = 'event';

const Notice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="status" className="border-b border-line bg-medium/10 px-4 py-2.5 text-sm text-ink">
    {children}
  </p>
);

export const HuntPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawEventId = searchParams.get(OPEN_EVENT_PARAM);
  const eventId = rawEventId && isEventId(rawEventId) ? rawEventId : null;
  const opened = useEvent(eventId);

  // The URL without the open event: the hunt that was searched.
  const link = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete(OPEN_EVENT_PARAM);
    return params.toString();
  }, [searchParams]);
  const { hunt, incomplete } = useMemo(() => huntFromParams(new URLSearchParams(link)), [link]);
  const key = huntKey(hunt);
  // A link can also hold a range that ends before it starts.
  const linkErrors = hunt.conditions.length > 0 ? huntErrors(hunt, new Date()) : {};
  const active = hunt.conditions.length > 0 && !incomplete && Object.keys(linkErrors).length === 0;

  const [draft, setDraft] = useState(() => draftOf(hunt));
  const [errors, setErrors] = useState<RuleErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ key: string; fields: RuleErrors } | null>(null);
  // Searching the same hunt again starts it over.
  const [run, setRun] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Back, Forward or another link: the form follows the URL.
  const [formLink, setFormLink] = useState(link);
  if (formLink !== link) {
    setFormLink(link);
    if (huntKey(huntOf(draft)) !== key) setDraft(draftOf(hunt));
    setErrors({});
    setMessage(null);
  }

  const draftKey = huntKey(huntOf(draft));
  const edited = draftKey !== key;
  // Saved as the hunt whose results are shown, never with edits nobody has searched.
  const savable = !edited && refused?.key !== key;
  const shownErrors = {
    ...(refused?.key === draftKey && refused.fields),
    ...(!edited && linkErrors),
    ...errors,
  };

  const change = (patch: Partial<IHuntDraft>) => {
    setDraft((before) => ({ ...before, ...patch }));
    setErrors({});
    setMessage(null);
  };

  const searchFor = (next: IHunt) => {
    const problems = huntErrors(next, new Date());
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setMessage('Check the marked fields.');
      return;
    }
    const params = huntToParams(next);
    if (params.toString().length > MAX_LINK_LENGTH) {
      setMessage('This hunt is too long for a link. Use fewer values.');
      return;
    }
    setMessage(null);
    setRefused(null);
    const again = params.toString() === link;
    // Only then: the page can render with this before the new URL, and would search the old hunt.
    if (again) setRun((n) => n + 1);
    // Back returns to the hunt before.
    setSearchParams(params, { replace: again });
  };

  const openSaved = (saved: IHunt) => {
    setListOpen(false);
    setDraft(draftOf(saved));
    searchFor(saved);
  };

  const setOpenEvent = (id: string | null) => {
    const params = new URLSearchParams(link);
    if (id) params.set(OPEN_EVENT_PARAM, id);
    setSearchParams(params, { replace: true });
  };

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: 'Threat hunting' }]}
        title="Threat hunting"
        description="Searches events Wazuh recorded (level 3 and above)."
        actions={
          <Button
            variant="outline"
            icon={<Bookmark className="size-4" />}
            onClick={() => setListOpen(true)}
          >
            Saved hunts
          </Button>
        }
      />

      <Panel className="bg-raised/30">
        {incomplete && (
          <Notice>
            Part of this link wasn&apos;t valid and was left out. Check the hunt, then search.
          </Notice>
        )}
        <HuntForm
          draft={draft}
          errors={shownErrors}
          message={message}
          onChange={change}
          onSearch={() => searchFor(huntOf(draft))}
        />
      </Panel>

      <Panel aria-label="Results" className="bg-raised/30">
        {active ? (
          <>
            <div className="flex flex-wrap justify-end gap-2 border-b border-line px-4 py-2.5">
              <Button
                size="sm"
                variant="outline"
                icon={<BookmarkPlus className="size-3.5" />}
                disabled={!savable}
                onClick={() => setSaving(true)}
              >
                Save hunt
              </Button>
              {can(user, 'rules.edit') && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={<ShieldPlus className="size-3.5" />}
                  disabled={!savable}
                  onClick={() => navigate(newRulePath(hunt.conditions, hunt.q))}
                >
                  Save as rule
                </Button>
              )}
            </div>
            {edited && <Notice>You changed the hunt. Search to update the results.</Notice>}
            <HuntResults
              key={`${run}:${key}`}
              hunt={hunt}
              selectedId={eventId}
              onSelect={(event) => setOpenEvent(event.id)}
              onRefused={(fields) => setRefused({ key, fields })}
            />
          </>
        ) : (
          <p className="px-4 py-12 text-center text-sm text-muted">
            Set the conditions, then search.
          </p>
        )}
      </Panel>

      {listOpen && (
        <SavedHuntsDrawer
          onOpen={(saved) => openSaved(huntOfSaved(saved))}
          onClose={() => setListOpen(false)}
        />
      )}
      {saving && <SavedHuntDialog hunt={hunt} onClose={() => setSaving(false)} />}

      {eventId && (
        <EventDetailDrawer
          event={opened.event}
          loading={opened.loading}
          error={opened.error}
          onClose={() => setOpenEvent(null)}
        />
      )}
    </Page>
  );
};
