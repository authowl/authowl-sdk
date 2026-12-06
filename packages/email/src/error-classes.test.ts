import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EMAIL_SEND_ERROR_CODES } from './codes';
import {
  EMAIL_CONFIGURATION_CODES,
  EMAIL_UNAVAILABLE_CODES,
  isConfigurationCode,
  isEmailSendError,
} from './error-classes';

type Json = Record<string, unknown>;

const spec = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../auth-core/openapi/v1.json', import.meta.url)),
  'utf8',
)) as Json;

const EMAIL_OPERATIONS = ['sendEmail', 'getEmail', 'cancelScheduledEmail'];
// The generic responses name no code enum; each stands for the codes AuthOwl's
// v1 handler answers with that status (lib/errors/reference.json).
const GENERIC_RESPONSE_CODES: Readonly<Record<string, readonly string[]>> = {
  '#/components/responses/InvalidRequest': ['INVALID_REQUEST'],
  '#/components/responses/Unauthorized': ['INVALID_SECRET_KEY', 'SECRET_KEY_REQUIRED'],
  '#/components/responses/Forbidden': ['INSUFFICIENT_SCOPE'],
  '#/components/responses/NotFound': ['NOT_FOUND'],
  '#/components/responses/InternalError': ['INTERNAL_ERROR'],
};

function resolve(value: unknown): Json {
  const reference = (value as Json).$ref;
  if (typeof reference !== 'string') return value as Json;
  return reference.slice(2).split('/').reduce<Json>((node, key) => node[key] as Json, spec);
}

/** Every code the three email operations document, with where each came from. */
function documentedCodes(): Map<string, string> {
  const codes = new Map<string, string>();
  const paths = spec.paths as Record<string, Record<string, Json>>;
  const operations = Object.values(paths).flatMap((item) => Object.values(item))
    .filter((operation) => EMAIL_OPERATIONS.includes(operation.operationId as string));
  expect(operations.map((operation) => operation.operationId).sort())
    .toEqual([...EMAIL_OPERATIONS].sort());

  for (const operation of operations) {
    for (const [status, response] of Object.entries(operation.responses as Json)) {
      if (Number(status) < 400) continue;
      const where = `${String(operation.operationId)} ${status}`;
      const reference = (response as Json).$ref as string;
      const generic = GENERIC_RESPONSE_CODES[reference];
      if (generic) {
        for (const code of generic) codes.set(code, where);
        continue;
      }
      const schema = resolve((resolve(response).content as Json)['application/problem+json']);
      const allOf = ((schema.schema as Json).allOf ?? []) as Json[];
      const enumerated = allOf.flatMap((part) => (
        ((part.properties as Json | undefined)?.code as Json | undefined)?.enum ?? []
      ) as string[]);
      expect(enumerated.length, `${where} names no codes and is not a generic response`)
        .toBeGreaterThan(0);
      for (const code of enumerated) codes.set(code, where);
    }
  }
  return codes;
}

describe('email error classes', () => {
  // A code in both EMAIL_SEND_ERROR_CODES and EMAIL_CONFIGURATION_CODES is a
  // TypeError by default, and an EmailSendError only when flagged unconfirmed.
  const flaggedOnly = EMAIL_SEND_ERROR_CODES.filter((code) => isConfigurationCode(code));
  const classes = [
    ['EmailSendError', EMAIL_SEND_ERROR_CODES.filter((code) => !isConfigurationCode(code))],
    ['EmailUnavailableError', EMAIL_UNAVAILABLE_CODES],
    ['TypeError', EMAIL_CONFIGURATION_CODES],
  ] as const;
  const classified = classes.flatMap(([name, codes]) => codes.map((code) => [code, name] as const));

  it('puts every code in exactly one class', () => {
    const seen = new Map<string, string>();
    for (const [code, name] of classified) {
      expect(seen.get(code), `${code} is in ${seen.get(code)} and ${name}`).toBeUndefined();
      seen.set(code, name);
    }
  });

  it('classifies every code the vendored OpenAPI documents for the email operations', () => {
    const known = new Set<string>(classified.map(([code]) => code));
    for (const [code, where] of documentedCodes()) {
      expect(known.has(code), `${code} (${where}) is unclassified`).toBe(true);
    }
  });

  it('classifies no code the email operations never answer', () => {
    const documented = documentedCodes();
    for (const [code, name] of classified) {
      expect(documented.has(code), `${name} lists ${code}, which no email operation documents`)
        .toBe(true);
    }
  });

  it('makes INVALID_REQUEST, alone, a TypeError by default and an EmailSendError when flagged', () => {
    expect(flaggedOnly).toEqual(['INVALID_REQUEST']);
    expect(isEmailSendError('INVALID_REQUEST', false)).toBe(false);
    expect(isEmailSendError('INVALID_REQUEST', true)).toBe(true);
    for (const code of ['INSUFFICIENT_SCOPE', 'INVALID_SECRET_KEY', 'SECRET_KEY_REQUIRED', 'EMAIL_UNAVAILABLE']) {
      expect(isEmailSendError(code, true), code).toBe(false);
    }
  });

  it('retries EMAIL_SEND_IN_PROGRESS as an outage, never as a refusal', () => {
    expect(EMAIL_UNAVAILABLE_CODES).toContain('EMAIL_SEND_IN_PROGRESS');
    expect(EMAIL_SEND_ERROR_CODES).not.toContain('EMAIL_SEND_IN_PROGRESS');
  });

  it('keeps the two caps out of the rate limit and the key problems', () => {
    expect(EMAIL_SEND_ERROR_CODES).toContain('EMAIL_SENDING_DAILY_CAP_REACHED');
    expect(EMAIL_SEND_ERROR_CODES).toContain('EMAIL_SENDING_MONTHLY_CAP_REACHED');
  });
});
