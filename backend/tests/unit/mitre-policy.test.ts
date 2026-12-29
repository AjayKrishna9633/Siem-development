import { describe, expect, it } from 'vitest';
import { MITRE_REPLACED_TECHNIQUES } from '../../src/domain/constants/mitre-replaced.ts';
import {
  currentTechniqueId,
  mainTechniqueId,
  mainTechniqueIds,
} from '../../src/domain/policies/mitre.policy.ts';

describe('replaced technique ids', () => {
  it('has all 149, each pointing straight at an id that is not replaced itself', () => {
    expect(MITRE_REPLACED_TECHNIQUES.size).toBe(149);
    const stillReplaced = [...MITRE_REPLACED_TECHNIQUES].filter(([, id]) =>
      MITRE_REPLACED_TECHNIQUES.has(id),
    );
    expect(stillReplaced).toEqual([]);
  });

  it.each([
    ['T1150', 'T1647'],
    ['T1162', 'T1647'],
    ['T1073', 'T1574.001'],
  ])('follows the chain from %s to %s', (old, current) => {
    expect(currentTechniqueId(old)).toBe(current);
  });
});

describe('currentTechniqueId', () => {
  it.each([
    ['T1562.001', 'T1685'],
    ['T1562.002', 'T1685.001'],
    ['T1110', 'T1110'],
    ['T1110.001', 'T1110.001'],
    ['T9999', 'T9999'],
    ['T1043', 'T1043'], // retired by MITRE without a replacement
    ['constructor', 'constructor'],
    ['', ''],
  ])('%j gives %j', (id, expected) => {
    expect(currentTechniqueId(id)).toBe(expected);
  });
});

describe('mainTechniqueId', () => {
  it.each([
    ['T1110', 'T1110'],
    ['T1110.001', 'T1110'],
    ['T1562.001', 'T1685'],
    ['T1562.002', 'T1685'],
    ['T1562.099', 'T1685'], // not in MITRE's data, but its parent was replaced
    ['T1004', 'T1547'], // replaced by T1547.004
    ['T1004.099', 'T1547'],
    ['T9999', 'T9999'],
    ['T9999.001', 'T9999'],
    ['not.an.id', 'not.an.id'],
    ['', ''],
  ])('%j gives %j', (id, expected) => {
    expect(mainTechniqueId(id)).toBe(expected);
  });
});

describe('mainTechniqueIds', () => {
  it('gives each main technique once, in the order found', () => {
    expect(mainTechniqueIds(['T1110', 'T1110.001'])).toEqual(['T1110']);
    expect(mainTechniqueIds(['T1562.001', 'T1110.001', 'T1685', 'T1110', 'T1110'])).toEqual([
      'T1685',
      'T1110',
    ]);
  });

  it('keeps unknown ids and accepts an empty list', () => {
    expect(mainTechniqueIds(['T9999.001', 'T1110', 'T9999'])).toEqual(['T9999', 'T1110']);
    expect(mainTechniqueIds([])).toEqual([]);
  });

  it("doesn't change the list it is given", () => {
    const stored = ['T1562.001', 'T1110.001'];
    mainTechniqueIds(stored);
    expect(stored).toEqual(['T1562.001', 'T1110.001']);
  });
});
