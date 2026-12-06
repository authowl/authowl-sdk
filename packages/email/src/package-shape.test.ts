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
  exports?: Record<string, string | {
    import?: { types?: string; default?: string };
    require?: { types?: string; default?: string };
  }>;
};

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
});
