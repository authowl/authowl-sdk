export { decodePublishableKey, type DecodedPublishableKey } from './key-decode';
export { sessionCookieName } from './cookie';
export {
  resolveAuthTarget,
  resolveConfig,
  type AuthConfig,
  type ResolvedAuthConfig,
  type ResolvedAuthTarget,
} from './config';
export { sessionChallengeIsEphemeral } from './session-challenge';
export {
  withSessionTransportIntegration,
  type SessionTransportConnection,
  type SessionTransportIntegration,
} from './session-integration';
export type { SessionLifecycleEvent } from './session-token';
export {
  captureInvitationClaim,
  clearInvitationClaim,
  INVITATION_CLAIM_MAX_AGE_MS,
  INVITATION_QUERY_PARAM,
  readInvitationClaim,
  type InvitationClaim,
  type InvitationRecipientHint,
} from './invitation-claim';
export {
  readLastUsedSignInMethod,
  recordLastUsedSignInMethod,
  rememberPendingSignInMethod,
  settlePendingSignInMethod,
  type LastUsedSignInMethod,
} from './last-used-method';
export {
  passkeyOfferIsDue,
  recordPasskeyOfferDismissed,
  recordPasskeyOfferSettled,
} from './passkey-offer';
export {
  SESSION_TOKEN_HEADER,
  SESSION_TRANSPORT_BEARER,
  SESSION_TRANSPORT_HEADER,
} from './session-transport-contract';
export {
  resolveProjectCapabilities,
  type ProjectCapabilities,
} from './project-capabilities';
export {
  createAuthOwlClient,
  type AuthOwlClient,
  type AuthUser,
  type AuthSession,
  type AuthClientError,
  type AuthRequestContext,
  type AuthResponseContext,
  type AuthErrorContext,
  type AuthOwlErrorCode,
  type SessionState,
  type SessionStore,
  type AuthActionResult,
  type EmailAuthData,
  type EmailOtpAuthData,
  type TwoFactorRedirectData,
  type EmailSignUpData,
  type SocialAuthData,
  type SignOutData,
  type EmailSignInOptions,
  type UsernameSignInOptions,
  type EmailSignUpOptions,
  type WaitlistJoinOptions,
  type WaitlistJoinData,
  type SocialSignInOptions,
  type ShownPrivacyNotices,
  type SocialIdTokenOptions,
  type ActionFetchOptions,
  type MagicLinkSignInOptions,
  type MagicLinkData,
  type EmailOtpType,
  type SendVerificationOtpOptions,
  type SendOtpData,
  type EmailOtpSignInOptions,
  type VerifyEmailOtpOptions,
  type VerifyEmailOtpData,
  type PhoneOtpStartOptions,
  type PhoneOtpStartData,
  type PhoneOtpChallengeData,
  type AkedlyShieldStartProof,
  type PhoneOtpVerifyOptions,
  type PhoneOtpVerifyData,
  type PhoneOtpCompleteOptions,
  type PhoneOtpCompleteData,
  type PhoneAuthUser,
  type RequestPasswordResetOptions,
  type ResetPasswordOptions,
  type PasswordResetData,
  type PasskeySignInOptions,
  type PasskeyAuthData,
  type AuthPasskey,
  type AddPasskeyOptions,
  type UpdatePasskeyOptions,
  type DeletePasskeyOptions,
  type DeletePasskeyData,
  type UpdatePasskeyData,
  type EnableTwoFactorOptions,
  type TwoFactorEnableData,
  type DisableTwoFactorOptions,
  type GenerateBackupCodesOptions,
  type TwoFactorBackupCodesData,
  type VerifyTotpOptions,
  type VerifyBackupCodeOptions,
  type SendTwoFactorOtpOptions,
  type SendTwoFactorOtpData,
  type VerifyTwoFactorOtpOptions,
  type TwoFactorVerifyData,
  type TwoFactorStatusData,
} from './client';
export { solvePhoneOtpChallenge } from './phone-otp-shield';
export {
  AKEDLY_PASSKEY_ALLOW,
  AKEDLY_WIDGET_ORIGIN,
  HOSTED_PHONE_OTP_POLLING,
  isAkedlyWidgetMessage,
  trustedAkedlyIframeUrl,
  type AkedlyWidgetMessage,
} from './akedly-widget';
// The cross-site transport is an internal detail of `signIn.social`/`signIn.sso`
// and is deliberately NOT exported: nothing outside this package drives it, and
// exporting five functions would put a support surface under semver for no
// caller.
export type {
  AccountClient,
  AccountSession,
  AccountStatusData,
  ChangeEmailOptions,
  ChangePasswordData,
  ChangePasswordOptions,
  ConfirmEmailChangeOptions,
  DeleteAccountData,
  DeleteAccountOptions,
  EmailChangeStepData,
  LinkSocialData,
  LinkSocialOptions,
  RequestEmailChangeOptions,
  RevokeSessionOptions,
  SocialAccount,
  UnlinkSocialOptions,
  UpdateProfileOptions,
} from './account-client';
export type {
  JsonObject,
  JsonPrimitive,
  JsonValue,
  UpdateUnsafeMetadataOptions,
  UserMetadata,
} from './metadata-client';
export type {
  AcceptOrganizationInvitationData,
  AddOrganizationTeamMemberOptions,
  CreateOrganizationTeamOptions,
  CreateOrganizationOptions,
  DeleteOrganizationOptions,
  GetOrganizationInvitationOptions,
  GetOrganizationOptions,
  InviteOrganizationMemberOptions,
  LeaveOrganizationOptions,
  ListOrganizationInvitationsOptions,
  ListOrganizationMembersOptions,
  ListOrganizationTeamMembersOptions,
  Organization,
  OrganizationClient,
  OrganizationDetails,
  OrganizationFilterOperator,
  OrganizationInvitation,
  OrganizationInvitationActionOptions,
  OrganizationInvitationDetails,
  OrganizationInvitationStatus,
  OrganizationMember,
  OrganizationMemberWithUser,
  OrganizationMembersData,
  OrganizationMemberUser,
  OrganizationSelector,
  OrganizationUserInvitation,
  ListOrganizationRolesOptions,
  OrganizationRoleSummary,
  RejectOrganizationInvitationData,
  RemoveOrganizationMemberData,
  RemoveOrganizationMemberOptions,
  RemoveOrganizationTeamData,
  RemoveOrganizationTeamMemberData,
  RemoveOrganizationTeamMemberOptions,
  RemoveOrganizationTeamOptions,
  SetActiveOrganizationOptions,
  SetActiveTeamOptions,
  OrganizationTeam,
  OrganizationTeamMember,
  ListOrganizationTeamsOptions,
  UpdateOrganizationMemberRoleOptions,
  UpdateOrganizationTeamOptions,
  UpdateOrganizationOptions,
} from './organization-client';
export {
  membershipHas,
  membershipHasPermission,
  membershipHasRole,
  membershipHasTeam,
  createMembershipHas,
  type OrganizationMembership,
  type HasParams,
} from './organization-membership';
export {
  getPublicConfig,
  type EnvironmentType,
  type PublicConfig,
} from './public-config';
export { createIdempotencyKey } from './idempotency';
export {
  type CreatePrivacyRightsRequestOptions,
  type PrivacyClient,
  type PrivacyConsentPreference,
  type PrivacyConsentState,
  type PrivacyLocale,
  type PrivacyRightsRequest,
  type PrivacyRightState,
  offeredRightTypes,
  PRIVACY_RIGHT_TYPES,
  type PrivacyRightType,
  type RecordPrivacyConsentOptions,
} from './privacy-client';
export { AUTH_CHALLENGE_HEADER, isOutcomeUnknown } from './http-client';
export {
  createSignInAttempts,
  SIGN_IN_NOT_COMPLETED,
  SIGN_IN_UNCONFIRMED,
  type SignInAccount,
  type SignInAttempt,
  type SignInAttempts,
  type SignInCheck,
  type SignInCheckClient,
  type SignInSettlement,
} from './sign-in-check';
export { createTokenClient, type TokenClient, type GetToken, type GetTokenOptions } from './token';
export {
  getConsentStatus,
  acceptConsent,
  type ConsentStatus,
  type ConsentAcceptResult,
} from './consent';
export { AuthOwlError, RateLimitedError, InvalidKeyError } from './errors';
export { AuthOwlHttpError } from './http';
export { TransportError, type TransportErrorKind } from './transport';
export {
  clientExtension,
  type ClientExtension,
  type ProjectJsonRequest,
  type ProjectJsonResult,
} from './client-extension';
export { LOCALES, directionFor, isLocale, type Locale } from './i18n';
export { activeLocale, setActiveLocale } from './active-locale';
export { AUTH_LOCALE_HEADER } from './http-client';

export { captureApplicationInvitationProof, clearApplicationInvitationProof, type ApplicationInvitationDetails } from './application-invitations';

export { withSessionRequestDeadline } from './session-request';
