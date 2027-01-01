// One row of security_events, built from one line of alerts.json.
export interface IEventRow {
  eventTime: Date;
  alertId: string;
  ruleId: string;
  ruleLevel: number;
  ruleDescription: string | null;
  ruleGroups: string[];
  mitreIds: string[];
  mitreTactics: string[];
  agentId: string;
  agentName: string;
  agentIp: string | null;
  managerName: string;
  decoder: string;
  location: string;
  srcIp: string | null;
  srcUser: string | null;
  dstUser: string | null;
  // The whole alert as Wazuh wrote it, with NUL and lone surrogates (Postgres refuses both) replaced.
  event: Record<string, unknown>;
}

// How far the ingest service has read: a dated alerts file and a byte offset in it.
export interface ICheckpoint {
  file: string;
  offset: number;
}

export interface IEventSink {
  loadCheckpoint(): Promise<ICheckpoint | null>;
  // Stores the events and moves the checkpoint in one transaction: a crash leaves both as they
  // were, so nothing is lost and a re-read alert is skipped by its unique key. Returns how many
  // events were new.
  write(rows: readonly IEventRow[], checkpoint: ICheckpoint): Promise<number>;
}

// Reads one alerts file from a byte offset. Offsets always count bytes of the uncompressed file,
// so a checkpoint taken on the plain file still holds once Wazuh has gzipped it.
export interface IChunkSource {
  readonly path: string;
  readonly ino: number;
  // The next bytes, or null when there are none right now (a plain file may still grow).
  read(): Promise<Buffer | null>;
  // True once a .gz is fully read: it can't grow.
  readonly finished: boolean;
  close(): Promise<void>;
}
