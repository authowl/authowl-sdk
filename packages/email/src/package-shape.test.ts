import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Manifest = {
  name: string;
  version: string;
  private?: boolean;
  sideEffects?: boolean;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  files?: string[];
  main?: string;
  module?: string;
  types?: string;
  typesVersions?: Record<string, Record<string, string[]>>;
  exports?: Record<string, string | {
    import?: { types?: string; default?: string };
    require?: { types?: string; default?: string };
  }>;
};

// node10 resolution reads `typesVersions` instead of `exports`, so each
// subpath needs the declaration file its `import` condition names.
function typesVersionsFor(exports: NonNullable<Manifest['exports']>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(exports).flatMap(([name, entry]) =>
      name === '.' || typeof entry === 'string' ? [] : [[name.slice(2), [entry.import?.types ?? '']]],
    ),
  );
}

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const email = JSON.parse(readFileSync(`${packageRoot}/package.json`, 'utf8')) as Manifest;

describe('email package shape', () => {
  it('is public, published through the release contract', () => {
    expect(email.name).toBe('@authowl/email');
    expect(email.private).toBeUndefined();
    expect(email.scripts?.prepublishOnly).toBe('node ../../scripts/release/direct-publish-guard.mjs');
    expect(email.files).toEqual(['dist', 'THIRD_PARTY_NOTICES.md', 'LICENSE']);
  });

  it('depends on the workspace core package alone, so any Node server can install it', () => {
    expect(email.dependencies).toEqual({ '@authowl/core': 'workspace:*' });
    expect(email.peerDependencies).toBeUndefined();
    expect(JSON.stringify(email)).not.toMatch(/@authowl\/(?:next|react)|"next"|"react"/);
  });

  it('exports exactly the root and server entries, each for import and require', () => {
    expect(Object.keys(email.exports ?? {})).toEqual(['.', './server']);
    for (const [name, base] of [['.', 'index'], ['./server', 'server']] as const) {
      expect(email.exports?.[name], name).toEqual({
        import: { types: `./dist/${base}.d.ts`, default: `./dist/${base}.js` },
        require: { types: `./dist/${base}.d.cts`, default: `./dist/${base}.cjs` },
      });
    }
    expect(email.sideEffects).toBe(false);
  });

  it('points node10 TypeScript, which ignores exports, at the same entries', () => {
    expect(email.main).toBe('./dist/index.cjs');
    expect(email.module).toBe('./dist/index.js');
    expect(email.types).toBe('./dist/index.d.ts');
    expect(email.typesVersions).toEqual({ '*': typesVersionsFor(email.exports ?? {}) });
  });
});
