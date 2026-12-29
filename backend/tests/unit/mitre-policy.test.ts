import { describe, expect, it } from 'vitest';
import { MITRE_REPLACED_TECHNIQUES } from '../../src/domain/constants/mitre-replaced.ts';
import {
  currentTechniqueId,
  isSubTechnique,
  mainTechniqueId,
  mainTechniqueIds,
  techniqueMatch,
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

describe('techniqueMatch', () => {
  // What the SQL clause does with a match.
  const matches = (technique: string, stored: string): boolean => {
    const { ids, parents, except } = techniqueMatch(technique);
    return (
      ids.includes(stored) ||
      (isSubTechnique(stored) && parents.includes(stored.slice(0, 5)) && !except.includes(stored))
    );
  };

  // Every replaced id, its replacement, and an unlisted sub-technique of each.
  const known = [...MITRE_REPLACED_TECHNIQUES].flat();
  const stored = [
    ...new Set([...known, ...known.map((id) => `${id.slice(0, 5)}.099`), 'T1110', 'T1043', 'x']),
  ];

  it('finds exactly the ids that count for a main technique', () => {
    for (const main of new Set(stored.map(mainTechniqueId))) {
      expect(stored.filter((id) => matches(main, id))).toEqual(
        stored.filter((id) => mainTechniqueId(id) === main),
      );
    }
  });

  it('finds exactly the ids that count for a sub-technique', () => {
    for (const sub of new Set(stored.map(currentTechniqueId).filter(isSubTechnique))) {
      expect(stored.filter((id) => matches(sub, id))).toEqual(
        stored.filter((id) => currentTechniqueId(id) === sub),
      );
    }
  });

  it('leaves out sub-techniques that moved while their parent stayed', () => {
    expect(techniqueMatch('T1070').except).toEqual(['T1070.001', 'T1070.002']);
    expect(matches('T1070', 'T1070.004')).toBe(true);
    expect(matches('T1685', 'T1070.001')).toBe(true);
  });

  it('reads a replaced id as the id in use now', () => {
    expect(techniqueMatch('T1562.001')).toEqual(techniqueMatch('T1685'));
  });
});
