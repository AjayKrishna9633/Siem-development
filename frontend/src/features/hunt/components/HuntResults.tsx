import React from 'react';
import { Button } from '@/components/ui/Button.tsx';
import { CursorPager } from '@/components/common/CursorPager.tsx';
import { EventsTable, useEventPages, type IEvent } from '@/features/events';
import { fieldErrorsFrom, type RuleErrors } from '@/features/rules';
import { huntService } from '../api/huntApi.ts';
import type { IHunt } from '../types/hunt.types.ts';
import { huntKey, huntQuery } from '../utils/hunt.ts';

const REFUSED = 'Check the marked fields, then search again.';

interface IHuntResultsProps {
  hunt: IHunt;
  selectedId: string | null;
  onSelect: (event: IEvent) => void;
  // The server refused some fields of this hunt.
  onRefused: (fields: RuleErrors) => void;
}

// The events of one search. The page gives every search its own, so nothing of the last one stays.
export const HuntResults: React.FC<IHuntResultsProps> = ({
  hunt,
  selectedId,
  onSelect,
  onRefused,
}) => {
  const list = useEventPages(huntKey(hunt), async (page) => {
    try {
      return await huntService.search({ ...huntQuery(hunt, new Date()), ...page });
    } catch (err: unknown) {
      const fields = fieldErrorsFrom(err);
      if (Object.keys(fields).length === 0) throw err;
      onRefused(fields);
      throw new Error(REFUSED, { cause: err });
    }
  });

  return (
    <>
      {list.error ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <p className="text-sm text-high">{list.error}</p>
          {list.error !== REFUSED && (
            <Button size="sm" variant="outline" onClick={list.reload}>
              Try again
            </Button>
          )}
        </div>
      ) : (
        <EventsTable
          showAgent
          events={list.events}
          loading={list.firstLoad}
          refreshing={list.refreshing}
          selectedId={selectedId}
          emptyText="No events match this hunt in this period. Conditions match exactly, capitals included."
          onSelect={onSelect}
        />
      )}
      <CursorPager
        label="Result pages"
        noun={{ one: 'event', many: 'events' }}
        pageNumber={list.pageNumber}
        count={list.error ? 0 : list.events.length}
        hasNewer={list.hasNewer}
        hasOlder={list.hasOlder && !list.error}
        busy={list.firstLoad || list.refreshing}
        onNewer={list.newer}
        onOlder={list.older}
      />
    </>
  );
};
