export interface ICacheService {
  set<T>(key: string, value: T, ttl: number): Promise<void>;
  setIfAbsent<T>(key: string, value: T, ttl: number): Promise<boolean>;
  // Replaces only a live key, in one step: false when it is missing or expired.
  setIfPresent<T>(key: string, value: T, ttl: number): Promise<boolean>;
  get<T>(key: string): Promise<T | null>;
  delete(key: string): Promise<void>;
}
export type CacheKey =
  | `refresh:${string}`
  | `refresh-used:${string}`
  | `refresh-family:${string}`
  | `verify:${string}:${string}`
  | 'wazuh:api-token'
  | 'wazuh:technique-rules'
  | `agent-inventory:${string}`
  | 'agent-overview:event-counts'
  | `lock:${string}`;
