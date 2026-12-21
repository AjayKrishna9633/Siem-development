// A JSON object from a Wazuh reply, before its fields are checked.
export type Raw = Record<string, unknown>;

export const isRaw = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Wazuh's list envelope; an unknown agent can come back as a 200 with failed_items.
export interface IWazuhList<T = unknown> {
  error?: number;
  data?: {
    affected_items?: T;
    total_affected_items?: unknown;
    failed_items?: { error?: { code?: number } }[];
  };
}
