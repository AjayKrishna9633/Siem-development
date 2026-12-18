// Whether a TCP connection to a host and port can be opened right now, behind a port so tests
// don't need a network.
export interface IHostReachability {
  canConnect(host: string, port: number): Promise<boolean>;
}
