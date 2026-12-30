// Every alert the rule raised, closed ones too. The Alerts page shows 30 days unless told otherwise;
// 90 is the most it can show.
export const ruleAlertsPath = (ruleId: string): string =>
  `/alerts?${new URLSearchParams({ rule: ruleId, status: 'all', range: '90d' })}`;
