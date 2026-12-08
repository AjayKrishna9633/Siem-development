import type { IEvent, IEventDetail } from './types/event.types.ts';

let next = 1;

export const makeEvent = (overrides: Partial<IEvent> = {}): IEvent => {
  const id = String(next++);
  return {
    id,
    time: new Date(Date.now() - 5 * 60_000).toISOString(),
    rule: {
      id: '5712',
      level: 10,
      description: 'sshd: brute force trying to get access to the system. Non existent user.',
      groups: ['syslog', 'sshd', 'authentication_failures'],
      mitre: { ids: ['T1110'], tactics: ['Credential Access'] },
    },
    agent: { id: '001', name: 'web-01', ip: '10.0.0.5' },
    srcIp: '203.0.113.9',
    srcUser: 'nobody8',
    dstUser: null,
    location: '/var/log/auth.log',
    decoder: 'sshd',
    ...overrides,
  };
};

export const makeDetail = (event: IEvent, raw: Record<string, unknown> = {}): IEventDetail => ({
  ...event,
  receivedAt: event.time,
  manager: 'wazuh-manager',
  raw: {
    full_log: 'web-01 sshd[3827]: Invalid user nobody8 from 203.0.113.9 port 47368',
    previous_output: 'web-01 sshd[3824]: Invalid user nobody7 from 203.0.113.9 port 47364',
    ...raw,
  },
});
