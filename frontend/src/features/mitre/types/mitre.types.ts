import type { AlertRange, AlertStatusFilter } from '@/features/alerts/types/alert.types.ts';
import type { Severity } from '@/lib/severity.ts';

export interface ISubTechniqueCount {
  id: string;
  count: number;
}

export interface ITechniqueCount {
  id: string;
  count: number;
  severities: Record<Severity, number>;
  subTechniques: ISubTechniqueCount[];
}

// GET /api/alerts/mitre. An alert with two techniques counts in both.
export interface ITechniqueCounts {
  total: number;
  untagged: number;
  techniques: ITechniqueCount[];
}

export interface IMatrixCell {
  id: string;
  name: string | null;
  count: number;
  // Null without alerts.
  worst: Severity | null;
}

export interface IMatrixColumn {
  id: string;
  name: string;
  cells: IMatrixCell[];
  // Cells with alerts.
  seen: number;
}

export interface IMatrix {
  columns: IMatrixColumn[];
  // Techniques with alerts that have no place in our version of ATT&CK.
  other: IMatrixCell[];
  seen: number;
}

export type MatrixView = 'seen' | 'all';

// The part of the alert filters this page offers.
export interface IMatrixFilters {
  status: AlertStatusFilter;
  severity?: Severity;
  agentId?: string;
  range: AlertRange;
}
