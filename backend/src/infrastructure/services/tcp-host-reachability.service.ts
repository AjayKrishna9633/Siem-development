import net from 'node:net';
import { injectable } from 'inversify';
import type { IHostReachability } from '../../application/interfaces/services/host-reachability.interface.ts';

const TIMEOUT_MS = 2_000;

// Opens a connection and closes it again at once: nothing is sent.
@injectable()
export class TcpHostReachability implements IHostReachability {
  canConnect(host: string, port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = net.connect({ host, port });
      const done = (reachable: boolean) => {
        socket.destroy();
        resolve(reachable);
      };
      socket.setTimeout(TIMEOUT_MS);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
    });
  }
}
