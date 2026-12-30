import type { IActor } from '../../../types/use-case/actor.types.ts';
import type { AlertSeverity } from '../../../../domain/enums/AlertSeverity.ts';
import type { AlertStatus } from '../../../../domain/enums/AlertStatus.ts';

export interface IAlertFilterQuery {
  status?: AlertStatus[];
  severity?: AlertSeverity[];
  agentId?: string;
  // One of SIEMple's detection rules, not a Wazuh rule.
  rule?: string;
  assigneeId?: string;
  mine?: boolean;
  unassigned?: boolean;
  escalated?: boolean;
  from?: Date;
  to?: Date;
}

export interface IAlertQuery extends IAlertFilterQuery {
  // A MITRE technique id: T1110 also finds T1110.001 and the ids it replaced.
  mitre?: string;
}

export interface IListAlertsInput {
  actor: IActor;
  query: IAlertQuery;
  limit: number;
  cursor?: string;
}

export interface ICountAlertTechniquesInput {
  actor: IActor;
  query: IAlertFilterQuery;
}

export interface IAlertIdInput {
  actor: IActor;
  id: string;
}

export interface IListAlertEventsInput extends IAlertIdInput {
  limit: number;
  cursor?: string;
}

export interface IChangeAlertStatusInput extends IAlertIdInput {
  status: AlertStatus;
  version: number;
}

export interface IAssignAlertInput extends IAlertIdInput {
  assigneeId: string | null;
  version: number;
}

export interface IEscalateAlertInput extends IAlertIdInput {
  version: number;
}

export interface IAddAlertNoteInput extends IAlertIdInput {
  body: string;
}
