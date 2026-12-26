export enum RuleType {
  // Every matching event raises or joins an alert.
  MATCH = 'match',
  // Enough matching events within a window raise one.
  THRESHOLD = 'threshold',
}

export enum RuleSource {
  EVENTS = 'events',
  AUDIT = 'audit',
}

export enum RuleGroupBy {
  SRC_IP = 'src_ip',
  SRC_USER = 'src_user',
  DST_USER = 'dst_user',
  AGENT_ID = 'agent_id',
  IP_ADDRESS = 'ip_address',
}

export enum RuleOperator {
  EQUALS = 'equals',
  IN = 'in',
  NOT_IN = 'not_in',
  CONTAINS = 'contains',
  GTE = 'gte',
  LTE = 'lte',
  STARTS_WITH = 'starts_with',
}
