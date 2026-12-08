import type {
  IGetEventInput,
  IListEventsInput,
} from '../../dtos/events/request/events-request.dto.ts';
import type {
  IEventPage,
  IPartitionMaintenanceResult,
  ISecurityEventDetail,
} from '../../types/use-case/event.types.ts';

export interface IMaintainEventPartitionsUseCase {
  execute(): Promise<IPartitionMaintenanceResult>;
}

export interface IListEventsUseCase {
  execute(input: IListEventsInput): Promise<IEventPage>;
}

export interface IGetEventUseCase {
  execute(input: IGetEventInput): Promise<ISecurityEventDetail>;
}
