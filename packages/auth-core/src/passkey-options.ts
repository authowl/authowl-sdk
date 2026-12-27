// Declared here instead of taken from `@simplewebauthn/browser`: these types are
// public through `@authowl/core/native`, and an app that installs only
// `@authowl/core` does not have that package (AO-239). `passkey-browser.ts` hands
// them to its functions, so a difference that matters fails the typecheck.

type UserVerification = 'discouraged' | 'preferred' | 'required';

export type CredentialDescriptor = {
  id: string;
  type: 'public-key';
  transports?: ('ble' | 'cable' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb')[];
};

export type PublicKeyHint = 'hybrid' | 'security-key' | 'client-device';

/** The extensions a browser's own types name. Others pass through unchanged. */
export type ExtensionInputs = {
  appid?: string;
  credProps?: boolean;
  hmacCreateSecret?: boolean;
  minPinLength?: boolean;
};

/** What a sign-in ceremony receives, in the JSON form of WebAuthn Level 3. */
export type AuthenticationOptions = {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: CredentialDescriptor[];
  userVerification?: UserVerification;
  hints?: PublicKeyHint[];
  extensions?: ExtensionInputs;
};

/** What a registration ceremony receives, in the JSON form of WebAuthn Level 3. */
export type RegistrationOptions = {
  rp: { id?: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { alg: number; type: 'public-key' }[];
  timeout?: number;
  excludeCredentials?: CredentialDescriptor[];
  authenticatorSelection?: {
    authenticatorAttachment?: 'cross-platform' | 'platform';
    requireResidentKey?: boolean;
    residentKey?: 'discouraged' | 'preferred' | 'required';
    userVerification?: UserVerification;
  };
  hints?: PublicKeyHint[];
  attestation?: 'direct' | 'enterprise' | 'indirect' | 'none';
  attestationFormats?: (
    | 'fido-u2f' | 'packed' | 'android-safetynet' | 'android-key' | 'tpm' | 'apple' | 'none'
  )[];
  extensions?: ExtensionInputs;
};
