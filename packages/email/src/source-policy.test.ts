import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceRoot = fileURLToPath(new URL('.', import.meta.url));
const sources = new Map(readdirSync(sourceRoot)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => [name, readFileSync(resolve(sourceRoot, name), 'utf8')] as const));

function imports(name: string): Set<string> {
  const source = sources.get(name);
  expect(source, name).toBeDefined();
  return new Set([...source!.matchAll(/from ['"]([^'"]+)['"]/g)].map((match) => match[1]!));
}

describe('email source policy', () => {
  it('holds exactly the root, server, codes, error class and wire modules', () => {
    expect([...sources.keys()].sort())
      .toEqual(['codes.ts', 'error-classes.ts', 'index.ts', 'server.ts', 'wire.ts']);
  });

  it('keeps the root entry to types and the error-code list', () => {
    expect(imports('index.ts')).toEqual(new Set(['./codes', './wire']));
    expect(sources.get('index.ts')).toMatch(/^export type \{[^}]+\} from '\.\/wire';$/m);
    for (const name of ['index.ts', 'codes.ts', 'wire.ts']) {
      expect(sources.get(name), name).not.toMatch(/@authowl\/core|process\./);
    }
  });

  it('reaches AuthOwl only through the core Admin client, never through a framework', () => {
    expect(imports('server.ts')).toEqual(new Set([
      '@authowl/core/server',
      './codes',
      './error-classes',
      './wire',
    ]));
    for (const [name, source] of sources) {
      expect(source, name).not.toMatch(/@authowl\/(?:next|react)|from ['"](?:react|next)/);
      expect(source, name).not.toContain("'use client'");
    }
  });

  it('reads only the email key and the API URL from the environment', () => {
    const server = sources.get('server.ts')!;
    const names = [...server.matchAll(/'(AUTHOWL_[A-Z_]+)'/g)].map((match) => match[1]);
    expect(names).toEqual(['AUTHOWL_EMAIL_SECRET_KEY', 'AUTHOWL_API_URL']);
    expect(server.match(/process\.env/g)).toHaveLength(1);
  });
});
