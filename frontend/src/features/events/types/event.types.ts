import type { Severity } from '@/lib/severity.ts';

// One agent event (a Wazuh alert) as GET /api/events lists it.
export interface IEvent {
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

// GET /api/events/:id: the same, plus the whole alert as Wazuh wrote it.
export interface IEventDetail extends IEvent {
  receivedAt: string;
  manager: string;
  raw: Record<string, unknown>;
}

export interface IEventPage {
  items: IEvent[];
  nextCursor: string | null;
}

export type EventRange = '1h' | '24h' | '7d' | '30d' | 'custom';

// What the page's filters hold (and the URL keeps).
export interface IEventFilters {
  range: EventRange;
  from?: string;
  to?: string;
  // The lowest severity shown.
  severity?: Severity;
  agentId?: string;
  group?: string;
  q?: string;
}

// What the API takes.
export interface IEventQuery {
  from?: string;
  to?: string;
  minLevel?: number;
  agentId?: string;
  group?: string;
  q?: string;
}

export interface IEventListParams extends IEventQuery {
  limit: number;
  cursor?: string;
}
