import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeAdminOperationResponse, matchesKnownPattern } from './admin-response-validator';

const samples = new Map([
  ['^[a-z0-9_-]{1,128}$', 'billing_feature-1'],
  ['^[a-z0-9]+(?:-[a-z0-9]+)*$', 'billing-feature'],
  ['^[a-z][a-z0-9_-]*$', 'billing_feature-1'],
  ['^[A-Za-z0-9][A-Za-z0-9._:/-]*$', 'Billing.Feature:1/path'],
  ['^[a-z][a-z0-9_]{0,63}$', 'billing_feature'],
  ['^[A-Za-z][A-Za-z0-9_]{0,63}$', 'Billing_Feature'],
  ['^[A-Z]{3}$', 'EGP'],
  ['^[a-z0-9][a-z0-9_-]{0,63}$', '1k-credits_pack'],
]);

const ID = '22222222-2222-4222-8222-222222222222';
const AT = '2026-12-06T09:00:00.000Z';

const message = {
  id: ID, state: 'delivered', purpose: 'transactional', requested_channel: 'sms', actual_channel: 'sms',
  customer_reference: null, masked_recipient: '+20******01', sms: { encoding: 'ucs2', segments: 1 },
  billing: { credential_mode: 'managed', unit: null, units: 1, charged_piasters: 100, reserved_piasters: 0 },
  failure: null, created_at: AT, updated_at: AT, delivered_at: AT,
};

describe('an answer from a newer server', () => {
  it('loses what this version does not name: on a page, on an item and inside a nullable object', () => {
    const added = { ...message, body: 'leaked', sms: { ...message.sms, added: 1 } };
    expect(decodeAdminOperationResponse('listMessages', 200, { data: [added, message], next_cursor: null, total: 2 }))
      .toEqual({ data: [message, message], next_cursor: null });
  });

  it('keeps an event type of a delivery that this version does not know', () => {
    const delivery = {
      id: ID, event_id: ID, attempt_id: ID, attempt_number: 1, webhook_id: ID, event_type: 'organization.archived',
      status: 'succeeded', response_status: 200, response_body: null, error_code: null, created_at: AT, delivered_at: AT,
    };
    expect(decodeAdminOperationResponse('getWebhookDelivery', 200, delivery)).toEqual(delivery);
    expect(() => decodeAdminOperationResponse('getWebhookDelivery', 200, { ...delivery, event_type: 'archived' })).toThrow();
  });
});

describe('a value of a list that a newer server made longer', () => {
  const source = { provider: 'clerk', namespace: 'prod', version: null };
  const dryRun = {
    id: ID, mode: 'dry_run', status: 'validated', schema_version: 'authowl.user-import.v1', source,
    counts: { total: 2, valid: 1, invalid: 1 }, bytes_received: 10, errors_truncated: false,
    errors: [{ line: 2, code: 'INVALID_USER', path: null, message: 'x' }],
    phone_default_country: { country: 'EG', numbers: 1, first: null }, created_at: AT, completed_at: AT,
  };
  const batch = {
    id: ID, mode: 'commit', status: 'completed', schema_version: 'authowl.user-import.v1', source,
    counts: { total: 1, valid: 1, invalid: 0, created: 1, updated: 0, unchanged: 0, failed: 0 }, bytes_received: 10,
    errors_truncated: false, report_expires_at: AT, created_at: AT, completed_at: AT,
  };
  const country = (value: unknown) => ({ ...dryRun, phone_default_country: { ...dryRun.phone_default_country, country: value } });
  const code = (value: unknown) => ({ ...dryRun, errors: [{ ...dryRun.errors[0], code: value }] });
  const provider = <T extends object>(answer: T, value: unknown) => ({ ...answer, source: { ...source, provider: value } });

  it.each([
    ['the country of an import', 'dryRunUserImport', country('SA'), country('Saudi Arabia')],
    ['the reason a row is refused', 'dryRunUserImport', code('INVALID_PHONE'), code('invalid phone')],
    ['where a dry run comes from', 'dryRunUserImport', provider(dryRun, 'cognito'), provider(dryRun, 'Not a name')],
    ['where an import comes from', 'createUserImport', provider(batch, 'cognito'), provider(batch, 'Not a name')],
  ] as const)('is kept when it is %s, and refused when it has another shape', (_name, operation, newer, wrong) => {
    expect(decodeAdminOperationResponse(operation, 201, newer)).toEqual(newer);
    expect(() => decodeAdminOperationResponse(operation, 201, wrong)).toThrow();
  });

  const page = (change: object) => ({ data: [message, { ...message, ...change }], next_cursor: null });
  const role = {
    id: ID, organization_id: ID, name: 'editor', display_name: 'Editor', description: null, is_default: false,
    permissions: [], custom_permission_ids: [], source: 'project',
  };
  const checked = { feature: 'reports', allowed: false, kind: null, balance: null, reason: null, source: 'live', subject: null };
  const purchase = {
    id: ID, status: 'failed', failureCode: null, environmentId: ID, environmentType: 'production', organizationId: null,
    userId: ID, pack: { sku: 'credits', version: 1, name: 'Credits', credits: 10 },
    price: { currency: 'EGP', exponent: 2, total: 1000, net: 1000, tax: 0, taxRateBps: 0, taxBehavior: 'inclusive' },
    chargeId: null, checkoutUrl: null, returnUrl: 'https://app.example.test/', settledAt: null, disputedAt: null,
    checkedAt: null, revision: 1, createdAt: AT, updatedAt: AT,
  };
  const exported = {
    id: ID, format: 'csv', status: 'completed', includes_password_hashes: false, total_rows: 1, artifact_bytes: 1,
    failure_code: null, created_at: AT, completed_at: AT, expires_at: AT, download_url: null,
  };
  it.each([
    ['the channel a message asked for', 'listMessages', page({ requested_channel: 'telegram' }), page({ requested_channel: 'A b' })],
    ['the channel a message took', 'listMessages', page({ actual_channel: 'telegram' }), page({ actual_channel: 'A b' })],
    ['what a message is for', 'listMessages', page({ purpose: 'marketing' }), page({ purpose: 'A b' })],
    ['where a role comes from', 'listOrganizationRoles', { data: [{ ...role, source: 'directory' }], next_cursor: null }, { data: [{ ...role, source: 'A b' }], next_cursor: null }],
    ['the format of an export', 'getUserExport', { ...exported, format: 'parquet' }, { ...exported, format: 'A b' }],
    ['why a feature is not granted', 'checkBillingFeature', { ...checked, reason: 'spend_limit' }, { ...checked, reason: 'A b' }],
    ['where a feature check comes from', 'checkBillingFeature', { ...checked, source: 'cache' }, { ...checked, source: 'A b' }],
    ['why a purchase failed', 'getBillingPackPurchase', { ...purchase, failureCode: 'card_expired' }, { ...purchase, failureCode: 'A b' }],
  ] as const)('is kept when it is %s', (_name, operation, newer, wrong) => {
    expect(decodeAdminOperationResponse(operation, 200, structuredClone(newer))).toEqual(newer);
    expect(() => decodeAdminOperationResponse(operation, 200, wrong)).toThrow();
  });

  it('is refused when it is a status', () => {
    expect(() => decodeAdminOperationResponse('listMessages', 200, page({ state: 'lost' }))).toThrow();
    expect(() => decodeAdminOperationResponse('getBillingPackPurchase', 200, { ...purchase, status: 'refunded' })).toThrow();
    expect(() => decodeAdminOperationResponse('createUserImport', 201, { ...batch, status: 'partly' })).toThrow();
  });
});

describe('Admin response schema patterns', () => {
  it('implements every pattern allowed by the generator', () => {
    const generator = readFileSync(
      fileURLToPath(new URL('../../../scripts/generate-admin-api.mjs', import.meta.url)),
      'utf8',
    );
    const allowlist = /const RESPONSE_SCHEMA_PATTERNS = new Set\(\[([\s\S]*?)\]\);/
      .exec(generator)?.[1];
    expect(allowlist).toBeDefined();
    const patterns = [...allowlist!.matchAll(/^ {2}'([^']+)',$/gm)]
      .map((match) => match[1]!);
    expect(patterns.sort()).toEqual([...samples.keys()].sort());
    for (const pattern of patterns) {
      expect(matchesKnownPattern(samples.get(pattern)!, pattern), pattern).toBe(true);
    }
  });
});
