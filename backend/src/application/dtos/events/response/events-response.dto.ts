import type {
  IEventPage,
  ISecurityEvent,
  ISecurityEventDetail,
} from '../../../types/use-case/event.types.ts';

export interface IEventDto {
  id: string;
  time: string;
  rule: {
    id: string;
    level: number;
    description: string | null;
    groups: string[];
    mitre: { ids: string[]; tactics: string[] };
  };
  agent: { id: string; name: string; ip: string | null };
  srcIp: string | null;
  srcUser: string | null;
  dstUser: string | null;
  location: string;
  decoder: string;
}

export interface IEventDetailDto extends IEventDto {
  receivedAt: string;
  manager: string;
  // The whole alert as Wazuh wrote it.
  raw: Record<string, unknown>;
}

export interface IEventPageDto {
  items: IEventDto[];
  nextCursor: string | null;
}

export const toEventDto = (e: ISecurityEvent): IEventDto => ({
  id: e.id,
  time: e.eventTime,
  rule: {
    id: e.ruleId,
    level: e.ruleLevel,
    description: e.ruleDescription,
    groups: e.ruleGroups,
    mitre: { ids: e.mitreIds, tactics: e.mitreTactics },
  },
  agent: { id: e.agentId, name: e.agentName, ip: e.agentIp },
  srcIp: e.srcIp,
  srcUser: e.srcUser,
  dstUser: e.dstUser,
  location: e.location,
  decoder: e.decoder,
});

export const toEventDetailDto = (e: ISecurityEventDetail): IEventDetailDto => ({
  ...toEventDto(e),
  receivedAt: e.receivedAt,
  manager: e.managerName,
  raw: e.event,
});

export const toEventPageDto = (page: IEventPage): IEventPageDto => ({
  items: page.items.map(toEventDto),
  nextCursor: page.nextCursor,
});
