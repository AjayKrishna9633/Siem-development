import React, { useRef } from 'react';
import { cn } from '@/lib/cn.ts';

export interface IInventoryTab<K extends string> {
  key: K;
  label: string;
}

interface IInventoryTabsProps<K extends string> {
  tabs: IInventoryTab<K>[];
  active: K;
  onSelect: (key: K) => void;
  idPrefix: string;
}

// A WAI-ARIA tab list: click, or the arrow keys, Home and End once a tab has focus.
export const InventoryTabs = <K extends string>({
  tabs,
  active,
  onSelect,
  idPrefix,
}: IInventoryTabsProps<K>) => {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next];
    if (!tab) return;
    onSelect(tab.key);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Inventory"
      className="flex gap-6 overflow-x-auto border-b border-line px-4"
    >
      {tabs.map((tab, index) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab.key)}
            onKeyDown={(event) => move(event, index)}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 py-3 text-sm transition-colors',
              selected
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
};
