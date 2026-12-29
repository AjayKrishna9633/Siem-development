export interface IWazuhRule {
  level: number;
  // As written in the rule: they can be ids MITRE has replaced.
  mitreIds: string[];
}

// The rules Wazuh runs that name a MITRE technique and are recorded when they match.
export interface IWazuhRuleset {
  // Throws AppError(AGENT_MANAGER_UNAVAILABLE) when the manager can't be reached.
  listTechniqueRules(): Promise<IWazuhRule[]>;
}
