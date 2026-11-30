import React from 'react';
import { cn } from '@/lib/cn.ts';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { ListToolbar } from '@/components/common/ListToolbar.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { useInventoryList } from '../../hooks/useInventoryList.ts';
import type { IListRows, ListSection } from '../../types/inventory.types.ts';

export interface IColumn<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

interface IInventoryListTabProps<S extends ListSection> {
  wazuhId: string;
  section: S;
  columns: IColumn<IListRows[S]>[];
  rowKey: (row: IListRows[S], index: number) => string;
  placeholder: string;
  // What an empty list means for this section, e.g. "No open ports reported".
  emptyText: string;
}

export const InventoryListTab = <S extends ListSection>({
  wazuhId,
  section,
  columns,
  rowKey,
  placeholder,
  emptyText,
}: IInventoryListTabProps<S>) => {
  const list = useInventoryList(wazuhId, section);
  const rows = list.data?.items ?? [];

  const status = (() => {
    if (list.loading && rows.length === 0) return 'LOADING...';
    if (rows.length === 0) return list.search ? `Nothing matches "${list.search}"` : emptyText;
    return null;
  })();

  return (
    <div>
      <ListToolbar
        search={list.text}
        onSearch={list.setText}
        placeholder={placeholder}
        loading={list.loading}
        onRefresh={list.reload}
        paging={list.paging}
      />
      {list.problem && (
        <p role="alert" className="border-b border-line px-4 py-2 text-xs text-high">
          {list.problem}
        </p>
      )}
      {list.error ? (
        <p role="alert" className="px-4 py-6 text-sm text-high">
          {list.error}
        </p>
      ) : (
        // A minimum width, so on a phone the table scrolls sideways instead of wrapping every cell.
        <Table aria-label={section} aria-busy={list.loading} className="min-w-[48rem]">
          <THead>
            <tr>
              {columns.map((column) => (
                <Th key={column.header}>{column.header}</Th>
              ))}
            </tr>
          </THead>
          <tbody>
            {status ? (
              <TableStatusRow colSpan={columns.length} mono>
                {status}
              </TableStatusRow>
            ) : (
              rows.map((row, index) => (
                <Tr key={rowKey(row, index)}>
                  {columns.map((column) => (
                    <Td key={column.header} className={cn('whitespace-nowrap', column.className)}>
                      {column.cell(row)}
                    </Td>
                  ))}
                </Tr>
              ))
            )}
          </tbody>
        </Table>
      )}
    </div>
  );
};
