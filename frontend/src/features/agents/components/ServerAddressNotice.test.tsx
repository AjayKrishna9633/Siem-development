import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ServerAddressNotice } from './ServerAddressNotice.tsx';

const stale = { address: '192.168.60.193', port: 1514, reachable: false };

describe('ServerAddressNotice', () => {
  it('names the address and port that do not answer', () => {
    render(<ServerAddressNotice check={stale} openedAt="localhost" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /can't reach 192\.168\.60\.193 on port 1514/i,
    );
  });

  it('suggests the address SIEMple was opened at when that is an IP and differs', () => {
    render(<ServerAddressNotice check={stale} openedAt="192.168.27.200" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/opened SIEMple at 192\.168\.27\.200/i);
  });

  it('suggests nothing when SIEMple was opened by name or by the same address', () => {
    const { rerender } = render(<ServerAddressNotice check={stale} openedAt="localhost" />);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/opened SIEMple at/i);
    rerender(<ServerAddressNotice check={stale} openedAt="192.168.60.193" />);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/opened SIEMple at/i);
  });

  it.each([
    { address: '192.168.1.20', port: 1514, reachable: true },
    { address: null, port: 1514, reachable: null },
  ])('shows nothing for %o', (check) => {
    render(<ServerAddressNotice check={check} openedAt="localhost" />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
