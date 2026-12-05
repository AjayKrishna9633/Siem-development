import type { IActor } from '../../../types/use-case/actor.types.ts';

export interface IEventQuery {
  from?: Date;
  to?: Date;
  agentId?: string;
  minLevel?: number;
  ruleId?: string;
  group?: string;
  mitre?: string;
  q?: string;
}

export interface IListEventsInput {
  actor: IActor;
  query: IEventQuery;
  limit: number;
  cursor?: string;
}

export interface IGetEventInput {
  actor: IActor;
  id: string;
}
