// Types and the error-code list, safe to import anywhere. Sending, reading and
// cancelling are on `@authowl/email/server`, the one entry that reads a key.
export { EMAIL_SEND_ERROR_CODES, type EmailSendErrorCode } from './codes';
export type {
  CancelledEmail,
  Email,
  EmailAddresses,
  EmailClientOptions,
  EmailEnvironmentType,
  EmailEvent,
  SendEmailContentInput,
  SendEmailInput,
  SendEmailTemplateInput,
  SentEmail,
} from './wire';
