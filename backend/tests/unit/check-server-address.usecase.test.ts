import { describe, expect, it, vi } from 'vitest';
import { CheckServerAddressUseCase } from '../../src/application/use-cases/agents/check-server-address.usecase.ts';
import type { IAgentEnrollmentConfig } from '../../src/application/types/use-case/agent.types.ts';
import type { IActor } from '../../src/application/types/use-case/actor.types.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';

const admin: IActor = { userId: 'a1', role: UserRole.ADMIN };
const analyst: IActor = { userId: 't1', role: UserRole.T1_ANALYST };

const build = (publicAddress: string | undefined, reachable: boolean) => {
  const canConnect = vi.fn().mockResolvedValue(reachable);
  const config: IAgentEnrollmentConfig = {
    publicAddress,
    enrollmentPassword: undefined,
    fallbackAgentVersion: '4.14.10',
  };
  return { canConnect, useCase: new CheckServerAddressUseCase(config, { canConnect }) };
};

describe('CheckServerAddress', () => {
  it('is admin-only', async () => {
    const { useCase, canConnect } = build('192.168.1.20', true);
    const err = await useCase.execute({ actor: analyst }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(AppErrorCode.FORBIDDEN);
    expect(canConnect).not.toHaveBeenCalled();
  });

  it('checks the configured address on the events port', async () => {
    const { useCase, canConnect } = build('192.168.1.20', true);
    expect(await useCase.execute({ actor: admin })).toEqual({
      address: '192.168.1.20',
      port: 1514,
      reachable: true,
    });
    expect(canConnect).toHaveBeenCalledWith('192.168.1.20', 1514);
  });

  it('reports an address that no longer answers', async () => {
    const { useCase } = build('192.168.60.193', false);
    expect((await useCase.execute({ actor: admin })).reachable).toBe(false);
  });

  it('does not probe when no address is set', async () => {
    const { useCase, canConnect } = build(undefined, true);
    expect(await useCase.execute({ actor: admin })).toEqual({
      address: null,
      port: 1514,
      reachable: null,
    });
    expect(canConnect).not.toHaveBeenCalled();
  });
});
