# @authowl/email

Send, read and cancel email from your own server through AuthOwl Email. AuthOwl
sends with the key it holds for the environment, so no Email provider key, SMTP
password or provider URL ever reaches your code.

The package depends on `@authowl/core` alone. It runs on any Node server or
worker, such as Express, Nest, a queue consumer or a cron job. Next.js is not
required.

## Install

```bash
npm install @authowl/email
```

## The key

Create a secret key for email on the API keys page of your AuthOwl project, and
choose the `emails:send` scope. A key with `emails:send` can hold only
`emails:read` beside it, so a leaked send key cannot read your users. Add
`emails:read` to the same key if your server also reads emails. A key's scopes
are fixed when it is created: to change them, create a new key.

Set two environment variables on your server:

```bash
AUTHOWL_EMAIL_SECRET_KEY=sk_live_...
AUTHOWL_API_URL=https://auth.example.com
```

`AUTHOWL_API_URL` is your AuthOwl deployment origin, optionally ending in
`/api/v1`. `AUTHOWL_SECRET_KEY` is never read: a general key cannot hold
`emails:send`. You can pass `secretKey`, `apiUrl` and `fetch` to any function
instead. The functions refuse to run in a browser.

The key's environment decides the mode. A development key sends test email
that is recorded in Email Activity and never delivered. A production key
delivers, from an address on a verified sending domain of the project.

## Send an email

`sendEmail` sends now, or schedules the email with `scheduledAt`. Every send
takes an `idempotencyKey`, one key per email, such as your own record's id. The
same key and the same input return the same email for 24 hours from the key's
first attempt; after that, the key can start a new send.

```ts test="send"
import {
  EmailSendError,
  EmailUnavailableError,
  sendEmail,
} from '@authowl/email/server';

type Order = Readonly<{ id: string; email: string; total: string }>;

export async function sendReceipt(order: Order) {
  try {
    const sent = await sendEmail({
      from: 'Acme <receipts@acme.example>',
      to: order.email,
      subject: `Your receipt for order ${order.id}`,
      html: `<p>Thanks for your order of ${order.total}.</p>`,
      text: `Thanks for your order of ${order.total}.`,
      // One key per email: every retry of this receipt sends this same input.
      idempotencyKey: `receipt-${order.id}`,
    });
    // sent.id is also the id of the email's row in Email Activity.
    return { state: 'sent', emailId: sent.id } as const;
  } catch (error) {
    if (error instanceof EmailUnavailableError) {
      // It may already be sent. Retry with the same key and the same input,
      // within 24 hours of the first attempt.
      return { state: 'retry', afterSeconds: error.retryAfterSeconds ?? 5 } as const;
    }
    if (error instanceof EmailSendError) {
      if (error.code === 'EMAIL_SEND_UNCONFIRMED') {
        // It may be sent. Look for it in Email Activity before any new key.
        return { state: 'check-activity', reason: error.message } as const;
      }
      if (error.code === 'EMAIL_SENDING_DAILY_CAP_REACHED') {
        // The wait runs to 00:00 UTC: retry with the same key only within 24
        // hours of the key's first attempt.
        return {
          state: 'retry',
          afterSeconds: error.retryAfterSeconds ?? 5,
          unconfirmed: error.unconfirmed,
        } as const;
      }
      // error.message carries AuthOwl's explanation. After an earlier retry
      // for this key, or with unconfirmed, the email may be sent anyway:
      // keep this key and this input.
      return {
        state: 'refused',
        code: error.code,
        unconfirmed: error.unconfirmed,
        reason: error.message,
      } as const;
    }
    // A TypeError: the secret key, its scopes or the request must change.
    throw error;
  }
}
```

`to`, `cc`, `bcc` and `replyTo` each take one address or a list. A send with
its own content has a `subject` and `html`, `text` or both. A template send
names a template from Email Templates instead, with exactly the variables it
declares:

```ts test="template"
import { sendEmail } from '@authowl/email/server';

export async function sendWelcome(user: Readonly<{ id: string; email: string; name: string }>) {
  return sendEmail({
    from: 'Acme <hello@acme.example>',
    to: [user.email],
    replyTo: 'support@acme.example',
    templateId: '8a6d2c4e-1f3b-4d5a-8c7e-9b0a1d2e3f4a',
    variables: { name: user.name },
    idempotencyKey: `welcome-${user.id}`,
  });
}
```

`sendEmail` takes only the fields named in this README. Any other key on the
input throws a `TypeError` naming it, so a misspelled `scheduled_at` never
sends at once an email you meant to schedule.

## Schedule, read and cancel

`scheduledAt` takes a `Date`, or an RFC 3339 instant with seconds and an offset,
60 seconds to 30 days ahead. A scheduled send answers with `status:
'scheduled'`. Retry it with the same key and the same input: store the instant
with the job and pass that one every time. AuthOwl compares the whole request,
so a retry that computes `scheduledAt` again is a different request under the
same key and answers `IDEMPOTENCY_KEY_REUSED`.

```ts test="schedule"
import {
  cancelScheduledEmail,
  getEmail,
  sendEmail,
} from '@authowl/email/server';

// sendAt was stored with the reminder when it was created.
type Reminder = Readonly<{ userId: string; address: string; sendAt: Date }>;

export async function scheduleReminder(reminder: Reminder) {
  const sent = await sendEmail({
    from: 'Acme <hello@acme.example>',
    to: reminder.address,
    subject: 'Your trial ends tomorrow',
    text: 'Pick a plan to keep your projects running.',
    // The stored instant, never one computed again: a retry sends the same input.
    scheduledAt: reminder.sendAt,
    idempotencyKey: `trial-reminder-${reminder.userId}`,
  });
  return sent.id;
}

export async function deliveryOf(emailId: string) {
  const email = await getEmail(emailId);
  // This environment has no such email, or it belongs to the other environment.
  if (email === null) return 'missing';
  return email.events.some((event) => event.type === 'delivery') ? 'delivered' : email.status;
}

export async function cancelReminder(emailId: string) {
  const cancelled = await cancelScheduledEmail(emailId);
  return cancelled.status;
}
```

`getEmail` needs `emails:read`. It returns the email with its recipients,
subject, status and delivery events, or null when this environment has no such
email. `status` and each event's `type` are open strings: new values may be
added. `settled` is `false` while a later status is expected and `true` when none
is, so you can stop reading.

`cancelScheduledEmail` cancels a schedule before it starts sending. Cancelling
one that is already cancelled answers the same.

## Errors and retries

Nothing is retried automatically. Every error carries what you need to retry
safely.

**`EmailUnavailableError`**: a network failure, a timeout, any 5xx,
`EMAIL_UNAVAILABLE`, `EMAIL_RATE_LIMITED`, `RATE_LIMITED`, and
`EMAIL_SEND_IN_PROGRESS`: an earlier request with this key is still being sent.
A send may already have gone out. Retry after `retryAfterSeconds`, which is the
server's delay or null, with the same `idempotencyKey` and the same input. A
code this version does not know, on any status but 401, is this error too.

A key holds for 24 hours from its first attempt. Inside them, the same key and
the same input return the same email. After them, the key can start a new send,
so a retry may send the email twice. Keep retries inside those 24 hours; past
them, look for the email in Email Activity before you send it again.

**`EmailSendError`**: AuthOwl refused the request. It carries `code`, `status`,
`unconfirmed`, `detail`, `retryAfterSeconds` and `requestId`, and its message
carries AuthOwl's own explanation. `unconfirmed` is true when AuthOwl cannot
vouch that nothing was sent under this key in its current 24 hours, and always
true for `EMAIL_SEND_UNCONFIRMED`.

| Code | Status | Meaning |
| --- | --- | --- |
| `EMAIL_SEND_UNCONFIRMED` | 409 | AuthOwl could not confirm the send, and the time to confirm it under this key has passed. Look for it in Email Activity before sending again under a new key. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | The key was already used with a different body. |
| `PAYLOAD_TOO_LARGE` | 413 | The request is over 1 MiB. |
| `EMAIL_NOT_CONNECTED` | 409 | The environment has no usable Email connection. |
| `EMAIL_SENDING_PAUSED` | 409 | Email is paused for the environment. |
| `EMAIL_LIVE_SENDING_NOT_ENABLED` | 409 | The project cannot send live email yet. Request live sending in Email Settings. |
| `EMAIL_FROM_DOMAIN_NOT_VERIFIED` | 422 | The from address is not on a verified sending domain. |
| `EMAIL_RECIPIENT_SUPPRESSED` | 409 | A recipient is on the suppression list. The send is all or nothing, and the address is not named. |
| `EMAIL_TEMPLATE_NOT_FOUND` | 404 | The project has no template with that id. |
| `EMAIL_REJECTED` | 422 | The provider, or the project's own SMTP server, rejected the email. |
| `EMAIL_TRANSPORT_NOT_READY` | 409 | The project's own SMTP server is not verified or refused the connection. |
| `EMAIL_SENDING_DAILY_CAP_REACHED` | 429 | The daily cap of the Hitsend plan. `retryAfterSeconds` counts to the next 00:00 UTC. |
| `EMAIL_SENDING_MONTHLY_CAP_REACHED` | 403 | The monthly cap of the Hitsend plan. |
| `EMAIL_SCHEDULE_LIMIT_REACHED` | 409 | The project holds the most scheduled emails it may. |
| `EMAIL_SCHEDULE_NOT_CANCELLABLE` | 409 | The schedule has started sending. Cancel only. |
| `NOT_FOUND` | 404 | This environment has no such email. Cancel only; `getEmail` returns null. |
| `INVALID_REQUEST` | 400 | Only with `unconfirmed: true`: refused after an attempt with this key whose outcome is unknown, so the email may be sent. Without the flag it is a `TypeError`. |

The retry rule: after any `EmailUnavailableError`, or any error with
`unconfirmed: true`, for a key, no later refusal proves nothing was sent.
`EmailUnavailableError` has no `unconfirmed` field, because the class itself
means the email may be sent. A false `unconfirmed` is not proof that nothing was
sent either: the flag speaks only for the key's current 24 hours. Keep the same
key and the same input. Use a new key only when that key cannot finish the send:
after `EMAIL_SEND_UNCONFIRMED`, or after a refusal that makes you change the
email, since the same key answers a changed email with `IDEMPOTENCY_KEY_REUSED`.
If the key has had an `EmailUnavailableError` or any error with `unconfirmed:
true`, first confirm in Email Activity that the email was not sent, and only
then use a new key.

**`TypeError`**: any 401, `INSUFFICIENT_SCOPE`, `INVALID_REQUEST` without the
`unconfirmed` flag, a missing secret key or API URL, an input key `sendEmail`
does not take, or an invalid `idempotencyKey` or `scheduledAt`. The same call
fails again until the secret key, its scopes or the request change. For
`INVALID_REQUEST` the message names the field when the server names one.

The codes an `EmailSendError` can carry are exported, with the types, from the
root entry, which reads no secret key and is safe to import anywhere:

```ts test="root"
import { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from '@authowl/email';
import type { SendEmailInput, SentEmail } from '@authowl/email';

export function isSendErrorCode(code: string): code is EmailSendErrorCode {
  return (EMAIL_SEND_ERROR_CODES as readonly string[]).includes(code);
}

export type Outbox = Readonly<{ input: SendEmailInput; sent: SentEmail | null }>;
```

## Limits

| Field | Limit |
| --- | --- |
| `from` | 3 to 320 characters, `address` or `Name <address>` |
| `to`, `cc`, `bcc` | 1 to 50 addresses each, at most 50 together |
| `replyTo` | 1 to 10 addresses |
| `subject` | 1 to 998 characters |
| `html` and `text` | at most 500,000 bytes together |
| `variables` | at most 50 names; each value at most 10,000 characters, all values at most 64 KiB |
| `idempotencyKey` | 1 to 255 visible ASCII characters |
| request | at most 1 MiB |

Attachments, custom headers, tags and batch sends are not part of this version.

## License

MIT
