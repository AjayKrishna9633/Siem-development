import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentManager } from '../../interfaces/services/agent-manager.interface.ts';
import type { IAgentRepository } from '../../interfaces/repositories/agent.repository.interface.ts';
import type { IUserRepository } from '../../interfaces/repositories/user.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { ISecurityMailer } from '../../interfaces/services/security-mailer.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { IRemoveAgentUseCase } from '../../interfaces/use-cases/agents.interface.ts';
import type { IRemoveAgentInput } from '../../dtos/agent/request/agent-request.dto.ts';
import type { IRemovedAgent } from '../../types/use-case/agent-removal.types.ts';
import type { IAgent } from '../../../domain/types/agent.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { UserRole } from '../../../domain/enums/UserRole.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { assertPermission } from '../shared/access.ts';
import { MANAGER_AGENT_ID } from '../../../domain/constants/agents.ts';

const osOf = (agent: IAgent): string | null =>
  [agent.osName, agent.osVersion].filter(Boolean).join(' ') || null;

// Removes one agent from Wazuh, so it can't send events with its key any more. SIEMple keeps its
// events and file changes until normal retention; its link row (and stored key) goes. The agent
// software stays on the host: one installed with the install command still holds the enrollment
// password and registers again by itself unless it's uninstalled first.
@injectable()
export class RemoveAgentUseCase implements IRemoveAgentUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.AgentManager) private readonly _manager: IAgentManager,
    @inject(TYPES.AgentRepository) private readonly _agents: IAgentRepository,
    @inject(TYPES.UserRepository) private readonly _users: IUserRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
    @inject(TYPES.SecurityMailer) private readonly _mailer: ISecurityMailer,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'agent-removal' });
  }

  async execute(input: IRemoveAgentInput): Promise<IRemovedAgent> {
    assertPermission(input.actor, Permission.AGENTS_MANAGE);
    if (input.wazuhId === MANAGER_AGENT_ID) {
      throw new AppError(AppErrorCode.AGENT_IS_MANAGER, ErrorMessage.AGENT_IS_MANAGER);
    }

    // What the agent was when removed, for the audit entry and the notice.
    const [agent] = await this._manager.getAgentsById([input.wazuhId]);
    if (!agent) throw new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);

    const { installedWithLink } = await this._agents.remove(
      agent.wazuhId,
      () => this._manager.removeAgent(agent.wazuhId),
      (withLink) =>
        this._audit.prepare({
          action: AuditAction.AGENT_REMOVED,
          targetType: AuditTargetType.AGENT,
          targetId: agent.wazuhId,
          targetLabel: agent.name,
          metadata: {
            name: agent.name,
            ip: agent.ip,
            status: agent.status,
            osName: agent.osName,
            osPlatform: agent.osPlatform,
            osVersion: agent.osVersion,
            version: agent.version,
            groups: agent.groups,
            installedWithLink: withLink,
          },
        }),
    );

    const notified = await this.notifyAdmins(input.actor.userId, agent, installedWithLink);
    return { wazuhId: agent.wazuhId, name: agent.name, installedWithLink, notified };
  }

  // After the removal is committed, and best-effort: a missing or failing email server never
  // undoes it. Resolves how many admins were emailed.
  private async notifyAdmins(
    actorId: string,
    agent: IAgent,
    installedWithLink: boolean,
  ): Promise<number> {
    try {
      const [admins, actor] = await Promise.all([
        this._users.findActiveByRole(UserRole.ADMIN),
        this._users.findById(actorId),
      ]);
      const removedAt = new Date();
      const results = await Promise.all(
        admins.map((admin) =>
          this._mailer.notifyAgentRemoved({
            to: admin.email,
            username: admin.displayName,
            removedBy: actor ? `${actor.displayName} (${actor.email})` : 'An administrator',
            removedAt,
            agent: {
              wazuhId: agent.wazuhId,
              name: agent.name,
              ip: agent.ip,
              os: osOf(agent),
              status: agent.status,
            },
            mayReturn: !installedWithLink,
          }),
        ),
      );
      return results.filter(Boolean).length;
    } catch (err) {
      this._logger.warn('Removed an agent; emailing the admins failed', {
        wazuhId: agent.wazuhId,
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return 0;
    }
  }
}
