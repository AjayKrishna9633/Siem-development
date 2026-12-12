// One day's partition of security_events. day is the UTC date, YYYY-MM-DD.
export interface IEventPartition {
  name: string;
  day: string;
}

// The daily partitions of the agent events table.
export interface IEventPartitionRepository {
  // Creates the day's partition if it's missing; true when it created one.
  ensure(day: string): Promise<boolean>;
  list(): Promise<IEventPartition[]>;
  // Drops one partition and every event in it. Only names that list() returned are accepted.
  drop(name: string): Promise<void>;
  // Alert links to events before the cutoff day; their events are gone. Returns how many.
  purgeAlertLinksBefore(day: string): Promise<number>;
}
