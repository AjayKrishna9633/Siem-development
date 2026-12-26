// Wazuh rescans an agent hourly by default, so a minute of staleness costs nothing, and it spares
// the manager the repeated calls of someone switching tabs or paging back and forth.
export const INVENTORY_CACHE_TTL_SECONDS = 60;
