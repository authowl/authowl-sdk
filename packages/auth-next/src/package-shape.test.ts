import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Manifest = {
  main?: string;
  types?: string;
  typesVersions?: Record<string, Record<string, string[]>>;
  exports?: Record<string, {
    import?: { types?: string; default?: string };
    require?: { types?: string; default?: string };
  }>;
};

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const next = JSON.parse(readFileSync(`${packageRoot}/package.json`, 'utf8')) as Manifest;

describe('next package shape', () => {
  it('points node10 TypeScript, which ignores exports, at the same entries', () => {
    // There is no root entry, so node10 must not be offered one either.
    expect(next.exports?.['.']).toBeUndefined();
    expect(next.main).toBeUndefined();
    expect(next.types).toBeUndefined();
    // Each subpath needs the declaration file its `import` condition names.
    const subpaths = Object.entries(next.exports ?? {});
    expect(subpaths.length).toBeGreaterThan(0);
    expect(next.typesVersions).toEqual({
      '*': Object.fromEntries(subpaths.map(([name, entry]) => [name.slice(2), [entry.import?.types]])),
    });
  });
});
