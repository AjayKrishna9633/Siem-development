export type ICollectionBaselineResult =
  | { status: 'unchanged'; group: string }
  | { status: 'updated'; group: string; previous: 'absent' | 'outdated' }
  // The markers in agent.conf are broken; nothing was changed.
  | { status: 'conflict'; group: string; reason: string };

export interface IApplyCollectionBaselineUseCase {
  execute(): Promise<ICollectionBaselineResult>;
}
