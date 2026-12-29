// Writes SIEMple's MITRE ATT&CK data files from a downloaded enterprise-attack.json.
// Usage: node backend/scripts/generate-mitre.mjs <enterprise-attack.json> [output folder]
// The output folder is the repository unless given. No network calls; nothing is written if a check
// fails. Where to get the file: docs/PROJECT_GUIDE.md, section 13.13.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TECHNIQUES_FILE = 'frontend/src/features/mitre/constants/mitreTechniques.ts';
const TACTICS_FILE = 'frontend/src/features/mitre/constants/mitreTactics.ts';
const REPLACED_FILE = 'backend/src/domain/constants/mitre-replaced.ts';

// MITRE's own wording. Check the year against its LICENSE.txt when updating.
const COPYRIGHT = `// © 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The
// MITRE Corporation. MITRE ATT&CK and ATT&CK are registered trademarks of The MITRE Corporation.`;

const fail = (message) => {
  throw new Error(message);
};

const mitreId = (object) =>
  object.external_references?.find((ref) => ref.source_name === 'mitre-attack')?.external_id ??
  fail(`${object.type} ${object.id} has no ATT&CK id.`);

const isInUse = (object) => !object.revoked && !object.x_mitre_deprecated;

const byKey = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

const readObjects = (path) => {
  let bundle;
  try {
    bundle = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return fail(`Can't read ${path}: ${error.message}`);
  }
  return Array.isArray(bundle?.objects) ? bundle.objects : fail(`${path} is not a STIX bundle.`);
};

const readVersion = (objects) => {
  const version = objects.find((object) => object.type === 'x-mitre-collection')?.x_mitre_version;
  return typeof version === 'string' && /^\d+(\.\d+)*$/.test(version)
    ? version
    : fail("Can't read the ATT&CK version (x_mitre_version of x-mitre-collection).");
};

const readTactics = (objects, byStixId) => {
  const refs = objects.find((object) => object.type === 'x-mitre-matrix')?.tactic_refs;
  if (!refs?.length) fail("Can't read the tactic order (tactic_refs of x-mitre-matrix).");
  return refs.map((ref) => {
    const tactic = byStixId.get(ref) ?? fail(`The matrix names a tactic that is missing: ${ref}.`);
    return { id: mitreId(tactic), name: tactic.name, shortName: tactic.x_mitre_shortname };
  });
};

const tacticIdsOf = (technique, tactics) => {
  const id = mitreId(technique);
  const phases = (technique.kill_chain_phases ?? [])
    .filter((phase) => phase.kill_chain_name === 'mitre-attack')
    .map((phase) => phase.phase_name);
  if (phases.length === 0) fail(`${id} has no tactic.`);
  const unknown = phases.find((phase) => !tactics.some((tactic) => tactic.shortName === phase));
  if (unknown) fail(`${id} has a tactic that is not in the matrix: ${unknown}.`);
  // In matrix order, whatever order the file has.
  return tactics.filter((tactic) => phases.includes(tactic.shortName)).map((tactic) => tactic.id);
};

const readTechniques = (patterns, tactics) => {
  const techniques = new Map();
  for (const pattern of patterns.filter(isInUse)) {
    const id = mitreId(pattern);
    if (techniques.has(id)) fail(`${id} is in the file twice.`);
    techniques.set(id, { name: pattern.name, tacticIds: tacticIdsOf(pattern, tactics) });
  }
  for (const id of techniques.keys()) {
    if (!techniques.has(id.split('.')[0])) fail(`${id} has no main technique.`);
  }
  return techniques;
};

const readReplaced = (objects, patterns, byStixId, techniques) => {
  const next = new Map();
  for (const relation of objects) {
    if (relation.type !== 'relationship' || relation.relationship_type !== 'revoked-by') continue;
    const source = byStixId.get(relation.source_ref);
    if (source?.type !== 'attack-pattern') continue;
    const id = mitreId(source);
    const target =
      byStixId.get(relation.target_ref) ?? fail(`The replacement of ${id} is missing.`);
    if (next.has(id)) fail(`${id} has two replacements.`);
    next.set(id, mitreId(target));
  }

  return patterns
    .filter((pattern) => pattern.revoked)
    .map((pattern) => {
      const id = mitreId(pattern);
      const seen = new Set([id]);
      let current = next.get(id) ?? fail(`${id} was replaced, but its replacement is missing.`);
      while (next.has(current)) {
        if (seen.has(current)) fail(`The replacements of ${id} go round in a loop.`);
        seen.add(current);
        current = next.get(current);
      }
      if (!techniques.has(current)) fail(`${id} is replaced by ${current}, which is not in use.`);
      return [id, current];
    })
    .sort(byKey);
};

// Formatted as Prettier would, so the format check passes on the files as written.
const text = (value) =>
  value.includes("'") && !value.includes('"')
    ? JSON.stringify(value)
    : `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const key = (id) => (id.includes('.') ? `'${id}'` : id);
const lines = (items, format) => items.map((item) => `  ${format(item)},\n`).join('');

const techniquesFile = (version, techniques) =>
  `// MITRE ATT&CK Enterprise ${version}: every technique and sub-technique in use, id and name. Taken from
// enterprise-attack.json in github.com/mitre-attack/attack-stix-data.
${COPYRIGHT}
export const MITRE_TECHNIQUES: Readonly<Record<string, string>> = {
${lines(techniques, ([id, { name }]) => `${key(id)}: ${text(name)}`)}};
`;

const tacticsFile = (version, tactics, techniques) =>
  `// MITRE ATT&CK Enterprise ${version}: the tactics, and the tactics of each main technique. Generated by
// backend/scripts/generate-mitre.mjs from enterprise-attack.json in
// github.com/mitre-attack/attack-stix-data. Don't edit it by hand.
${COPYRIGHT}
export const MITRE_VERSION = '${version}';

// In matrix order.
export const MITRE_TACTICS: readonly { readonly id: string; readonly name: string }[] = [
${lines(tactics, ({ id, name }) => `{ id: '${id}', name: ${text(name)} }`)}];

// Sub-techniques are left out: they belong to their main technique's cell.
export const MITRE_TECHNIQUE_TACTICS: Readonly<Record<string, readonly string[]>> = {
${lines(
  techniques.filter(([id]) => !id.includes('.')),
  ([id, { tacticIds }]) => `${id}: [${tacticIds.map(text).join(', ')}]`,
)}};
`;

const replacedFile = (version, replaced) =>
  `// MITRE ATT&CK Enterprise ${version}: technique ids that MITRE has replaced, and the id in use now.
// Generated by backend/scripts/generate-mitre.mjs from enterprise-attack.json in
// github.com/mitre-attack/attack-stix-data. Don't edit it by hand.
${COPYRIGHT}
export const MITRE_REPLACED_TECHNIQUES: ReadonlyMap<string, string> = new Map([
${lines(replaced, ([id, current]) => `['${id}', '${current}']`)}]);
`;

const generate = (input, output) => {
  const objects = readObjects(input);
  const byStixId = new Map(objects.map((object) => [object.id, object]));
  const patterns = objects.filter((object) => object.type === 'attack-pattern');

  const version = readVersion(objects);
  const tactics = readTactics(objects, byStixId);
  const techniques = readTechniques(patterns, tactics);
  const replaced = readReplaced(objects, patterns, byStixId, techniques);
  const sorted = [...techniques].sort(byKey);

  const files = {
    [TECHNIQUES_FILE]: techniquesFile(version, sorted),
    [TACTICS_FILE]: tacticsFile(version, tactics, sorted),
    [REPLACED_FILE]: replacedFile(version, replaced),
  };
  for (const [name, content] of Object.entries(files)) {
    const path = join(output, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  console.log(
    `ATT&CK ${version}: ${tactics.length} tactics, ${techniques.size} techniques, ${replaced.length} replaced ids.`,
  );
};

try {
  const [input, output = REPOSITORY] = process.argv.slice(2);
  if (!input) fail('Usage: node backend/scripts/generate-mitre.mjs <enterprise-attack.json>');
  generate(input, output);
} catch (error) {
  console.error(`generate-mitre: ${error.message}`);
  process.exitCode = 1;
}
