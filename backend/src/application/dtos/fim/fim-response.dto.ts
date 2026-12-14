import type {
  FimDiff,
  IFimChange,
  IFimChangeDetail,
  IFimChangePage,
  IFimFileState,
  IFimWho,
} from '../../types/use-case/fim.types.ts';

export interface IFimChangeDto {
  id: string;
  time: string;
  agent: { id: string; name: string };
  path: string;
  valueName: string | null;
  change: string;
  mode: string | null;
  changedAttributes: string[];
  before: Partial<IFimFileState>;
  after: IFimFileState;
  diff: FimDiff | null;
  who: IFimWho | null;
  rule: { id: string; level: number; description: string | null; mitre: string[] };
}

export interface IFimChangeDetailDto extends IFimChangeDto {
  raw: Record<string, unknown>;
}

export const toFimChangeDto = (c: IFimChange): IFimChangeDto => ({
  id: c.id,
  time: c.eventTime,
  agent: { id: c.agentId, name: c.agentName },
  path: c.path,
  valueName: c.valueName,
  change: c.change,
  mode: c.mode,
  changedAttributes: c.changedAttributes,
  before: c.before,
  after: c.after,
  diff: c.diff,
  who: c.who,
  rule: { id: c.ruleId, level: c.ruleLevel, description: c.ruleDescription, mitre: c.mitreIds },
});

export const toFimChangeDetailDto = (c: IFimChangeDetail): IFimChangeDetailDto => ({
  ...toFimChangeDto(c),
  raw: c.raw,
});

export const toFimChangePageDto = (page: IFimChangePage) => ({
  items: page.items.map(toFimChangeDto),
  nextCursor: page.nextCursor,
});
