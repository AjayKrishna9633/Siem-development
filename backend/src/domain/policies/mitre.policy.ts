import { MITRE_REPLACED_TECHNIQUES } from '../constants/mitre-replaced.ts';

// Wazuh still sends ids that MITRE has replaced. Stored ids are never rewritten: translate them
// with these when reading. An unknown id is kept, so nothing disappears.

const SUB_TECHNIQUE = /^(T\d{4})\.\d{3}$/;

export const currentTechniqueId = (id: string): string => MITRE_REPLACED_TECHNIQUES.get(id) ?? id;

// The parent is translated too: an unlisted sub-technique can belong to a replaced technique.
export const mainTechniqueId = (id: string): string =>
  currentTechniqueId(currentTechniqueId(id).replace(SUB_TECHNIQUE, '$1'));

export const mainTechniqueIds = (ids: readonly string[]): string[] => [
  ...new Set(ids.map(mainTechniqueId)),
];
