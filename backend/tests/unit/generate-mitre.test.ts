import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../scripts/generate-mitre.mjs', import.meta.url));

interface IStixObject {
  type: string;
  id: string;
  [field: string]: unknown;
}

const reference = (id: string) => [{ source_name: 'mitre-attack', external_id: id }];

const tactic = (id: string, name: string): IStixObject => ({
  type: 'x-mitre-tactic',
  id: `tactic-${id}`,
  name,
  x_mitre_shortname: name.toLowerCase(),
  external_references: reference(id),
});

const technique = (id: string, phases: string[], more: object = {}): IStixObject => ({
  type: 'attack-pattern',
  id: `technique-${id}`,
  name: `Name of ${id}`,
  kill_chain_phases: phases.map((phase) => ({
    kill_chain_name: 'mitre-attack',
    phase_name: phase,
  })),
  external_references: reference(id),
  ...more,
});

const replaced = (id: string) => technique(id, ['impact'], { revoked: true });

const replacedBy = (from: string, to: string): IStixObject => ({
  type: 'relationship',
  id: `relationship-${from}`,
  relationship_type: 'revoked-by',
  source_ref: `technique-${from}`,
  target_ref: `technique-${to}`,
});

const collection: IStixObject = {
  type: 'x-mitre-collection',
  id: 'collection',
  x_mitre_version: '1.5',
};

// Impact comes first in the matrix, though its id is higher.
const base: IStixObject[] = [
  {
    type: 'x-mitre-matrix',
    id: 'matrix',
    tactic_refs: ['tactic-TA0040', 'tactic-TA0001'],
  },
  tactic('TA0001', 'Access'),
  tactic('TA0040', 'Impact'),
  technique('T1002', ['access', 'impact'], { name: "It's a name" }),
  technique('T1001', ['access']),
  technique('T1001.001', ['access']),
];
const valid = [collection, ...base];

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'generate-mitre-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const run = (objects: IStixObject[]) => {
  const input = join(folder, 'input.json');
  writeFileSync(input, JSON.stringify({ type: 'bundle', objects }));
  return spawnSync(process.execPath, [SCRIPT, input, folder], { encoding: 'utf8' });
};

const output = (path: string) => readFileSync(join(folder, path), 'utf8');

describe('generate-mitre', () => {
  it('writes sorted files, whatever order the input has', () => {
    const more = [replaced('T1004'), replaced('T1003'), replacedBy('T1003', 'T1004')];
    const objects = [...valid, ...more, replacedBy('T1004', 'T1001')];
    const paths = [
      'frontend/src/features/mitre/constants/mitreTechniques.ts',
      'frontend/src/features/mitre/constants/mitreTactics.ts',
      'backend/src/domain/constants/mitre-replaced.ts',
    ] as const;

    expect(run(objects).status).toBe(0);
    const first = paths.map(output);
    expect(run([...objects].reverse()).status).toBe(0);
    expect(paths.map(output)).toEqual(first);

    const [techniques, tactics, old] = first;
    expect(techniques).toContain(
      "  T1001: 'Name of T1001',\n  'T1001.001': 'Name of T1001.001',\n  T1002: \"It's a name\",\n};",
    );
    expect(tactics).toContain("MITRE_VERSION = '1.5'");
    expect(tactics).toContain("  T1001: ['TA0001'],\n  T1002: ['TA0040', 'TA0001'],\n};");
    // T1003 skips T1004, which was replaced as well.
    expect(old).toContain("  ['T1003', 'T1001'],\n  ['T1004', 'T1001'],\n]);");
    for (const file of first) expect(file).toContain('© 2026 The MITRE Corporation');
  });

  it('leaves out deprecated techniques', () => {
    const objects = [...valid, technique('T1009', [], { x_mitre_deprecated: true })];
    expect(run(objects).status).toBe(0);
    expect(output('frontend/src/features/mitre/constants/mitreTechniques.ts')).not.toContain(
      'T1009',
    );
  });

  it.each<[string, IStixObject[], string]>([
    ['the version is missing', base, "Can't read the ATT&CK version"],
    ['a technique has no tactic', [...valid, technique('T1005', [])], 'T1005 has no tactic.'],
    [
      'a tactic is not in the matrix',
      [...valid, technique('T1005', ['other'])],
      'T1005 has a tactic that is not in the matrix: other.',
    ],
    [
      'a sub-technique has no main technique',
      [...valid, technique('T1005.001', ['impact'])],
      'T1005.001 has no main technique.',
    ],
    [
      'a replacement is not given',
      [...valid, replaced('T1003')],
      'T1003 was replaced, but its replacement is missing.',
    ],
    [
      'a replacement is not in the file',
      [...valid, replaced('T1003'), replacedBy('T1003', 'T1999')],
      'The replacement of T1003 is missing.',
    ],
    [
      'replacements loop',
      [
        ...valid,
        replaced('T1003'),
        replaced('T1004'),
        replacedBy('T1003', 'T1004'),
        replacedBy('T1004', 'T1003'),
      ],
      'The replacements of T1003 go round in a loop.',
    ],
    [
      'a replacement is not in use',
      [
        ...valid,
        replaced('T1003'),
        technique('T1009', ['impact'], { x_mitre_deprecated: true }),
        replacedBy('T1003', 'T1009'),
      ],
      'T1003 is replaced by T1009, which is not in use.',
    ],
  ])('fails and writes nothing when %s', (_case, objects, message) => {
    const result = run(objects);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(existsSync(join(folder, 'frontend'))).toBe(false);
    expect(existsSync(join(folder, 'backend'))).toBe(false);
  });
});
