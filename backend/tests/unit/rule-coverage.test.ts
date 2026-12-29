import { describe, expect, it } from 'vitest';
import type { IWazuhRule } from '../../src/application/interfaces/services/wazuh-ruleset.interface.ts';
import { GetRuleCoverageUseCase } from '../../src/application/use-cases/detection-rules/get-rule-coverage.usecase.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../src/domain/enums/ErrorMessage.ts';
import { UserRole } from '../../src/domain/enums/UserRole.ts';
import { AppError } from '../../src/domain/errors/AppError.ts';

const actor = { userId: 'u1', role: UserRole.T1_ANALYST } as never;
const ssh = { id: 'r1', name: 'SSH password guessing', enabled: true };
const lsass = { id: 'r2', name: 'LSASS access', enabled: false };

const coverage = (
  own: { id: string; name: string; enabled: boolean; mitreIds: string[] }[],
  wazuh: IWazuhRule[] | Error,
  minLevel = 10,
) =>
  new GetRuleCoverageUseCase(
    { list: async (archived: boolean) => (archived ? [{ mitreIds: ['T9999'] }] : own) } as never,
    { get: async () => ({ minLevel }) } as never,
    {
      listTechniqueRules: async () => {
        if (wazuh instanceof Error) throw wazuh;
        return wazuh;
      },
    },
  ).execute({ actor });

describe('rule coverage', () => {
  it("joins SIEMple's rules, on and off, with Wazuh's above and below the alert level", async () => {
    const result = await coverage(
      [
        { ...ssh, mitreIds: ['T1110'] },
        { ...lsass, mitreIds: ['T1003.001', 'T1003.004'] },
      ],
      [
        { level: 9, mitreIds: ['T1110'] },
        { level: 10, mitreIds: ['T1110.001', 'T1110'] },
        { level: 11, mitreIds: ['T1110', 'T1078'] },
      ],
    );
    expect(result).toEqual({
      alertLevel: 10,
      wazuhAvailable: true,
      techniques: [
        { id: 'T1003', rules: [lsass], wazuh: { alerting: 0, eventsOnly: 0 } },
        { id: 'T1078', rules: [], wazuh: { alerting: 1, eventsOnly: 0 } },
        { id: 'T1110', rules: [ssh], wazuh: { alerting: 2, eventsOnly: 1 } },
      ],
    });
  });

  it('follows the alert level, and puts replaced ids under the id in use now', async () => {
    const { alertLevel, techniques } = await coverage(
      [],
      [{ level: 7, mitreIds: ['T1562.001'] }],
      7,
    );
    expect(alertLevel).toBe(7);
    expect(techniques).toEqual([{ id: 'T1685', rules: [], wazuh: { alerting: 1, eventsOnly: 0 } }]);
  });

  it("still shows SIEMple's rules when Wazuh doesn't answer, but hides no other error", async () => {
    const down = new AppError(
      AppErrorCode.AGENT_MANAGER_UNAVAILABLE,
      ErrorMessage.AGENT_MANAGER_UNAVAILABLE,
    );
    expect(await coverage([{ ...ssh, mitreIds: ['T1110'] }], down)).toEqual({
      alertLevel: 10,
      wazuhAvailable: false,
      techniques: [{ id: 'T1110', rules: [ssh], wazuh: null }],
    });
    await expect(coverage([], new Error('bug'))).rejects.toThrow('bug');
  });
});
