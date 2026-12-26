// How an alert is named to people. A SIEMple rule's id is a uuid, so it goes by its name; a Wazuh
// rule goes by its id.
export const alertRuleLabel = (alert: { ruleId: string; ruleName?: string | null }): string =>
  alert.ruleName ?? `Rule ${alert.ruleId}`;

// Where it happened: its agent, or what the rule grouped on when no single agent is involved.
export const alertScope = (alert: {
  agentId: string | null;
  agentName: string | null;
  groupKey: string | null;
}): string => {
  const agent = alert.agentName ?? alert.agentId;
  if (agent !== null) return `on ${agent}`;
  return alert.groupKey !== null ? `for ${alert.groupKey}` : 'on no agent';
};
