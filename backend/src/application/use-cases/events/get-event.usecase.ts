import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { ISecurityEventRepository } from '../../interfaces/repositories/security-event.repository.interface.ts';
import type { IGetEventUseCase } from '../../interfaces/use-cases/events.interface.ts';
import type { IGetEventInput } from '../../dtos/events/request/events-request.dto.ts';
import type { ISecurityEventDetail } from '../../types/use-case/event.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { assertPermission } from '../shared/access.ts';

@injectable()
export class GetEventUseCase implements IGetEventUseCase {
  constructor(
    @inject(TYPES.SecurityEventRepository) private readonly _events: ISecurityEventRepository,
  ) {}

  async execute(input: IGetEventInput): Promise<ISecurityEventDetail> {
    assertPermission(input.actor, Permission.ALERTS_VIEW);
    const event = await this._events.findById(input.id);
    if (!event) throw new AppError(AppErrorCode.EVENT_NOT_FOUND, ErrorMessage.EVENT_NOT_FOUND);
    return event;
  }
}
