import './screenshot-environment';
import './preview.css';
import type { Preview } from '@storybook/react-vite';
import React from 'react';
import '@authowl/react/styles.css';
import '@authowl/billing/styles.css';
import { PreviewAuth } from '../examples/vite-react/src/PreviewAuth';

(globalThis as typeof globalThis & {
  __AUTHOWL_BILLING_PREVIEW_NAVIGATE__?: (target: string) => void;
}).__AUTHOWL_BILLING_PREVIEW_NAVIGATE__ = () => undefined;

const preview: Preview = {
  tags: ['autodocs'],
  afterEach: async ({ id, parameters }) => {
    if (import.meta.env.AUTHOWL_SCREENSHOTS === '1') {
      const { captureStory } = await import('./screenshots');
      await captureStory(id, parameters.screenshot);
    }
  },
  globalTypes: {
    locale: {
      description: 'Component language and reading direction',
      toolbar: {
        icon: 'globe',
        items: [
          { value: 'en', title: 'English' },
          { value: 'ar', title: 'Arabic' },
        ],
      },
    },
    theme: {
      description: 'AuthOwl component color scheme',
      toolbar: {
        icon: 'paintbrush',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
      },
    },
  },
  initialGlobals: {
    locale: import.meta.env.AUTHOWL_STORY_LOCALE === 'ar' ? 'ar' : 'en',
    theme: import.meta.env.AUTHOWL_STORY_THEME === 'dark' ? 'dark' : 'light',
  },
  decorators: [
    (Story, context) => {
      const locale = context.globals.locale === 'ar' ? 'ar' : 'en';
      const dark = context.globals.theme === 'dark';
      const signedIn = context.parameters.authowl?.signedIn !== false;
      const consentRequired = context.parameters.authowl?.consentRequired === true;
      const configUnavailable = context.parameters.authowl?.configUnavailable === true;
      const privacyEnabled = context.parameters.authowl?.privacyEnabled === true;
      // A story opts in to a relying party that covers the story's own host when
      // it wants to SHOW a passkey surface; see PreviewAuth for why.
      const passkeyRelyingPartyId = context.parameters.authowl?.passkeyReachable === true
        ? window.location.hostname
        : undefined;
      const primaryColor = typeof context.parameters.authowl?.primaryColor === 'string'
        ? context.parameters.authowl.primaryColor
        : undefined;
      return (
        <PreviewAuth
          locale={locale}
          dark={dark}
          signedIn={signedIn}
          consentRequired={consentRequired}
          configUnavailable={configUnavailable}
          privacyEnabled={privacyEnabled}
          passkeyRelyingPartyId={passkeyRelyingPartyId}
          primaryColor={primaryColor}
          mobileSheet={context.parameters.authowl?.mobileSheet === true}
          signInMethod={context.parameters.authowl?.signInMethod}
          wrongPassword={context.parameters.authowl?.wrongPassword === true}
          invalidCode={context.parameters.authowl?.invalidCode === true}
          codePending={context.parameters.authowl?.codePending === true}
          mfaEnrollment={context.parameters.authowl?.mfaEnrollment === true}
          billing={context.parameters.authowl?.billing}
          pricing={context.parameters.authowl?.pricing}
          checkout={context.parameters.authowl?.checkout}
          portal={context.parameters.authowl?.portal}
          email={context.parameters.authowl?.email}
          noPasskeys={context.parameters.authowl?.noPasskeys === true}
          signInAfterCode={context.parameters.authowl?.signInAfterCode}
          emailChange={context.parameters.authowl?.emailChange}
          badge={context.parameters.authowl?.badge === true}
        >
          <main
            className="authowl-story-surface"
            style={{
              minHeight: '100vh',
              boxSizing: 'border-box',
              background: dark ? '#09090b' : '#f4f4f5',
              color: dark ? '#fafafa' : '#18181b',
              fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
            }}
          >
            <Story />
          </main>
        </PreviewAuth>
      );
    },
  ],
  parameters: {
    layout: 'fullscreen',
    controls: { expanded: true },
    a11y: { test: 'error' },
    options: { storySort: { order: ['Account', 'Organizations', 'Conversion'] } },
  },
};

export default preview;
