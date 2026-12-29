import React from 'react';
import { cn } from '@/lib/cn.ts';
import type { IMatrix, MatrixView } from '../types/mitre.types.ts';
import { MatrixColumn, MatrixGrid, OtherTechniques } from './MatrixLayout.tsx';
import { TechniqueCell } from './TechniqueCell.tsx';

interface IMitreMatrixProps {
  matrix: IMatrix;
  view: MatrixView;
  refreshing: boolean;
  selectedId: string | null;
  onOpen: (id: string) => void;
}

export const MitreMatrix: React.FC<IMitreMatrixProps> = ({
  matrix,
  view,
  refreshing,
  selectedId,
  onOpen,
}) => {
  const quiet = matrix.columns.filter((column) => column.seen === 0);
  const shown =
    view === 'all' ? matrix.columns : matrix.columns.filter((column) => column.seen > 0);
  return (
    <div className={cn('transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
      {shown.length > 0 && (
        <MatrixGrid>
          {shown.map(({ id, name, cells, seen }) => (
            <MatrixColumn
              key={id}
              id={id}
              name={name}
              note={seen === 0 ? 'No alerts' : `${seen} technique${seen === 1 ? '' : 's'}`}
              hiddenOnPhone={seen === 0}
            >
              {cells
                .filter((cell) => view === 'all' || cell.count > 0)
                .map((cell) => (
                  <li key={cell.id} className={cn(cell.count === 0 && 'max-md:hidden')}>
                    <TechniqueCell cell={cell} selected={cell.id === selectedId} onOpen={onOpen} />
                  </li>
                ))}
            </MatrixColumn>
          ))}
        </MatrixGrid>
      )}

      {view === 'seen' && matrix.seen > 0 && quiet.length > 0 && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          No alerts in: {quiet.map((column) => column.name).join(', ')}.
        </p>
      )}

      {matrix.other.length > 0 && (
        <OtherTechniques>
          {matrix.other.map((cell) => (
            <li key={cell.id} className="w-40">
              <TechniqueCell cell={cell} selected={cell.id === selectedId} onOpen={onOpen} />
            </li>
          ))}
        </OtherTechniques>
      )}
    </div>
  );
};
