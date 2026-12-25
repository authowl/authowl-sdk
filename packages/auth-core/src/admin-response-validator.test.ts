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

describe('an answer from a newer server', () => {
  it('loses what this version does not name: on a page, on an item and inside a nullable object', () => {
    const message = {
      id: ID, state: 'delivered', purpose: 'transactional', requested_channel: 'sms', actual_channel: 'sms',
      customer_reference: null, masked_recipient: '+20******01', sms: { encoding: 'ucs2', segments: 1 },
      billing: { credential_mode: 'managed', unit: null, units: 1, charged_piasters: 100, reserved_piasters: 0 },
      failure: null, created_at: AT, updated_at: AT, delivered_at: AT,
    };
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
