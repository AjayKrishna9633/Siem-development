import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';

interface ICursorPagerProps {
  pageNumber: number;
  count: number;
  hasNewer: boolean;
  hasOlder: boolean;
  busy: boolean;
  onNewer: () => void;
  onOlder: () => void;
  // The navigation's accessible name, and what one row is called.
  label?: string;
  noun?: { one: string; many: string };
}

// Newer/Older paging for lists that page by cursor, newest first.
export const CursorPager: React.FC<ICursorPagerProps> = ({
  pageNumber,
  count,
  hasNewer,
  hasOlder,
  busy,
  onNewer,
  onOlder,
  label = 'Audit log pages',
  noun = { one: 'entry', many: 'entries' },
}) => (
  <nav
    aria-label={label}
    className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-3 font-mono text-[11px] text-muted"
  >
    <span aria-live="polite">
      Page {pageNumber} · {count} {count === 1 ? noun.one : noun.many}
    </span>
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        icon={<ChevronLeft className="size-3.5" />}
        disabled={!hasNewer || busy}
        onClick={onNewer}
      >
        Newer
      </Button>
      <Button size="sm" variant="outline" disabled={!hasOlder || busy} onClick={onOlder}>
        Older
        <ChevronRight className="size-3.5" />
      </Button>
    </div>
  </nav>
);
