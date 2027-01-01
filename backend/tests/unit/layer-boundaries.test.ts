import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// The clean-architecture import rules (PROJECT_GUIDE §4), checked on every import in src.
const SRC = join(import.meta.dirname, '../../src');

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : path.endsWith('.ts') ? [path] : [];
  });

// Static, side-effect, re-export and dynamic imports, type-only ones included.
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)'([^']+)'/g;

interface IImport {
  file: string;
  specifier: string;
  // The src-relative path it points at, or null for a package.
  target: string | null;
}

const importsOf = (layer: string): IImport[] =>
  filesUnder(join(SRC, layer)).flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(IMPORT)].map((match) => {
      const specifier = match[1] as string;
      const target = specifier.startsWith('.')
        ? relative(SRC, join(path, '..', specifier))
            .split(sep)
            .join('/')
        : null;
      return { file: relative(SRC, path).split(sep).join('/'), specifier, target };
    }),
  );

const show = (found: IImport[]) => found.map((i) => `${i.file} -> ${i.specifier}`);
const into =
  (...layers: string[]) =>
  (i: IImport) =>
    i.target !== null && layers.some((layer) => i.target?.startsWith(`${layer}/`));

describe('layer boundaries', () => {
  it('domain imports nothing outside domain, and no package', () => {
    const outside = importsOf('domain').filter(
      (i) => i.target === null || !i.target.startsWith('domain/'),
    );
    expect(show(outside)).toEqual([]);
  });

  it('application never imports infrastructure or presentation', () => {
    expect(show(importsOf('application').filter(into('infrastructure', 'presentation')))).toEqual(
      [],
    );
  });

  it('presentation never imports infrastructure', () => {
    expect(show(importsOf('presentation').filter(into('infrastructure')))).toEqual([]);
  });

  it('finds the imports it checks', () => {
    // A regex that stopped matching would make every rule above pass.
    for (const layer of ['domain', 'application', 'presentation']) {
      expect(importsOf(layer).length).toBeGreaterThan(50);
    }
  });
});
