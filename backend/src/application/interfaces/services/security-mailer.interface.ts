import type { VerificationPurpose } from './verification-code.service.interface.ts';

export interface IAgentRemovedNotice {
  to: string;
  username: string;
  removedBy: string;
  removedAt: Date;
  agent: {
    wazuhId: string;
    name: string;
    ip: string | null;
    os: string | null;
    status: string;
  };
  // Installed with the install command: it registers again unless it's uninstalled.
  mayReturn: boolean;
}

export interface ISecurityMailer {
  sendVerificationCode(input: {
    to: string;
    username: string;
    purpose: VerificationPurpose;
    code: string;
    expiresInMinutes: number;
  }): Promise<void>;
  notifyPasswordChanged(input: { to: string; username: string }): Promise<void>;
  // Tells an admin that someone removed an agent. Resolves whether the email was delivered.
  notifyAgentRemoved(input: IAgentRemovedNotice): Promise<boolean>;
  notifyEmailChanged(input: {
    oldEmail: string;
    newEmail: string;
    username: string;
  }): Promise<void>;
}
