#!/usr/bin/env bash
# Packed type-resolution proof. Installs @authowl/core, @authowl/email,
# @authowl/billing and @authowl/next from their tarballs and typechecks
# consumer files that import their entries, under node10 (`moduleResolution:
# "node"`, as older Express and Nest projects use), node16 from CommonJS and
# from ESM, and bundler resolution.
#
# node10 ignores `exports`, so it relies on `types` and `typesVersions`. The
# main proof checks with skipLibCheck off, so an unresolved import inside a
# packed declaration file (billing's server types extend a class from
# @authowl/core/server) fails instead of silently becoming `any`.
#
# @authowl/next/middleware types build on `next/server`, so it has its own
# proof against a real `next`, with two differences:
# - skipLibCheck is on, because next's own published declarations fail a full
#   lib check (they import modules next ships without types, such as
#   react-server-dom-webpack and its compiled jest-worker). That is why Next's
#   own tsconfig template turns skipLibCheck on. The proof instead asserts
#   that NextRequest and NextResponse did not become `any`.
# - It skips node16 ESM. next ships no exports map, so `next/server` resolves
#   for no ESM consumer under node16, not even a consumer's own import.
#
# `--legacy-peer-deps` keeps peers such as react, react-dom and
# @authowl/react out of the install, and `--omit=optional` skips next's
# compiler binaries and sharp: no checked entry's types need them.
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
    "$AUTHOWL_PREPACKED_DIR"/authowl-next-[0-9]*.tgz \
    "$work/tgz/"
else
  pnpm --filter @authowl/core --filter @authowl/email --filter @authowl/billing \
    --filter @authowl/next run build >/dev/null
  for directory in auth-core email billing auth-next; do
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
next_tgz="$(tarball next)"

# The override forces every @authowl/core dependency onto the local core
# tarball, so nothing resolves against an unpublished version. next is pinned
# to the version the Next.js generator fixture uses.
cat >"$work/consumer/package.json" <<JSON
{
  "name": "authowl-packed-types-check",
  "private": true,
  "dependencies": {
    "@authowl/billing": "file:$billing_tgz",
    "@authowl/core": "file:$core_tgz",
    "@authowl/email": "file:$email_tgz",
    "@authowl/next": "file:$next_tgz",
    "next": "16.4.3",
    "typescript": "5.9.3"
  },
  "overrides": { "@authowl/core": "file:$core_tgz" }
}
JSON

echo "installing core, email, billing and next tarballs into a throwaway consumer..."
install_consumer() {
  (cd "$work/consumer" &&
    npm install --legacy-peer-deps --omit=optional --ignore-scripts \
      --no-audit --no-fund --loglevel=error)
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
import { AuthOwlNextSessionBridgeError, createAuthOwlNextFetch } from '@authowl/next/client';
import { auth, requireAuth, type Session } from '@authowl/next/server';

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
  Typed<typeof createAuthOwlNextFetch>,
  Typed<AuthOwlNextSessionBridgeError['status']>,
  Typed<typeof auth>,
  Typed<typeof requireAuth>,
  Typed<Session>,
] = [
  'typed', 'typed', 'typed', 'typed', 'typed', 'typed', 'typed', 'typed',
  'typed', 'typed', 'typed', 'typed', 'typed', 'typed', 'typed', 'typed',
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

cat >"$work/consumer/middleware.ts" <<'TS'
import { createAuthMiddleware } from '@authowl/next/middleware';

type Middleware = ReturnType<typeof createAuthMiddleware>;
// With skipLibCheck on, an unresolved 'next/server' types NextRequest and
// NextResponse as `any`, which accepts a number, so each line fails if that
// happened.
// @ts-expect-error A NextRequest is not a number.
const request: Parameters<Middleware>[0] = 0;
// @ts-expect-error A NextResponse is not a number.
const response: ReturnType<Middleware> = 0;
void request;
void response;
TS

write_tsconfig() {
  local name=$1
  local options=$2
  local file=$3
  local skip_lib_check=$4
  cat >"$work/consumer/tsconfig.$name.json" <<JSON
{
  "compilerOptions": {
    $options,
    "strict": true,
    "noImplicitAny": true,
    "noEmit": true,
    "skipLibCheck": $skip_lib_check,
    "target": "ES2022",
    "lib": ["ES2022", "DOM"],
    "types": []
  },
  "files": ["$file"]
}
JSON
}
node10='"module": "commonjs", "moduleResolution": "node"'
node16='"module": "node16"'
bundler='"module": "esnext", "moduleResolution": "bundler"'
write_tsconfig node10 "$node10" proof.ts false
write_tsconfig node16 "$node16" proof.ts false
write_tsconfig node16-esm "$node16" proof.mts false
write_tsconfig bundler "$bundler" proof.ts false
write_tsconfig middleware-node10 "$node10" middleware.ts true
write_tsconfig middleware-node16 "$node16" middleware.ts true
write_tsconfig middleware-bundler "$bundler" middleware.ts true

echo "typechecking the packed entries under each module resolution..."
failed=()
for name in node10 node16 node16-esm bundler \
  middleware-node10 middleware-node16 middleware-bundler; do
  if (cd "$work/consumer" && npx --no-install tsc -p "tsconfig.$name.json"); then
    echo "packed-types-install-check: $name OK"
  else
    echo "packed-types-install-check: $name FAILED: a consumer on this resolution cannot type the packed entries above; check main, types and typesVersions in the packed package.json" >&2
    failed+=("$name")
  fi
done
if [[ ${#failed[@]} -ne 0 ]]; then
  echo "packed-types-install-check: FAILED (${failed[*]})" >&2
  exit 1
fi

echo "packed-types-install-check: OK"
