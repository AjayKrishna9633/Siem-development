import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  FimChangeType,
  IFimChangeDetail,
  IFimChangePage,
} from '../../types/use-case/fim.types.ts';

export interface IFimChangeQuery {
  from?: Date;
  to?: Date;
  agentId?: string;
  change?: FimChangeType;
  path?: string;
  folder?: string;
}

export interface IListFimChangesInput {
  actor: IActor;
  query: IFimChangeQuery;
  limit: number;
  cursor?: string;
}

export interface IListFimChangesUseCase {
  execute(input: IListFimChangesInput): Promise<IFimChangePage>;
}

export interface IGetFimChangeUseCase {
  execute(input: { actor: IActor; id: string }): Promise<IFimChangeDetail>;
}
