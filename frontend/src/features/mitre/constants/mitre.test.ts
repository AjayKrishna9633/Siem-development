import { describe, expect, it } from 'vitest';
import {
  MITRE_TACTICS,
  MITRE_TECHNIQUES,
  MITRE_TECHNIQUE_TACTICS,
  MITRE_VERSION,
} from '@/features/mitre';

const mainIds = Object.keys(MITRE_TECHNIQUES).filter((id) => !id.includes('.'));
const tacticLists = Object.values(MITRE_TECHNIQUE_TACTICS);

describe('MITRE ATT&CK data', () => {
  it('is Enterprise 20.2, with 15 tactics from Reconnaissance to Impact', () => {
    expect(MITRE_VERSION).toBe('20.2');
    expect(MITRE_TACTICS).toHaveLength(15);
    expect(MITRE_TACTICS[0]).toEqual({ id: 'TA0043', name: 'Reconnaissance' });
    expect(MITRE_TACTICS.at(-1)).toEqual({ id: 'TA0040', name: 'Impact' });
  });

  it('has 706 techniques, 227 of them main techniques', () => {
    expect(Object.keys(MITRE_TECHNIQUES)).toHaveLength(706);
    expect(mainIds).toHaveLength(227);
  });

  it('gives exactly the main techniques at least one tactic, and only tactics that exist', () => {
    expect(Object.keys(MITRE_TECHNIQUE_TACTICS).sort()).toEqual([...mainIds].sort());
    expect(tacticLists.filter((ids) => ids.length === 0)).toEqual([]);
    const known = new Set(MITRE_TACTICS.map(({ id }) => id));
    expect(tacticLists.flat().filter((id) => !known.has(id))).toEqual([]);
  });

  it('has 259 technique and tactic pairs, with 26 techniques in more than one tactic', () => {
    expect(tacticLists.flat()).toHaveLength(259);
    expect(tacticLists.filter((ids) => ids.length > 1)).toHaveLength(26);
  });

  it('places known techniques in the right tactics', () => {
    const tacticNames = (id: string) =>
      MITRE_TECHNIQUE_TACTICS[id].map(
        (tacticId) => MITRE_TACTICS.find((tactic) => tactic.id === tacticId)?.name,
      );
    expect(tacticNames('T1110')).toEqual(['Credential Access']);
    expect(tacticNames('T1098')).toEqual(['Persistence', 'Privilege Escalation']);
  });
});
