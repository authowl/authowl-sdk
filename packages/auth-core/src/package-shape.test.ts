import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Manifest = {
  main?: string;
  module?: string;
  types?: string;
  typesVersions?: Record<string, Record<string, string[]>>;
  exports?: Record<string, {
    import?: { types?: string; default?: string };
    require?: { types?: string; default?: string };
  }>;
};

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const core = JSON.parse(readFileSync(`${packageRoot}/package.json`, 'utf8')) as Manifest;

describe('core package shape', () => {
  it('points node10 TypeScript, which ignores exports, at the same entries', () => {
    expect(core.main).toBe('./dist/index.cjs');
    expect(core.module).toBe('./dist/index.js');
    expect(core.types).toBe(core.exports?.['.']?.import?.types);
    // Each subpath needs the declaration file its `import` condition names.
    const subpaths = Object.entries(core.exports ?? {}).filter(([name]) => name !== '.');
    expect(subpaths.length).toBeGreaterThan(0);
    expect(core.typesVersions).toEqual({
      '*': Object.fromEntries(subpaths.map(([name, entry]) => [name.slice(2), [entry.import?.types]])),
    });
  });
});
