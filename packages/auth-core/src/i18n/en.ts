/**
 * The English message catalog - the SOURCE OF TRUTH for message keys. Every
 * user-visible string in the components goes through t() with one of these
 * keys; `MessageKey` derives from this object, so the Arabic catalog (and any
 * future locale) gets compile-time key parity for free.
 *
 * Conventions: flat dot-namespaced keys (`<surface>.<name>`, errors under
 * `<surface>.error.<name>`, server error codes under `serverError.<CODE>`).
 * `{braced}` tokens are interpolation params; components fill them via t()'s
 * params (plain strings) or richMessage() (React nodes).
 */
export const en = {
  "organization.profile.invitations.emails": "Email addresses",
  "organization.profile.invitations.invalidBatch": "Enter valid email addresses, up to {count} at a time.",
  "organization.profile.invitations.allowance": "Up to {count} recipients per batch. Every send and resend uses your email allowance. Failed recipients remain above for retry.",
  "organization.profile.invitations.sent": "Invitation sent",
  "organization.profile.invitations.resend": "Resend",
  "serverError.INVITATION_LIMIT_REACHED": "Cancel unused pending invitations before sending more.",
  "serverError.INVITATION_RESEND_TOO_SOON": "An invitation was just sent. Please wait before trying again.",
  "serverError.INVITATION_DESTINATION_REQUIRED": "Ask the app owner to configure an invitation destination.",
  "serverError.INVALID_INVITATION_PROOF": "This invitation cannot be used. Request a new invitation.",
  "serverError.MEMBER_LIMIT_REACHED": "This organization has reached its member limit. Contact its administrator.",
  "serverError.ORGANIZATION_MEMBER_LIMIT_REACHED": "This organization has reached its member limit. Contact its administrator.",
  "serverError.EMAIL_DAILY_LIMIT_REACHED": "The daily email allowance has been reached. Try again tomorrow.",
  "serverError.EMAIL_MONTHLY_LIMIT_REACHED": "The email allowance or approved budget has been reached. Contact the app owner.",
  'serverError.INVITATION_HOURLY_LIMIT_REACHED': 'Too many invitations were sent from this workspace in the last hour. Please try again later.',
  'serverError.INVALID_APPLICATION_INVITATION': 'This invitation has expired or is no longer available. Ask the sender for a new invitation.',
  'serverError.APPLICATION_INVITATION_NOT_FOUND': 'This invitation has expired or is no longer available. Ask the sender for a new invitation.',
  'serverError.APPLICATION_INVITATION_WRONG_ACCOUNT': 'Sign in with the email address that received this invitation.',
  'serverError.APPLICATION_INVITATION_EMAIL_NOT_VERIFIED': 'Verify your email address before accepting the invitation.',
  'applicationInvitation.title': 'You are invited',
  'applicationInvitation.recipient': 'Continue with {email} to accept your invitation.',
  'applicationInvitation.unavailable': 'This invitation has expired or is no longer available. Ask the sender for a new invitation.',
  'applicationInvitation.retryError': 'We could not complete this request. Please try again.',
  'applicationInvitation.success': 'Your invitation has been accepted.',
  'applicationInvitation.accept': 'Continue to the application',
  'organization.invitationPage.joined': 'You have joined the organization.',
  'organization.invitationPage.signin': 'Already have an account? Sign in',
  'organization.invitationPage.signup': 'Create an account',
  'common.emailLabel': 'Email',
  'common.usernameLabel': 'Username',
  'common.passwordLabel': 'Password',
  'common.orDivider': 'or',
  'common.sending': 'Sending…',
  'common.verifying': 'Verifying…',
  'common.working': 'Working…',
  'common.loading': 'Loading…',
  'common.continue': 'Continue',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.error.tryAgain': 'We could not complete this request. Please try again.',
  // AO-421: a code form's copy for a refusal that is not about the code, such
  // as a refused session delivery. The code's own refusals keep their
  // serverError copy, so this never says the code was wrong.
  'common.error.tryAgainOrNewCode':
    'We could not complete this request. Try again, or choose “{action}” to get a new code.',
  'common.error.passwordTooShort': 'Password must be at least {min} characters.',

  'publicConfig.error.title': 'Authentication is temporarily unavailable',
  'publicConfig.error.description': "We couldn't load this app's sign-in settings. Check your connection and try again.",
  'publicConfig.retry': 'Try again',

  'signIn.passkeyTitle': 'Your fingerprint, face, screen lock or a security key',
  'signIn.passkeyHelp': 'No password and no code to type.',
  'signIn.emailCodeHelp': 'We will email you a one-time code.',
  'social.signUpWith': 'Sign up with {provider}',
  'signIn.methodsLabel': 'Sign-in method',
  'signIn.subtitle': 'Welcome back. Sign in to continue.',
  'signUp.subtitle': 'Create your account to get started.',
  'signIn.tab.emailLink': 'Email link',
  'signIn.tab.emailCode': 'Email code',
  'signIn.tab.sso': 'SSO',
  'signIn.tab.passkey': 'Passkey',
  'signIn.lastUsed': 'Last used',
  'signIn.title': 'Sign in',
  'signIn.titleWithApp': 'Sign in to {app}',
  'signIn.forgotTitle': 'Reset your password',
  'signIn.submit': 'Sign in',
  'signIn.submitPending': 'Signing in…',
  'signIn.forgotLink': 'Forgot?',
  'signIn.useUsername': 'Sign in with username',
  'signIn.useEmail': 'Sign in with email',
  'signIn.error.failed': 'Sign in failed',
  // AO-316: a sign-in request the client stopped waiting for may still have
  // signed the user in on the server, so the form re-checks before it says more.
  'signIn.timeout.checking': 'We could not confirm the result. Checking whether you are signed in…',
  'signIn.timeout.codeNotConfirmed':
    'We could not confirm the result, and you are not signed in. Try again, or choose “{action}” to get a new code.',
  'signIn.empty.unsupported': 'This app uses a sign-in method that needs a newer version of the SDK.',
  'signIn.empty.none': 'No sign-in methods are enabled for this app.',

  'signUp.title': 'Create account',
  'signUp.titleWithApp': 'Create your {app} account',
  'signUp.submit': 'Create account',
  'signUp.submitPending': 'Creating…',
  'signUp.nameLabel': 'Name',
  'signUp.firstNameLabel': 'First name',
  'signUp.lastNameLabel': 'Last name',
  'signUp.passwordlessSubmit': 'Continue with an email code',
  'signUp.passkeyTitle': 'Create a passkey',
  'signUp.passkeyDescription': 'Use your fingerprint, face, or device lock for secure passwordless sign-in.',
  'signUp.passkeySubmit': 'Create passkey',
  'signUp.passkeySkip': 'Skip for now',
  'signUp.consentLabel': 'I agree to the {links}.',
  'signUp.error.failed': 'Sign up failed',
  'signUp.error.consentRequired': 'Please accept the terms to continue.',
  'signUp.error.passkeyFailed': 'Could not create the passkey. Try again or skip for now.',
  'signUp.empty.unsupported': 'This app uses a sign-up method that needs a newer version of the SDK.',
  'signUp.empty.none': 'No sign-up methods are enabled for this app.',

  'privacy.dataUse': 'Data use',
  'privacy.signup.title': 'Your privacy at a glance',
  'privacy.signup.description': 'Review how this app handles your information before you create an account.',
  'privacy.signup.optional': 'Optional uses',
  'privacy.signup.choiceNote': 'These choices are optional. You can change them later in your privacy center.',
  'privacy.title': 'Privacy center',
  'privacy.description': 'Control optional data use and exercise your data protection rights.',
  'privacy.on': 'On',
  'userProfile.nav.privacy': 'Privacy',

  'waitlist.title': 'Join the waitlist',
  'waitlist.description': 'Enter your email and we will let you know when access is available.',
  'waitlist.submit': 'Join waitlist',
  'waitlist.submitPending': 'Joining…',
  'waitlist.acceptedTitle': 'You are on the waitlist',
  'waitlist.acceptedDescription': 'Your request was received. We will contact you when access is available.',
  'waitlist.error.failed': 'Could not join the waitlist. Try again.',

  'social.continueWith': 'Continue with {provider}',
  'social.redirecting': 'Redirecting…',
  'social.error.startFailed': 'Could not start sign-in.',

  'sso.continueWith': 'Continue with SSO',
  'sso.redirecting': 'Redirecting…',
  'sso.error.startFailed': 'Could not start SSO sign-in.',
  'sso.error.notFound': 'No SSO connection is set up for this email domain.',

  'magicLink.sent': 'Check your email for a sign-in link.',
  'magicLink.submit': 'Email me a sign-in link',
  'magicLink.error.sendFailed': 'Could not send the link.',

  'emailOtp.codeLabel': 'Enter the code sent to {email}',
  'emailOtp.verifySubmit': 'Verify code',
  'emailOtp.requestSubmit': 'Email me a code',
  'emailOtp.changeEmail': 'Use a different email',
  'emailOtp.error.invalidCode': 'That code is invalid or expired.',
  'emailOtp.error.sendFailed': 'Could not send the code.',
  'emailOtp.error.codeSpent': 'This code no longer works. Choose “{action}” to get a new one.',

  'phoneOtp.title': 'Sign in with your phone',
  'phoneOtp.phoneLabel': 'Egyptian mobile number',
  'phoneOtp.codeLabel': 'Enter the code sent to',
  'phoneOtp.sendSubmit': 'Text me a code',
  'phoneOtp.verifySubmit': 'Verify code',
  'phoneOtp.changePhone': 'Use a different phone number',
  'phoneOtp.backToSignIn': 'Back to other sign-in options',
  'phoneOtp.usePhone': 'Continue with phone',
  'phoneOtp.error.sendFailed': 'Could not send the code.',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'phoneOtp.error.invalidCode': 'That code is invalid or expired.',
  'phoneOtp.error.humanCheck': 'Complete the human verification to continue.',
  'phoneOtp.retryHumanCheck': 'Retry human verification',
  'phoneOtp.retryHosted': 'Try again',
  'phoneOtp.error.hostedUnconfirmed': 'Verification is not confirmed yet. Try again.',
  'phoneOtp.error.hostedFailed': 'Phone verification failed. Try again.',

  'authChallenge.checking': 'Checking that you are human…',
  'authChallenge.error.failed': 'Human verification failed. Try again.',
  'authChallenge.error.unsupportedProvider':
    'Human verification provider “{provider}” requires a newer version of the SDK.',

  'passkey.signInButton': 'Sign in with a passkey',
  'passkey.waiting': 'Waiting for passkey…',
  'passkey.error.signInFailed': 'Passkey sign-in failed.',
  'passkeyOffer.title': 'Skip the password next time',
  'passkeyOffer.description':
    'Add a passkey to this device and sign in with your fingerprint, face, or device lock.',
  'passkeyOffer.submit': 'Add a passkey',
  'passkeyOffer.skip': 'Not now',
  'passkeyOffer.error': 'Could not add the passkey. Try again, or continue without one.',

  'forgotPassword.sent': "If an account exists for {email}, we've sent a link to reset your password.",
  'forgotPassword.backToSignIn': 'Back to sign in',
  'forgotPassword.submit': 'Email me a reset link',
  'forgotPassword.error.sendFailed': 'Could not send the reset link.',

  'resetPassword.invalidLink': 'This password reset link is invalid or has expired. Request a new one.',
  'resetPassword.done': 'Your password has been reset. You can now sign in.',
  'resetPassword.newPasswordLabel': 'New password',
  'resetPassword.confirmPasswordLabel': 'Confirm password',
  'resetPassword.submit': 'Reset password',
  'resetPassword.submitPending': 'Resetting…',
  'resetPassword.error.mismatch': 'Passwords do not match.',
  'resetPassword.error.failed': 'Could not reset your password. The link may have expired.',

  'verifyEmail.success': 'Your email is verified. You can now sign in.',
  'verifyEmail.invalidLink': 'This verification link is invalid or has expired.',
  // Shown to anyone who typed an address, so it never says the address has an account.
  'verifyEmail.codeSent': 'If a code can be sent to {email}, it is on its way.',
  'verifyEmail.fromProfile': 'No code, or changing your email? Sign in and open your profile.',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'verifyEmail.resent': 'If an account exists for {email}, a new link is on its way.',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'verifyEmail.resendSubmit': 'Send a new link',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'verifyEmail.error.resendFailed': 'Could not send a new link.',

  // The one step that proves an address with a typed code.
  'verifyCode.title': 'Verify your email',
  'verifyCode.unverified': 'Not verified',
  'verifyCode.sendBody': 'We will send a 6-digit code to {email}.',
  'verifyCode.done': 'Your email is verified.',
  'verifyCode.passkey': 'Verify your email to add a passkey.',
  'verifyCode.social': 'Verify your email to connect another account.',
  'verifyCode.resetToSignIn': 'Your email is verified. Reset your password to sign in.',

  'verifyPending.body': 'We sent a verification link to {email}. Click it to finish setting up your account, then sign in.',
  'verifyPending.codeBody': 'Enter the verification code we sent to {email}.',
  'verifyPending.codeLabel': 'Verification code',
  'verifyPending.resendCode': 'Send a new code',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'verifyPending.codeError': 'That verification code is invalid or expired.',
  'verifyPending.resent': 'Sent again - check your inbox (and spam).',
  'verifyPending.resendButton': 'Resend verification email',
  'verifyPending.error.resendFailed': 'Could not resend the verification email.',

  'mfa.enroll.title': 'Set up two-factor authentication',
  'mfa.enroll.doneTitle': 'Two-factor authentication is on',
  'mfa.enroll.doneBody':
    'Your account now asks for a code from your authenticator app at sign-in. Keep your backup codes somewhere safe - each works once if you lose your device.',
  'mfa.enroll.activeTitle': 'Two-factor authentication is on',
  'mfa.enroll.activeBody':
    'Your account is protected by an authenticator app. To switch devices, turn two-factor off first, then set it up again.',
  'mfa.enroll.passwordHint': 'Confirm your password to begin.',
  'mfa.enroll.startPending': 'Starting…',
  'mfa.enroll.scanQrTitle': 'Scan the QR code',
  'mfa.enroll.scanQrHint': 'Scan this with your authenticator app, or enter the key manually.',
  'mfa.enroll.manualKey': 'Manual key: {secret}',
  'mfa.enroll.backupCodesWarningStrong': 'Save your backup codes.',
  'mfa.enroll.backupCodesWarningRest':
    'Each works once if you lose your device - they will not be shown again.',
  'mfa.enroll.codeLabel': 'Enter the 6-digit code to finish',
  'mfa.enroll.activateSubmit': 'Activate two-factor',
  'mfa.enroll.error.startFailed': 'Could not start two-factor setup.',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'mfa.enroll.error.invalidCode': 'That code is not valid. Check your app and try again.',

  'mfaGate.title': 'Two-factor setup required',
  'mfaGate.body': 'This app requires two-factor authentication. Set it up to continue.',

  'codeInput.verified': 'Code verified',
  'codeInput.autoSubmitHint': 'Codes submit on their own when the last digit lands. Paste works too.',
  'mfa.challenge.otherWays': 'Other ways in',
  'mfa.challenge.otpDestination': 'We sent a code to {email}. It expires in 3 minutes.',

  'mfa.challenge.title': 'Two-factor verification',
  'mfa.stepUp.title': 'Confirm this change with your authenticator',
  'mfa.challenge.totpHint': 'Enter the 6-digit code from your authenticator app.',
  'mfa.challenge.backupHint': 'Enter one of your saved backup codes.',
  'mfa.challenge.totpLabel': 'Authentication code',
  'mfa.challenge.backupLabel': 'Backup code',
  'mfa.challenge.trustDevice': 'Trust this device for {days} days',
  'mfa.challenge.submit': 'Verify',
  'mfa.challenge.useBackup': 'Use a backup code instead',
  'mfa.challenge.useTotp': 'Use your authenticator app instead',
  'mfa.challenge.useEmailOtp': 'Email me a code instead',
  'mfa.challenge.otpHint': 'Enter the code we emailed you. It expires in 3 minutes.',
  'mfa.challenge.otpLabel': 'Emailed code',
  'mfa.challenge.resendOtp': 'Resend code',
  'mfa.challenge.error.invalidOtp': 'That code is not valid or has expired.',
  'mfa.challenge.error.otpSendFailed': 'Could not send the code.',
  'backupCodes.title': 'Backup codes',
  'backupCodes.hint':
    'Generate a fresh set of single-use backup codes. Your current codes stop working immediately.',
  'backupCodes.submit': 'Generate new codes',
  'backupCodes.pending': 'Generating…',
  'backupCodes.error.failed': 'Could not generate new backup codes.',
  'mfa.challenge.error.invalidTotp': 'That code is not valid.',
  'mfa.challenge.error.invalidBackup': 'That backup code is not valid.',

  'passkeys.title': 'Passkeys',
  'passkeys.signedOut': 'Sign in to manage your passkeys.',
  'passkeys.empty': 'No passkeys yet.',
  'passkeys.unnamed': 'Passkey',
  'passkeys.rename': 'Rename',
  'passkeys.remove': 'Remove',
  'passkeys.removeConfirm': 'Remove {name} from this account?',
  'passkeys.add': 'Add a passkey',
  'passkeys.addElsewhere': 'Passkeys for this account are added on {domain}.',
  'passkeys.renamePrompt': 'Passkey name',
  'passkeys.error.loadFailed': 'Could not load passkeys.',
  'passkeys.error.renameFailed': 'Could not rename the passkey.',
  'passkeys.error.removeFailed': 'Could not remove the passkey.',
  'passkeys.error.addFailed': 'Could not add a passkey.',

  'consent.gateTitle': 'Our terms have been updated',
  'consent.gateBody': 'Please review and accept our {links} to continue.',
  'consent.termsOfService': 'Terms of Service',
  'consent.privacyPolicy': 'Privacy Policy',
  'consent.docJoiner': ' and ',
  'consent.acceptPending': 'Saving…',
  'consent.acceptSubmit': 'I agree',
  'consent.error.acceptFailed': 'Could not record your acceptance. Please try again.',

  'userProfile.group.security': 'Security',
  'userProfile.group.profile.description': 'Your personal details and email address.',
  'userProfile.group.security.description': 'How you sign in and stay protected.',
  'userProfile.group.connections.description': 'The accounts you use to sign in.',
  'userProfile.group.privacy.description': 'Your data and privacy rights.',
  'userProfile.edit': 'Edit',
  'userProfile.manage': 'Manage',
  'userProfile.title': 'Manage account',
  'userProfile.description': 'Update your profile and account security.',
  'userProfile.close': 'Close account settings',
  'userProfile.signedOut': 'Sign in to manage your account.',
  'userProfile.save': 'Save changes',
  'userProfile.retry': 'Try again',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.cancel': 'Cancel',
  'userProfile.nav.aria': 'Account settings',
  'userProfile.nav.profile': 'Profile',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.email': 'Email',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.password': 'Password',
  'userProfile.nav.social': 'Connected accounts',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.sessions': 'Sessions',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.passkeys': 'Passkeys',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.mfa': 'Two-factor',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.recovery': 'Recovery',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.nav.danger': 'Delete account',
  'userProfile.profile.title': 'Profile',
  'userProfile.profile.description': 'Choose how your name and avatar appear.',
  'userProfile.profile.imageLabel': 'Avatar image URL',
  'userProfile.profile.saved': 'Your profile has been updated.',
  'userProfile.profile.error': 'Could not update your profile.',
  'userProfile.email.title': 'Email address',
  'userProfile.email.description': 'Your new address must be verified before it replaces the current one.',
  'userProfile.email.current': 'Current email',
  'userProfile.email.newLabel': 'New email address',
  'userProfile.email.submit': 'Change email',
  'userProfile.email.sent': 'Check your email to approve and verify this change.',
  'userProfile.email.unavailable': 'This account has no email address.',
  'userProfile.email.error': 'Could not start the email change.',
  'userProfile.email.changeDisabled': 'This app does not allow users to change their email address.',
  'emailChange.add': 'Add an email address',
  'userProfile.password.title': 'Password',
  'userProfile.password.description': 'Changing your password signs out your other sessions.',
  'userProfile.password.currentLabel': 'Current password',
  'userProfile.password.submit': 'Change password',
  'userProfile.password.saved': 'Your password has been changed.',
  'userProfile.password.error': 'Could not change your password.',
  'userProfile.social.title': 'Connected accounts',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.social.description': 'Manage the social accounts you can use to sign in.',
  'userProfile.social.connected': 'Connected',
  'userProfile.social.disconnect': 'Disconnect',
  'userProfile.social.confirmDisconnect': 'Disconnect {provider} from this account?',
  'userProfile.social.lastMethod': 'Add another sign-in method before disconnecting',
  'userProfile.social.empty': 'No social accounts are connected.',
  'userProfile.social.add': 'Add another account',
  'userProfile.social.connectProvider': 'Connect {provider}',
  'userProfile.social.loadError': 'Could not load connected accounts.',
  'userProfile.social.linkError': 'Could not connect that account.',
  'userProfile.social.unlinkError': 'Could not disconnect that account.',
  'userProfile.sessions.title': 'Where you are signed in',
  // Unused; kept for override compatibility until the next major of @authowl/core.
  'userProfile.sessions.description': 'Review the devices that are signed in to your account.',
  'userProfile.sessions.current': 'This device',
  'userProfile.sessions.unknownDevice': 'Unknown device',
  'userProfile.sessions.revoke': 'Revoke',
  'userProfile.sessions.revokeOthers': 'Revoke all other sessions',
  'userProfile.sessions.empty': 'No active sessions were found.',
  'userProfile.sessions.confirm': 'Revoke the session on {device}?',
  'userProfile.sessions.confirmOthers': 'Revoke every session except this device?',
  'userProfile.sessions.loadError': 'Could not load active sessions.',
  'userProfile.sessions.revokeError': 'Could not revoke the session.',
  'userProfile.passkeys.title': 'Passkeys',
  'userProfile.passkeys.description': 'Use device-bound credentials for fast, phishing-resistant sign-in.',
  'userProfile.mfa.title': 'Two-factor authentication',
  'userProfile.mfa.description': 'Add an authenticator app as a second check when you sign in.',
  'userProfile.mfa.requiredDescription': 'This app requires an authenticator app before you can continue.',
  'userProfile.mfa.active': 'Your account asks for an authenticator code at sign-in.',
  'userProfile.mfa.requiredActive': 'This app requires two-factor authentication on your account.',
  'userProfile.mfa.enabled': 'Two-factor is on',
  'userProfile.mfa.authenticator': 'Authenticator app',
  'userProfile.mfa.disable': 'Turn off two-factor',
  'userProfile.mfa.replace': 'Replace authenticator',
  'userProfile.mfa.disableWarning': 'Turning this off removes your authenticator and invalidates its recovery codes.',
  'userProfile.mfa.replaceWarning': 'Your app requires two-factor. Removing this authenticator will immediately ask you to set up a replacement.',
  'userProfile.mfa.disableConfirm': 'Turn off two-factor',
  'userProfile.mfa.replaceConfirm': 'Remove and replace',
  'userProfile.mfa.disableError': 'Could not update two-factor authentication.',
  'userProfile.recovery.title': 'Account recovery',
  'userProfile.recovery.description': 'Prepare safe ways to complete two-factor sign-in if you lose your authenticator.',
  'userProfile.recovery.emailTitle': 'Email recovery',
  'userProfile.recovery.emailDescription': 'From the two-factor sign-in screen, you can request a short-lived recovery code at:',
  'userProfile.recovery.emailUnavailable': 'Add and verify an email address to use email recovery.',
  'userProfile.delete.title': 'Delete account',
  'userProfile.delete.description': 'Permanently remove your identity, sessions, and connected sign-in methods from this app.',
  'userProfile.delete.warning': 'This cannot be undone. The account {identifier} will be permanently deleted.',
  'userProfile.delete.confirmLabel': 'Type this account identifier to confirm:',
  'userProfile.delete.submit': 'Permanently delete account',
  'userProfile.delete.error': 'Could not delete your account.',

  'organization.loading': 'Loading organizations',
  'organization.signedOut': 'Sign in to manage organizations.',
  'organization.retry': 'Try again',
  'organization.invitationPrompt.title': 'You\'ve been invited',
  'organization.invitationPrompt.body': 'Join {organization} to work with your team.',
  'organization.invitationPrompt.accept': 'Join organization',
  'organization.invitationPrompt.dismiss': 'Not now',
  'organization.invitationPrompt.joining': 'Joining…',
  'organization.invitationPrompt.error.generic': 'Could not accept the invitation.',
  'organization.invitationPrompt.error.wrongAccount': 'This invitation was sent to a different email address than the one you are signed in with. Sign out, then continue with the address that received it.',
  'organization.invitationPrompt.error.verifyEmail': 'Verify your email address, then accept this invitation.',
  'organization.invitationPrompt.error.gone': 'This invitation is no longer valid.',
  'organization.invitationPrompt.signOut': 'Sign out',
  'organization.invitationBanner': 'You are accepting an organization invitation. Continue with the email address that received it.',
  'organization.create.title': 'Create organization',
  'organization.create.description': 'Create a workspace for your team and choose its public slug.',
  'organization.create.name': 'Organization name',
  'organization.create.slug': 'Organization slug',
  'organization.create.logo': 'Logo URL',
  'organization.create.submit': 'Create organization',
  'organization.create.error': 'Could not create the organization.',

  'userButton.manageAccount': 'Manage account',
  'userButton.signOut': 'Sign out',
  'userButton.openMenuAria': 'Account menu',
  'signOut.button': 'Sign out',
  'signOut.error': 'Could not sign you out. Try again.',
  'badge.securedBy': 'Secured by {brand}',
  'branding.environment.development': 'Development',
  'branding.environment.production': 'Production',
  'qr.ariaLabel': 'QR code',

  'serverError.INVALID_EMAIL_OR_PASSWORD': 'Incorrect email or password.',
  'serverError.USER_ALREADY_EXISTS': 'An account with this email already exists.',
  // Older compatibility servers emit this longer variant; both stay mapped.
  'serverError.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
    'An account with this email already exists.',
  'serverError.EMAIL_VERIFICATION_REQUIRED': 'Verify your email to continue.',
  'serverError.EMAIL_NOT_VERIFIED': 'Verify your email address before signing in.',
  'serverError.TWO_FACTOR_REQUIRED':
    'This account uses two-factor authentication - sign in with your password instead.',
  'serverError.CONSENT_REQUIRED': 'You must accept the terms to create an account.',
  'serverError.SIGNUP_NOT_ALLOWED': 'This app is not accepting new sign-ups.',
  'serverError.PRIVACY_NOTICE_REQUIRED':
    'Your account was not created. This app must show you its privacy notice first.',
  'serverError.MAU_LIMIT_REACHED': 'This app is not accepting new sign-ups right now.',
  'serverError.MAU_BUDGET_REACHED':
    'Sign-ups are temporarily paused for this application. Please try again later.',
  'serverError.EMAIL_PASSWORD_DISABLED': 'Password sign-in is disabled for this app.',
  // Verbatim reuse of the server's haveIBeenPwned wording so the two sources stay identical.
  'serverError.PASSWORD_COMPROMISED':
    'This password has appeared in a known data breach. Please choose a different one.',
  'serverError.PASSWORD_TOO_SHORT': 'Your password is too short. Choose a longer one.',
  'serverError.PASSWORD_TOO_LONG': 'Your password is too long. Choose a shorter one.',
  'serverError.INVALID_EMAIL': 'Enter a valid email address.',
  'serverError.BANNED_USER': 'This account has been suspended. Contact the application owner.',
  'serverError.PASSWORD_RESET_REQUIRED': 'Reset your password to continue signing in.',
  'serverError.PASSWORD_SIGNUP_REQUIRED':
    'This application requires two-factor authentication. Create your account with email and password to continue.',
  'serverError.SSO_EMAIL_DOMAIN_MISMATCH':
    'This identity provider is not authorized for that email domain.',
  'serverError.MFA_ENROLLMENT_REQUIRED':
    'Finish setting up two-factor authentication to continue.',
  'serverError.EMAIL_OTP_RECOVERY_DISABLED':
    'Use TOTP or a backup code.',
  // The privacy rights intake preconditions. Unmapped, the server's English
  // sentence renders verbatim to Arabic readers - the same gap the second-factor
  // step-up code had.
  'serverError.RIGHTS_INTAKE_UNAVAILABLE': 'This app is not accepting data rights requests yet.',
  'serverError.RIGHT_NOT_CONFIGURED': 'This request type is not available for this app yet.',
  'serverError.RIGHTS_REQUEST_FAILED': 'We could not submit that request. Please try again.',
  // The step-up gate (a code, not a password) on turning two-factor off or
  // reissuing backup codes. Phrased as an instruction because the SDK responds
  // by showing the code prompt: this is what the user does next, not a refusal.
  'serverError.SECOND_FACTOR_REQUIRED':
    'Confirm with a code from your authenticator app, or a backup code.',
  'serverError.TOO_MANY_ATTEMPTS': 'Too many attempts. Try again shortly.',
  'serverError.ACCOUNT_TEMPORARILY_LOCKED':
    'Your account is temporarily locked. Try again shortly.',
  // Duration-aware variants: {duration} is rendered via Intl.NumberFormat unit style.
  'serverError.RATE_LIMITED.retryIn': 'Too many attempts. Try again in {duration}.',
  'serverError.TOO_MANY_ATTEMPTS.retryIn': 'Too many attempts. Try again in {duration}.',
  'serverError.ACCOUNT_TEMPORARILY_LOCKED.retryIn':
    'Your account is temporarily locked. Try again in {duration}.',
  'serverError.RATE_LIMITED': 'Too many attempts. Try again shortly.',
  'serverError.INVALID_PHONE_NUMBER': 'Enter a valid Egyptian mobile number.',
  'serverError.INVALID_PHONE_OTP': 'That code is invalid or expired.',
  'serverError.TURNSTILE_FAILED': 'Human verification failed. Try again.',
  'serverError.BOT_CHALLENGE_FAILED': 'Human verification failed. Try again.',
  'serverError.SMS_LIMIT_REACHED': 'SMS sign-in is temporarily unavailable for this app.',
  'serverError.SMS_UNAVAILABLE': 'SMS is temporarily unavailable. Try another sign-in method.',
  'serverError.PHONE_OTP_DISABLED': 'Phone sign-in is not available for this app.',
  'serverError.PHONE_OTP_PAUSED': 'Phone sign-in is temporarily paused for this app.',
  'serverError.PHONE_OTP_UNAVAILABLE': 'Phone verification is temporarily unavailable.',
  'serverError.SESSION_NOT_FRESH': 'Sign in again before making this security change.',
  'serverError.PASSKEY_PAGE_NOT_FOCUSED':
    'Keep this page open and focused while completing the passkey prompt.',
  'serverError.ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
    'This device already has a passkey for this account. Use it to sign in, or remove it from device settings before trying again.',
  'serverError.ORGANIZATION_LAST_OWNER': 'Transfer organization ownership before continuing.',

  // P1-2: terse two-factor / OTP engine codes. Without these the resolver's
  // English server-message fallback ("Invalid code", "Invalid OTP", ...) fires
  // and shadows the components' own localized copy, so Arabic users saw English
  // on wrong-TOTP / expired-OTP / backup-code failures. Mapping restores the
  // localized string in every locale and the nicer English wording too.
  'serverError.INVALID_CODE': 'That code is not valid. Check the code and try again.',
  'serverError.INVALID_BACKUP_CODE': 'That backup code is not valid.',
  'serverError.INVALID_OTP': 'That code is invalid or expired.',
  'serverError.OTP_EXPIRED': 'That code has expired. Request a new one.',
  'serverError.OTP_HAS_EXPIRED': 'That code has expired. Request a new one.',
  'serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
    'Too many attempts. Request a new code and try again.',
  'serverError.INVALID_TWO_FACTOR_COOKIE':
    'Your verification session expired. Sign in again to continue.',

  // AO-316: the two transport failures with copy of their own. Every other
  // status-0 code, and every unmapped 5xx, shows `common.error.tryAgain`: none
  // is the server's answer, so none may borrow a caller's refusal.
  'serverError.REQUEST_TIMEOUT':
    'The request timed out before we got an answer. Check your connection and try again.',
  'serverError.FETCH_ERROR': 'We could not reach the server. Check your connection and try again.',
  // What `createSignInAttempts` settles an unanswered sign-in to once it has
  // asked the server: no session here, or no answer it can trust.
  'serverError.SIGN_IN_NOT_COMPLETED': 'We could not confirm the result, and you are not signed in. Try again.',
  'serverError.SIGN_IN_UNCONFIRMED': 'We could not confirm the result. Try again.',

  // P1-2: high-traffic organization codes surfaced by the org components
  // (create / switch / member / invitation flows). Same shadowing problem.
  'serverError.ORGANIZATION_SLUG_ALREADY_TAKEN':
    'That organization slug is already taken. Choose another.',
  'serverError.ORGANIZATION_ALREADY_EXISTS': 'An organization with these details already exists.',
  'serverError.YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS':
    'You have reached the maximum number of organizations.',
  'serverError.ORGANIZATION_NOT_FOUND': 'That organization could not be found.',
  'serverError.USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION':
    'You are no longer a member of this organization.',
  'serverError.NO_ACTIVE_ORGANIZATION': 'Select an organization to continue.',
  'serverError.ORGANIZATION_MEMBERSHIP_LIMIT_REACHED':
    'This organization has reached its member limit.',
  'serverError.MEMBER_NOT_FOUND': 'That member could not be found.',
  'serverError.INVITATION_NOT_FOUND':
    'That invitation could not be found. It may have been revoked or already used.',
  'serverError.YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION':
    'This invitation was sent to a different email address.',
  'serverError.EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION':
    'Verify your email address to view your invitations.',
  'serverError.EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION':
    'Verify your email address before responding to this invitation.',
  'serverError.USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION':
    'That person is already a member of this organization.',
  'serverError.USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION':
    'That person has already been invited to this organization.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION':
    'You do not have permission to invite members to this organization.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE':
    'You do not have permission to invite a member with that role.',
  'serverError.YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER':
    'Promote another member to owner before leaving the organization.',
  'serverError.YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER':
    'Promote another member to owner before leaving the organization.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION':
    'You do not have permission to change this organization.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION':
    'You do not have permission to delete this organization.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER':
    'You do not have permission to remove this member.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER':
    'You do not have permission to change this member.',
  'serverError.YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION':
    'You do not have permission to cancel this invitation.',
} as const;
