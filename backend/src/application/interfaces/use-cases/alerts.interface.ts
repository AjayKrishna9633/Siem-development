import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IAlert,
  IAlertAssignee,
  IAlertCreationResult,
  IAlertDetail,
  IAlertEventPage,
  IAlertHistoryEntry,
  IAlertNote,
  IAlertPage,
  IAlertSummary,
  IAlertTechniqueCounts,
} from '../../types/use-case/alert.types.ts';
import type {
  IAddAlertNoteInput,
  IAlertIdInput,
  IAssignAlertInput,
  IChangeAlertStatusInput,
  ICountAlertTechniquesInput,
  IEscalateAlertInput,
  IListAlertEventsInput,
  IListAlertsInput,
} from '../../dtos/alerts/request/alert-request.dto.ts';

export interface IProcessAlertEventsUseCase {
  execute(): Promise<IAlertCreationResult>;
}

export interface IListAlertsUseCase {
  execute(input: IListAlertsInput): Promise<IAlertPage>;
}

export interface ICountAlertTechniquesUseCase {
  execute(input: ICountAlertTechniquesInput): Promise<IAlertTechniqueCounts>;
}

export interface IGetAlertSummaryUseCase {
  execute(input: { actor: IActor }): Promise<IAlertSummary>;
}

export interface IGetAlertUseCase {
  execute(input: IAlertIdInput): Promise<IAlertDetail>;
}

export interface IListAlertEventsUseCase {
  execute(input: IListAlertEventsInput): Promise<IAlertEventPage>;
}

export interface IGetAlertHistoryUseCase {
  execute(input: IAlertIdInput): Promise<IAlertHistoryEntry[]>;
}

export interface IListAlertAssigneesUseCase {
  execute(input: { actor: IActor }): Promise<IAlertAssignee[]>;
}

export interface IChangeAlertStatusUseCase {
  execute(input: IChangeAlertStatusInput): Promise<IAlert>;
}

export interface IAssignAlertUseCase {
  execute(input: IAssignAlertInput): Promise<IAlert>;
}

export interface IEscalateAlertUseCase {
  execute(input: IEscalateAlertInput): Promise<IAlert>;
}

export interface IAddAlertNoteUseCase {
  execute(input: IAddAlertNoteInput): Promise<IAlertNote>;
}
