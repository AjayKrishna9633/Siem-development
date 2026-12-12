import type {
  IAlert,
  IAlertDetail,
  IAlertEventLink,
  IAlertEventPage,
  IAlertNote,
  IAlertPage,
} from '../../../types/use-case/alert.types.ts';
import { type IEventDto, toEventDto } from '../../events/response/events-response.dto.ts';

export interface IAlertDto {
  id: string;
  source: string;
  rule: {
    id: string;
    ref: string | null;
    level: number;
    description: string | null;
    mitre: string[];
  };
  severity: string;
  agent: { id: string | null; name: string | null };
  count: number;
  firstSeen: string;
  lastSeen: string;
  lastEvent: { id: string; time: string };
  status: string;
  assignee: { id: string; name: string } | null;
  escalated: boolean;
  notifiedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface IAlertEventLinkDto {
  id: string;
  time: string;
  expired: boolean;
  event: IEventDto | null;
}

export const toAlertDto = (a: IAlert): IAlertDto => ({
  id: a.id,
  source: a.source,
  rule: {
    id: a.ruleId,
    ref: a.ruleRef,
    level: a.ruleLevel,
    description: a.ruleDescription,
    mitre: a.mitreIds,
  },
  severity: a.severity,
  agent: { id: a.agentId, name: a.agentName },
  count: a.count,
  firstSeen: a.firstSeen,
  lastSeen: a.lastSeen,
  lastEvent: { id: a.lastEventId, time: a.lastEventTime },
  status: a.status,
  assignee: a.assignee,
  escalated: a.escalated,
  notifiedAt: a.notifiedAt,
  version: a.version,
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
});

export const toAlertNoteDto = (n: IAlertNote) => ({
  id: n.id,
  author: { id: n.authorId, name: n.authorName },
  body: n.body,
  createdAt: n.createdAt,
});

const toLinkDto = (l: IAlertEventLink): IAlertEventLinkDto => ({
  id: l.eventId,
  time: l.eventTime,
  expired: l.event === null,
  event: l.event ? toEventDto(l.event) : null,
});

export const toAlertEventPageDto = (page: IAlertEventPage) => ({
  items: page.items.map(toLinkDto),
  nextCursor: page.nextCursor,
});

export const toAlertPageDto = (page: IAlertPage) => ({
  items: page.items.map(toAlertDto),
  nextCursor: page.nextCursor,
});

export const toAlertDetailDto = (d: IAlertDetail) => ({
  alert: toAlertDto(d.alert),
  notes: d.notes.map(toAlertNoteDto),
  events: toAlertEventPageDto(d.events),
});
