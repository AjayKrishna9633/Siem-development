export const EVENT_QUERY_LIMITS = {
  // A list covers at most this many days, so every query stays within a bounded set of the
  // table's daily partitions.
  MAX_RANGE_DAYS: 90,
  DEFAULT_RANGE_HOURS: 24,
  DEFAULT_PAGE_SIZE: 50,
  MAX_PAGE_SIZE: 200,
  // Trigram search needs three characters to use its index.
  MIN_SEARCH_LENGTH: 3,
  MAX_SEARCH_LENGTH: 100,
} as const;

// Wazuh's agent ids ("001"), rule ids ("5712"), rule groups ("authentication_failed") and MITRE
// technique ids ("T1110", "T1110.001").
export const WAZUH_AGENT_ID = /^\d{3,16}$/;
export const WAZUH_RULE_ID = /^\d{1,16}$/;
export const WAZUH_RULE_GROUP = /^[A-Za-z0-9_.-]{1,64}$/;
export const MITRE_TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;
