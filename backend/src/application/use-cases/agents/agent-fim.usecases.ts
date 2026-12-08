import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentFim, IFimFileQuery } from '../../interfaces/services/agent-fim.interface.ts';
import type { IAgentManager } from '../../interfaces/services/agent-manager.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type {
  IGetAgentFimScanUseCase,
  IListAgentFimFilesUseCase,
  IStartAgentFimScanUseCase,
} from '../../interfaces/use-cases/agent-fim.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';
import type { IFimFile, IFimScan } from '../../../domain/types/agent-fim.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { assertPermission } from '../shared/access.ts';

// The agent's Files tab: what Wazuh's FIM tracks now, read live (cached briefly). Viewing isn't
// audited, like the other inventory tabs.
@injectable()
export class ListAgentFimFilesUseCase implements IListAgentFimFilesUseCase {
  constructor(@inject(TYPES.AgentFim) private readonly _fim: IAgentFim) {}

  async execute(input: {
    actor: IActor;
    wazuhId: string;
    query: IFimFileQuery;
  }): Promise<IInventoryList<IFimFile>> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const page = await this._fim.listFiles(input.wazuhId, input.query);
    return { ...page, limit: input.query.limit, offset: input.query.offset };
  }
}

@injectable()
export class GetAgentFimScanUseCase implements IGetAgentFimScanUseCase {
  constructor(@inject(TYPES.AgentFim) private readonly _fim: IAgentFim) {}

  async execute(input: { actor: IActor; wazuhId: string }): Promise<IFimScan | null> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    return this._fim.getLastScan(input.wazuhId);
  }
}

// Scan now: asks the agent to scan its monitored paths at once. Admins only, and audited, since
// it makes the agent do work.
@injectable()
export class StartAgentFimScanUseCase implements IStartAgentFimScanUseCase {
  constructor(
    @inject(TYPES.AgentFim) private readonly _fim: IAgentFim,
    @inject(TYPES.AgentManager) private readonly _manager: IAgentManager,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: { actor: IActor; wazuhId: string }): Promise<void> {
    assertPermission(input.actor, Permission.AGENTS_MANAGE);
    await this._fim.startScan(input.wazuhId);
    // The name only labels the audit entry; the scan has started either way.
    const [agent] = await this._manager.getAgentsById([input.wazuhId]).catch(() => []);
    await this._audit.record({
      action: AuditAction.AGENT_FIM_SCAN_REQUESTED,
      targetType: AuditTargetType.AGENT,
      targetId: input.wazuhId,
      targetLabel: agent?.name ?? null,
    });
  }
}
