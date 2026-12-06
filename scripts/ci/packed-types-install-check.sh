#!/usr/bin/env bash
# Packed type-resolution proof. Installs @authowl/core, @authowl/email and
# @authowl/billing from their tarballs and typechecks one consumer file that
# imports each root and /server entry, under node10 (`moduleResolution:
# "node"`, as older Express and Nest projects use), node16 from CommonJS and
# from ESM, and bundler resolution.
#
# node10 ignores `exports`, so it relies on `types` and `typesVersions`. The
# proof checks with skipLibCheck off, so an unresolved import inside a packed
# declaration file (billing's server types extend a class from
# @authowl/core/server) fails instead of silently becoming `any`.
#
# `--legacy-peer-deps` keeps billing's optional peers (@authowl/next, next,
# react) out of the install: none of the checked entries' types need them, so
# the registry serves only typescript and core's runtime dependency, as the
# packed-runtime check already does.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
cd "$root"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/tgz" "$work/consumer"

if [[ -n "${AUTHOWL_PREPACKED_DIR:-}" ]]; then
  cp \
    "$AUTHOWL_PREPACKED_DIR"/authowl-core-[0-9]*.tgz \
    "$AUTHOWL_PREPACKED_DIR"/authowl-email-[0-9]*.tgz \
    "$AUTHOWL_PREPACKED_DIR"/authowl-billing-[0-9]*.tgz \
    "$work/tgz/"
else
  pnpm --filter @authowl/core --filter @authowl/email --filter @authowl/billing \
    run build >/dev/null
  for directory in auth-core email billing; do
    (cd "packages/$directory" && pnpm pack --pack-destination "$work/tgz" >/dev/null)
  done
fi

tarball() {
  local matches
  matches="$(find "$work/tgz" -maxdepth 1 -name "authowl-$1-[0-9]*.tgz" -print)"
  if [[ -z "$matches" || "$matches" == *$'\n'* ]]; then
    echo "packed-types-install-check: FAILED (expected one $1 tarball)" >&2
    exit 1
  fi
  printf '%s\n' "$matches"
}
core_tgz="$(tarball core)"
email_tgz="$(tarball email)"
billing_tgz="$(tarball billing)"

# The override forces email's and billing's @authowl/core dependency onto the
# local core tarball, so nothing resolves against an unpublished version.
cat >"$work/consumer/package.json" <<JSON
{
  "name": "authowl-packed-types-check",
  "private": true,
  "dependencies": {
    "@authowl/billing": "file:$billing_tgz",
    "@authowl/core": "file:$core_tgz",
    "@authowl/email": "file:$email_tgz",
    "typescript": "5.9.3"
  },
  "overrides": { "@authowl/core": "file:$core_tgz" }
}
JSON

echo "installing core, email and billing tarballs into a throwaway consumer..."
install_consumer() {
  (cd "$work/consumer" &&
    npm install --legacy-peer-deps --ignore-scripts --no-audit --no-fund --loglevel=error)
}
if ! install_consumer; then
  echo "packed-types-install-check: npm install failed; retrying once..."
  install_consumer || {
    echo "packed-types-install-check: FAILED (npm install errored twice)" >&2
    exit 1
  }
fi

cat >"$work/consumer/proof.ts" <<'TS'
import { sendEmail, EmailSendError } from '@authowl/email/server';
import type { EmailSendErrorCode, SendEmailInput, SentEmail } from '@authowl/email';
import { FeatureDeniedError, hasFeature, type EntitlementCheck } from '@authowl/billing/server';
import { createBillingClient, type BillingClient } from '@authowl/billing';
import { AuthorizationError } from '@authowl/core/server';
import type { AuthOwlClient, AuthSession } from '@authowl/core';

// A specifier that resolves to nothing types as `any`, which accepts every
// assignment, so each entry below fails if its type silently became `any`.
type Typed<T> = 0 extends 1 & T ? 'silent any' : 'typed';
const typed: [
  Typed<typeof sendEmail>,
  Typed<typeof EmailSendError>,
  Typed<EmailSendErrorCode>,
  Typed<SendEmailInput>,
  Typed<typeof hasFeature>,
  Typed<EntitlementCheck>,
  Typed<FeatureDeniedError['status']>,
  Typed<typeof createBillingClient>,
  Typed<BillingClient>,
  Typed<typeof AuthorizationError>,
  Typed<AuthSession>,
] = [
  'typed', 'typed', 'typed', 'typed', 'typed', 'typed',
  'typed', 'typed', 'typed', 'typed', 'typed',
];
void typed;

const OPERATION_ID = 'packed-types-proof';
const input: SendEmailInput = {
  from: 'team@example.test',
  to: 'user@example.test',
  subject: 'Hello',
  text: 'Hello',
  idempotencyKey: OPERATION_ID,
};
const sent: Promise<SentEmail> = sendEmail(input);
void sent;
// @ts-expect-error The error-code union rejects an unknown code.
const unknownCode: EmailSendErrorCode = 'NOT_A_CODE';
void unknownCode;

export function describeFailure(error: unknown, core: AuthOwlClient): string {
  const billing: BillingClient = createBillingClient(core);
  void billing;
  void hasFeature({ feature: 'seats' });
  if (error instanceof EmailSendError) {
    const code: EmailSendErrorCode = error.code;
    return code;
  }
  if (error instanceof FeatureDeniedError) {
    // `status` comes from AuthorizationError in @authowl/core/server.
    const status: 401 | 403 = error.status;
    const feature: string = error.feature;
    const base: AuthorizationError = error;
    void base;
    return `${feature}:${status}`;
  }
  return 'unknown';
}
TS
# The consumer has no "type", so proof.ts is CommonJS under node16 and the
# .mts copy proves the ESM ("import") branch of each exports map.
cp "$work/consumer/proof.ts" "$work/consumer/proof.mts"

write_tsconfig() {
  local resolution=$1
  local options=$2
  local file=$3
  cat >"$work/consumer/tsconfig.$resolution.json" <<JSON
{
  "compilerOptions": {
    $options,
    "strict": true,
    "noImplicitAny": true,
    "noEmit": true,
    "skipLibCheck": false,
    "target": "ES2022",
    "lib": ["ES2022", "DOM"],
    "types": []
  },
  "files": ["$file"]
}
JSON
}
write_tsconfig node10 '"module": "commonjs", "moduleResolution": "node"' proof.ts
write_tsconfig node16 '"module": "node16"' proof.ts
write_tsconfig node16-esm '"module": "node16"' proof.mts
write_tsconfig bundler '"module": "esnext", "moduleResolution": "bundler"' proof.ts

echo "typechecking the packed entries under each module resolution..."
failed=()
for resolution in node10 node16 node16-esm bundler; do
  if (cd "$work/consumer" && npx --no-install tsc -p "tsconfig.$resolution.json"); then
    echo "packed-types-install-check: $resolution OK"
  else
    echo "packed-types-install-check: $resolution FAILED: a consumer on this resolution cannot type the packed entries above; check main, types and typesVersions in the packed package.json" >&2
    failed+=("$resolution")
  fi
done
if [[ ${#failed[@]} -ne 0 ]]; then
  echo "packed-types-install-check: FAILED (${failed[*]})" >&2
  exit 1
fi

echo "packed-types-install-check: OK"
