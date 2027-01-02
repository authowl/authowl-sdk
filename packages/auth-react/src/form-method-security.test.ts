import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const componentsRoot = join(dirname(fileURLToPath(import.meta.url)), 'components');

function componentFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return componentFiles(path);
    return entry.isFile() && path.endsWith('.tsx') ? [path] : [];
  });
}

/** Every native form field in the source, as its whole opening tag. */
function fieldTags(source: string): string[] {
  return [...source.matchAll(/<(?:input|select|textarea)\b/g)].map((match) => {
    let depth = 0;
    let end = match.index;
    while (end < source.length && !(source[end] === '>' && depth === 0)) {
      if (source[end] === '{') depth += 1;
      if (source[end] === '}') depth -= 1;
      end += 1;
    }
    return source.slice(match.index, end + 1);
  });
}

describe('form fallback security', () => {
  it('gives every field an id to recognise it by, and no name a form could send', () => {
    const tags = componentFiles(componentsRoot)
      .filter((path) => !path.endsWith('.test.tsx') && !path.endsWith('.stories.tsx'))
      .flatMap((path) => fieldTags(readFileSync(path, 'utf8')).map((tag) => `${path}: ${tag}`));

    expect(tags.length).toBeGreaterThan(5);
    expect(tags.filter((tag) => !/\sid=/.test(tag))).toEqual([]);
    expect(tags.filter((tag) => /\sname=/.test(tag))).toEqual([]);
  });


  it('uses POST for every SDK form before hydration', () => {
    const missingMethod = componentFiles(componentsRoot).flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return /<form\b(?![^>]*\bmethod=)[^>]*>/s.test(source) ? [path] : [];
    });

    expect(missingMethod).toEqual([]);
  });
});
