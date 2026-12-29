import React from 'react';
import { cn } from '@/lib/cn.ts';
import type { ICoverageCell, ICoverageMatrix } from '../types/mitre.types.ts';
import { CoverageCell } from './CoverageCell.tsx';
import { MatrixColumn, MatrixGrid, OtherTechniques } from './MatrixLayout.tsx';

interface ICoverageMatrixProps {
  matrix: ICoverageMatrix;
  refreshing: boolean;
  selectedId: string | null;
  onOpen: (id: string) => void;
}

const isFound = ({ state }: ICoverageCell): boolean => state === 'alerts' || state === 'events';

export const CoverageMatrix: React.FC<ICoverageMatrixProps> = ({
  matrix,
  refreshing,
  selectedId,
  onOpen,
}) => {
  const { totals } = matrix;
  return (
    <div className={cn('transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
      <MatrixGrid>
        {matrix.columns.map(({ id, name, cells }) => (
          <MatrixColumn
            key={id}
            id={id}
            name={name}
            note={`${cells.filter((cell) => cell.state === 'alerts').length} of ${cells.length} can alert`}
            hiddenOnPhone={!cells.some(isFound)}
          >
            {cells.map((cell) => (
              <li key={cell.id} className={cn(!isFound(cell) && 'max-md:hidden')}>
                <CoverageCell cell={cell} selected={cell.id === selectedId} onOpen={onOpen} />
              </li>
            ))}
          </MatrixColumn>
        ))}
      </MatrixGrid>
      <p className="border-t border-line px-3 py-2 text-xs text-muted md:hidden">
        Not listed: {totals.unknown || totals.none} techniques
        {totals.unknown > 0 ? ' that may have a Wazuh rule.' : ' without a rule.'}
      </p>
      {matrix.other.length > 0 && (
        <OtherTechniques>
          {matrix.other.map((cell) => (
            <li key={cell.id} className="w-40">
              <CoverageCell cell={cell} selected={cell.id === selectedId} onOpen={onOpen} />
            </li>
          ))}
        </OtherTechniques>
      )}
    </div>
  );
};
