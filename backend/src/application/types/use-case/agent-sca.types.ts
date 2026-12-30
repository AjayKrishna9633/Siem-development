// What one run of the SCA score sync did.
export interface IScaScoreSyncResult {
  // Agents Wazuh was asked about; those that never connected aren't.
  agents: number;
  // Policy results saved, new or seen before.
  saved: number;
  // Policies without a valid id or scan time, and agents removed during the run.
  skipped: number;
  // Agents Wazuh gave no answer for.
  failed: number;
  // Too many failures in a row: the remaining agents wait for the next run.
  stoppedEarly: boolean;
}

// How a run spreads its calls to Wazuh. Injected so tests neither wait nor depend on chance.
export interface IScaSyncPacing {
  pause(ms: number): Promise<void>;
  // The position to start at, from 0 to count - 1.
  pickStart(count: number): number;
}

// How many days of SCA scores to keep (SCA_SCORE_RETENTION_DAYS).
export interface IScaScoreRetentionConfig {
  retentionDays: number;
}

export interface IScaScorePurgeResult {
  deleted: number;
}
