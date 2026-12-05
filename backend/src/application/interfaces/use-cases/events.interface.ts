import type { IPartitionMaintenanceResult } from '../../types/use-case/event.types.ts';

export interface IMaintainEventPartitionsUseCase {
  execute(): Promise<IPartitionMaintenanceResult>;
}
