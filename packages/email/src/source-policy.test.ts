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

const RULE_LEAD = 'The retry rule:';

/** The retry rule paragraph in a Markdown file or a JSDoc block, on one line. */
function retryRule(text: string, name: string): string {
  const start = text.indexOf(RULE_LEAD);
  expect(start, `${name} states the retry rule`).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(RULE_LEAD, start + 1), `${name} states the retry rule once`).toBe(-1);
  const lines: string[] = [];
  for (const line of text.slice(start).split('\n')) {
    const content = line.replace(/^\s*\*(?:\s|$)/, '').trim();
    if (content === '' || content.startsWith('*/')) break;
    lines.push(content);
  }
  return lines.join(' ');
}

describe('email source policy', () => {
  it('states the one retry rule word for word in the README, the JSDoc and the Admin API guide', () => {
    const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
    const readme = retryRule(read('../README.md'), 'README.md');

    expect(readme).toContain('first confirm in Email Activity that the email was not sent');
    expect(retryRule(sources.get('server.ts')!, 'server.ts')).toBe(readme);
    expect(retryRule(read('../../../docs/admin-api.md'), 'docs/admin-api.md')).toBe(readme);
  });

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
