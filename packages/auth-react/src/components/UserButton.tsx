'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useUser } from '../hooks';
import { useT } from '../i18n';
import { UserProfile } from './UserProfile';
import { Avatar } from './Avatar';
import { AuthOwlBadge } from './AuthOwlBadge';
import { FormError } from './FormError';
import { useSignOutAction } from './use-sign-out-action';
import { useDismiss } from './use-dismiss';
import { codeIconAttributes } from './factor-icons';

export function UserButton() {
  const slot = useSlot();
  const t = useT();
  const { user, isLoaded } = useUser();
  const signOut = useSignOutAction();
  const [open, setOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const closeMenu = () => {
    setOpen(false);
    signOut.clearError();
  };
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuId = React.useId();
  const dismissProps = useDismiss(open, rootRef, (reason) => {
    closeMenu();
    if (reason === 'escape') triggerRef.current?.focus();
  });

  if (!isLoaded || !user) return null;
  const contact = user.email ?? user.phoneNumber;
  const name = user.name?.trim() || null;

  return (
    <div ref={rootRef} {...dismissProps} className={slot('ba-user-button')} data-testid="user-button">
      <button
        ref={triggerRef}
        type="button"
        className={slot('ba-user-button-trigger')}
        aria-label={t('userButton.openMenuAria')}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      >
        <Avatar name={user.name} email={user.email} image={user.image} />
      </button>
      {open && (
        <div id={menuId} className={slot('ba-menu ba-user-menu')}>
          <div className={slot('ba-menu-label ba-user-menu-identity')}>
            <Avatar name={user.name} email={user.email} image={user.image} profile />
            <span className={slot('ba-profile-identity-copy')}>
              <strong><bdi>{name ?? contact ?? '?'}</bdi></strong>
              {name && contact ? <small><bdi>{contact}</bdi></small> : null}
            </span>
          </div>
          <button
            type="button"
            className={slot('ba-menu-item ba-user-menu-item')}
            onClick={() => {
              closeMenu();
              setProfileOpen(true);
            }}
          >
            <svg {...codeIconAttributes} className={slot('ba-user-menu-icon')} width="16" height="16">
              <circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" />
            </svg>
            {t('userButton.manageAccount')}
          </button>
          <button type="button" className={slot('ba-menu-item ba-user-menu-item')} disabled={signOut.pending} onClick={() => void signOut.signOut()}>
            <svg {...codeIconAttributes} className={slot('ba-user-menu-icon ba-icon-back')} width="16" height="16">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            {t('userButton.signOut')}
          </button>
          <FormError>{signOut.error}</FormError>
          <div className={slot('ba-menu-badge')}>
            <AuthOwlBadge />
          </div>
        </div>
      )}
      {profileOpen && (
        <UserProfile
          mode="modal"
          defaultSection="profile"
          onDeleted={() => setProfileOpen(false)}
          onClose={() => {
            setProfileOpen(false);
            window.setTimeout(() => triggerRef.current?.focus(), 0);
          }}
        />
      )}
    </div>
  );
}
