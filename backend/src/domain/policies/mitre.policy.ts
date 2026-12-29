import { MITRE_REPLACED_TECHNIQUES } from '../constants/mitre-replaced.ts';
import type { ITechniqueMatch } from '../types/mitre.types.ts';

// Wazuh still sends ids that MITRE has replaced. Stored ids are never rewritten: translate them
// with these when reading. An unknown id is kept, so nothing disappears.

const SUB_TECHNIQUE = /^(T\d{4})\.\d{3}$/;

export const currentTechniqueId = (id: string): string => MITRE_REPLACED_TECHNIQUES.get(id) ?? id;

export const isSubTechnique = (id: string): boolean => SUB_TECHNIQUE.test(id);

const parentOf = (id: string): string => id.replace(SUB_TECHNIQUE, '$1');

// The parent is translated too: an unlisted sub-technique can belong to a replaced technique,
// whose replacement can be a sub-technique itself.
export const mainTechniqueId = (id: string): string =>
  parentOf(currentTechniqueId(parentOf(currentTechniqueId(id))));

export const mainTechniqueIds = (ids: readonly string[]): string[] => [
  ...new Set(ids.map(mainTechniqueId)),
];

// The reverse, for searching stored ids. A main technique includes its sub-techniques; a
// sub-technique is only itself. Both include the ids they replaced.
export const techniqueMatch = (id: string): ITechniqueMatch => {
  const current = currentTechniqueId(id);
  const replaced = [...MITRE_REPLACED_TECHNIQUES.keys()];
  if (isSubTechnique(current)) {
    return {
      ids: [current, ...replaced.filter((old) => currentTechniqueId(old) === current)],
      parents: [],
      except: [],
    };
  }
  const ids = [current, ...replaced.filter((old) => mainTechniqueId(old) === current)];
  const parents = ids.filter((known) => !isSubTechnique(known));
  return {
    ids,
    parents,
    except: replaced.filter(
      (old) =>
        isSubTechnique(old) && parents.includes(parentOf(old)) && mainTechniqueId(old) !== current,
    ),
  };
};
