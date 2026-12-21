// Wazuh's error numbers, from its replies (checked against a real 4.14 manager).
export const WAZUH_AGENT_NOT_FOUND = 1701;
// "There is no database for agent ...": the agent has never connected.
export const WAZUH_NO_AGENT_DB = 2007;

// The ids Wazuh gives agents: three digits or more.
export const WAZUH_AGENT_ID = /^\d{3,}$/;
