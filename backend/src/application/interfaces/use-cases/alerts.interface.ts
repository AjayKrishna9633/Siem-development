import type { IAlertCreationResult } from '../../types/use-case/alert.types.ts';

export interface IProcessAlertEventsUseCase {
  execute(): Promise<IAlertCreationResult>;
}
