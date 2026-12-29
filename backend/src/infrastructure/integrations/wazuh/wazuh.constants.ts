// Wazuh rescans an agent hourly by default, so a minute of staleness costs nothing, and it spares
// the manager the repeated calls of someone switching tabs or paging back and forth.
export const INVENTORY_CACHE_TTL_SECONDS = 60;

// Wazuh loads its rules when it starts, so they rarely change.
export const RULESET_CACHE_TTL_SECONDS = 600;
