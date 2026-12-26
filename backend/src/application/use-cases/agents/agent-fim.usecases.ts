import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentFim, IFimFileQuery } from '../../interfaces/services/agent-fim.interface.ts';
import type { IAgentInventory } from '../../interfaces/services/agent-inventory.interface.ts';
import type { IAgentManager } from '../../interfaces/services/agent-manager.interface.ts';
import type { IFimChangeRepository } from '../../interfaces/repositories/fim-change.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type {
  IGetAgentFimCapabilitiesUseCase,
  IGetAgentFimScanUseCase,
  IListAgentFimFilesUseCase,
  IStartAgentFimScanUseCase,
} from '../../interfaces/use-cases/agent-fim.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';
import type {
  IFimCapabilities,
  IFimFile,
  IFimScan,
} from '../../../domain/types/agent-fim.types.ts';
import {
  diffEvidenceOf,
  diffStateOf,
  whodataStateOf,
} from '../../../domain/policies/fim-capabilities.policy.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { assertPermission } from '../shared/access.ts';
import { DIFF_PACKAGE } from '../../../domain/constants/fim.ts';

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

// How far back the Files tab looks for a config-file change that shows whether diffs work.
export const DIFF_EVIDENCE_DAYS = 30;
export const DIFF_EVIDENCE_CHANGES = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

// The notices on the Files tab: whether the agent records who made a change (whodata) and what
// changed inside config files (diff). Read like the tab itself, so not audited.
@injectable()
export class GetAgentFimCapabilitiesUseCase implements IGetAgentFimCapabilitiesUseCase {
  constructor(
    @inject(TYPES.AgentFim) private readonly _fim: IAgentFim,
    @inject(TYPES.AgentInventory) private readonly _inventory: IAgentInventory,
    @inject(TYPES.FimChangeRepository) private readonly _changes: IFimChangeRepository,
  ) {}

  async execute(input: { actor: IActor; wazuhId: string }): Promise<IFimCapabilities> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const { wazuhId } = input;
    const [watched, os, recent] = await Promise.all([
      this._fim.getWatchedPaths(wazuhId),
      this._inventory.getOs(wazuhId),
      this._changes.findPage(
        {
          from: new Date(Date.now() - DIFF_EVIDENCE_DAYS * DAY_MS),
          to: new Date(),
          agentId: wazuhId,
          change: 'modified',
        },
        null,
        DIFF_EVIDENCE_CHANGES,
      ),
    ]);
    const family = os?.family ?? 'unknown';
    const evidence = diffEvidenceOf(
      recent.map((change) => ({
        eventTime: change.eventTime,
        path: change.path,
        changedAttributes: change.changedAttributes,
        hasDiff: change.diff !== null,
      })),
    );
    // Only asked when it matters: no evidence yet, on Linux, with an inventory to ask.
    const diffutilsInstalled =
      evidence || !os || family === 'windows' || family === 'macos'
        ? null
        : await this.hasPackage(wazuhId, DIFF_PACKAGE);
    const diff = diffStateOf({ family, evidence, diffutilsInstalled });
    return {
      whodata: whodataStateOf(watched, family),
      diff,
      diffFailure:
        diff === 'failing' && evidence
          ? { eventTime: evidence.eventTime, path: evidence.path }
          : null,
    };
  }

  // `search` is free text, so the name is checked exactly.
  private async hasPackage(wazuhId: string, name: string): Promise<boolean> {
    const page = await this._inventory.listPackages(wazuhId, {
      limit: 100,
      offset: 0,
      search: name,
    });
    return page.items.some((item) => item.name === name);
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
