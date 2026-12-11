import { describe, expect, it } from 'vitest';
import { SecurityMailer } from '../../src/infrastructure/services/security-mailer.service.ts';
import type {
  IEmailMessage,
  IEmailService,
} from '../../src/application/interfaces/services/email.service.interface.ts';
import type { IAgentRemovedNotice } from '../../src/application/interfaces/services/security-mailer.interface.ts';

const emailService = (delivered: boolean) => {
  const sent: IEmailMessage[] = [];
  const service: IEmailService = {
    isConfigured: async () => delivered,
    send: async (message) => {
      sent.push(message);
      return { delivered };
    },
  };
  return { service, sent };
};

const notice = (overrides: Partial<IAgentRemovedNotice> = {}): IAgentRemovedNotice => ({
  to: 'admin@example.com',
  username: 'Ada',
  removedBy: 'Grace (grace@example.com)',
  removedAt: new Date('2026-12-12T09:30:00Z'),
  agent: {
    wazuhId: '007',
    name: 'web-<01>',
    ip: '10.0.0.7',
    os: 'Ubuntu 24.04',
    status: 'active',
  },
  mayReturn: true,
  ...overrides,
});

describe('SecurityMailer.notifyAgentRemoved', () => {
  it('says who removed which agent, when, and what it was', async () => {
    const { service, sent } = emailService(true);
    expect(await new SecurityMailer(service).notifyAgentRemoved(notice())).toBe(true);

    const [message] = sent;
    expect(message?.to).toBe('admin@example.com');
    expect(message?.subject).toBe('SIEMple: agent web-<01> was removed');
    expect(message?.text).toContain(
      'Grace (grace@example.com) removed the agent web-<01> (ID 007)',
    );
    expect(message?.text).toContain('2026-12-12T09:30:00.000Z');
    expect(message?.text).toContain('IP address: 10.0.0.7. Operating system: Ubuntu 24.04.');
    expect(message?.text).toContain('Status when removed: active.');
    expect(message?.text).toContain('registers again by itself unless its software is uninstalled');
    expect(message?.text).toContain('stay in SIEMple until normal retention');
  });

  it('escapes the agent name in the HTML, since agents name themselves', async () => {
    const { service, sent } = emailService(true);
    await new SecurityMailer(service).notifyAgentRemoved(notice());
    expect(sent[0]?.html).toContain('web-&lt;01&gt;');
    expect(sent[0]?.html).not.toContain('web-<01>');
  });

  it("says a link-installed agent can't come back, and fills in unknown details", async () => {
    const { service, sent } = emailService(true);
    await new SecurityMailer(service).notifyAgentRemoved(
      notice({ mayReturn: false, agent: { ...notice().agent, ip: null, os: null } }),
    );
    expect(sent[0]?.text).toContain('cannot register again by itself');
    expect(sent[0]?.text).toContain('IP address: unknown. Operating system: unknown.');
  });

  it('resolves false when no email server is set up', async () => {
    const { service } = emailService(false);
    expect(await new SecurityMailer(service).notifyAgentRemoved(notice())).toBe(false);
  });
});
