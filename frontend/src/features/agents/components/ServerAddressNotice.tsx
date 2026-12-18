import React from 'react';
import { TriangleAlert } from 'lucide-react';
import type { IServerAddressCheck } from '../types/agent.types.ts';

interface IProps {
  check: IServerAddressCheck;
  // The address in the browser's address bar; a test can pass its own.
  openedAt?: string;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

// Every install command and link has the server's address in it. When that address stops
// answering (the server got a new IP address), new agents would be sent to nothing.
export const ServerAddressNotice: React.FC<IProps> = ({
  check,
  openedAt = window.location.hostname,
}) => {
  if (check.reachable !== false || check.address === null) return null;
  // If SIEMple was opened by IP address and it differs, that one is probably the current one.
  const suggestion = IPV4.test(openedAt) && openedAt !== check.address ? openedAt : null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p>
          SIEMple can't reach <span className="font-mono text-xs">{check.address}</span> on port{' '}
          {check.port}. Install commands and links use this address, so agents installed now would
          not connect.
        </p>
        <p className="text-muted">
          If the server's IP address changed, set{' '}
          <span className="font-mono text-xs">WAZUH_PUBLIC_ADDRESS</span> in{' '}
          <span className="font-mono text-xs">.env</span>
          {suggestion && (
            <>
              {' '}
              (you opened SIEMple at <span className="font-mono text-xs">{suggestion}</span>, which
              may be the new one)
            </>
          )}{' '}
          and restart SIEMple. A fixed address (a DHCP reservation on the router) stops this from
          happening again.
        </p>
      </div>
    </div>
  );
};
